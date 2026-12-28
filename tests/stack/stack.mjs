// Runs the whole site on this computer with made-up data: database, data API, Supabase Auth, proxy and the built site.
// INFRA_DIR is a folder with the live setup's roles.sql, self-host.sql, grants.sql and Caddyfile.
import { spawn, spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const root = join(here, "../..");
const base64url = (value) => Buffer.from(value).toString("base64url");

export function signToken(claims, secret, header = { alg: "HS256", typ: "JWT" }) {
  const body = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

const inOneDay = () => Math.floor(Date.now() / 1000) + 86_400;

export function createStack({ name, sitePort, infraDir, workDir, oldLoginsUrl }) {
  const webPort = sitePort + 2;
  const siteUrl = `http://127.0.0.1:${sitePort}`;
  const jwtSecret = randomBytes(32).toString("hex");
  const anonKey = signToken({ role: "anon", exp: inOneDay() }, jwtSecret);
  const serviceKey = signToken({ role: "service_role", exp: inOneDay() }, jwtSecret);
  const composeEnv = {
    ...process.env, COMPOSE_PROJECT_NAME: name, JWT_SECRET: jwtSecret, SITE_URL: siteUrl,
    SITE_PORT: String(sitePort), WEB_PORT: String(webPort), INFRA_DIR: infraDir, OLD_LOGINS_URL: oldLoginsUrl,
    NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED: "true",
  };
  let web;

  const run = (command, args, options = {}) => {
    const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });
    if (status !== 0) throw new Error(`${command} ${args.join(" ")} failed:\n${stdout}\n${stderr}`);
    return stdout;
  };
  const compose = (...args) => run("docker", ["compose", "-f", join(here, "compose.yaml"), ...args], { env: composeEnv });
  const psql = (sql, { user = "wynnmarket", database = "wynnmarket", set = {} } = {}) =>
    run("docker", ["compose", "-f", join(here, "compose.yaml"), "exec", "-T", "db", "psql", "-qAt", "-v", "ON_ERROR_STOP=1",
      ...Object.entries(set).flatMap(([key, value]) => ["-v", `${key}=${value}`]), "-U", user, "-d", database],
    { env: composeEnv, input: sql }).trim();
  const infra = (file) => readFileSync(join(infraDir, file), "utf8");

  return {
    siteUrl, jwtSecret, anonKey, serviceKey, compose, psql,

    startDatabase() {
      compose("up", "-d", "--wait", "db");
      psql("create role wynnmarket login; create database wynnmarket owner wynnmarket;", { user: "postgres", database: "postgres" });
      psql(infra("roles.sql"), { user: "postgres", set: { authenticator_password: "unused", auth_password: "unused" } });
      compose("up", "-d", "auth");
      for (let attempt = 0; psql("select to_regclass('auth.users')", { user: "postgres" }) !== "auth.users"; attempt += 1) {
        if (attempt > 60) throw new Error(`Supabase Auth made no tables:\n${compose("logs", "auth")}`);
        spawnSync("sleep", ["0.5"]);
      }
      psql(readFileSync(join(here, "auth-grants.sql"), "utf8"), { user: "postgres" });
      psql(readFileSync(join(here, "base-schema.sql"), "utf8"));
      const migrations = join(root, "supabase/migrations");
      for (const file of readdirSync(migrations).sort()) {
        try {
          psql(readFileSync(join(migrations, file), "utf8").replace(/^\uFEFF/, ""));
        } catch (error) {
          throw new Error(`${file}: ${error.message}`);
        }
      }
      psql(infra("self-host.sql"));
      psql(infra("grants.sql"));
      compose("up", "-d", "rest", "web", "proxy");
    },

    /** As emptying the setting in .env and running `docker compose up -d` does. The site itself needs a new build. */
    turnPlatformSignInOff() {
      composeEnv.NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED = "";
      compose("up", "-d", "auth", "rest", "proxy");
    },

    /** Builds the site into its own folder. The public settings are fixed at this point, as in the Dockerfile. */
    buildSite(folder, publicSettings = {}) {
      const target = join(workDir, folder);
      run("npx", ["next", "build", "--experimental-build-mode", "compile"], {
        cwd: root,
        env: {
          ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SITE_URL: siteUrl, NEXT_PUBLIC_SUPABASE_URL: siteUrl,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey, ...publicSettings,
        },
      });
      mkdirSync(target, { recursive: true });
      cpSync(join(root, ".next/standalone"), target, { recursive: true });
      cpSync(join(root, ".next/static"), join(target, ".next/static"), { recursive: true });
      cpSync(join(root, "public"), join(target, "public"), { recursive: true });
      return target;
    },

    async startSite(target, settings = {}) {
      await this.stopSite();
      if (!existsSync(join(target, "server.js"))) throw new Error(`No built site in ${target}`);
      const log = openSync(join(workDir, "site.log"), "a");
      web = spawn(process.execPath, ["server.js"], {
        cwd: target, stdio: ["ignore", log, log],
        env: {
          PATH: process.env.PATH, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(webPort),
          NEXT_PUBLIC_SITE_URL: siteUrl, NEXT_PUBLIC_SUPABASE_URL: siteUrl, NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
          SUPABASE_SERVICE_ROLE_KEY: serviceKey, ...settings,
        },
      });
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const ready = await fetch(`${siteUrl}/robots.txt`).then((response) => response.ok, () => false);
        if (ready) return;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error("The site did not start. See site.log");
    },

    siteLog: () => readFileSync(join(workDir, "site.log"), "utf8"),

    async stopSite() {
      if (!web || web.exitCode !== null) return;
      const ended = new Promise((resolve) => web.once("exit", resolve));
      web.kill();
      await ended;
    },

    /** Runs the live site's own check, unchanged. It exits with an error if a case fails. */
    runLiveCheck() {
      const { status, stdout, stderr } = spawnSync("docker", ["run", "--rm", "--name", `${name}-check`, "--network", `${name}-net`,
        "-e", `PGRST_JWT_SECRET=${jwtSecret}`, "-e", `SUPABASE_SERVICE_ROLE_KEY=${serviceKey}`,
        "-v", `${join(infraDir, "check.py")}:/check.py:ro`, "python:3.13-slim", "python", "-I", "/check.py"], { encoding: "utf8" });
      return { passed: status === 0, output: stdout + stderr };
    },

    async stop() {
      await this.stopSite();
      compose("down", "--volumes", "--timeout", "2");
    },
  };
}
