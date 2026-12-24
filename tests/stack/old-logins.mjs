// Stands in for Discord, where people from before the platform sign in to their old account. Supabase Auth asks it who they are.
import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";

/** Supabase Auth runs in a container, and this is its name for this computer. */
const SEEN_FROM_CONTAINERS = "host.docker.internal";

export function createOldLogins(port) {
  const codes = new Map();
  const tokens = new Map();
  const give = (store, user) => {
    const key = randomBytes(16).toString("hex");
    store.set(key, user);
    return key;
  };
  const take = (store, key) => {
    const user = store.get(key);
    store.delete(key);
    return user;
  };

  const logins = {
    urlForContainers: `http://${SEEN_FROM_CONTAINERS}:${port}`,
    /** Who is signed in there in a real browser. Nobody counts as cancelling. */
    signedIn: null,
    newLogin: (email, username = "mossy") => ({ id: `1${Array.from({ length: 17 }, () => randomInt(10)).join("")}`, username, email }),

    /** Agrees as this user, and returns where Discord sends the browser. */
    agree(address, user) {
      const asked = new URL(address).searchParams;
      const back = new URL(asked.get("redirect_uri"));
      back.searchParams.set("state", asked.get("state"));
      if (user) back.searchParams.set("code", give(codes, user));
      else back.searchParams.set("error", "access_denied");
      return back.href;
    },

    server: createServer(async (request, response) => {
      const body = (await request.toArray()).join("");
      const url = new URL(request.url, "http://discord.example");
      const reply = (status, answer) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
      if (url.pathname === "/api/oauth2/authorize") {
        return void response.writeHead(302, { location: logins.agree(url.href, logins.signedIn) }).end();
      }
      if (url.pathname === "/api/oauth2/token") {
        const user = take(codes, new URLSearchParams(body).get("code"));
        return user ? reply(200, { access_token: give(tokens, user), token_type: "Bearer", expires_in: 600 }) : reply(400, { error: "invalid_grant" });
      }
      const user = url.pathname === "/api/users/@me" && tokens.get(request.headers.authorization?.replace("Bearer ", ""));
      return user ? reply(200, { ...user, discriminator: "0", global_name: user.username, avatar: null, verified: true }) : reply(401, {});
    }),
    start: () => new Promise((resolve) => logins.server.listen(port, "127.0.0.1", resolve)),
    stop: () => logins.server.close(),
  };
  return logins;
}
