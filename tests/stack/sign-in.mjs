// Checks platform sign-in on the whole site, against the real platform with a stand-in for Microsoft.
//   INFRA_DIR=<infra>/projects/wynnmarket PLATFORM_DIR=<platform repo, after npm ci> node --test tests/stack/sign-in.mjs
// Needs Docker. Uses made-up players only. See README.md here for the settings.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createStack, signToken } from "./stack.mjs";

const { INFRA_DIR, PLATFORM_DIR, STACK_NAME = "wynnmarket-test", SITE_PORT = "25800" } = process.env;
if (!INFRA_DIR || !PLATFORM_DIR) throw new Error("Set INFRA_DIR and PLATFORM_DIR. See the top of this file.");

const workDir = process.env.STACK_DIR ?? mkdtempSync(join(tmpdir(), "wynnmarket-test-"));
const stack = createStack({ name: STACK_NAME, sitePort: Number(SITE_PORT), infraDir: INFRA_DIR, workDir });
const { siteUrl } = stack;
const { launchService, newPlayer } = await import(join(PLATFORM_DIR, "test/harness/service.ts"));
const platformDatabase = await import(join(PLATFORM_DIR, "test/harness/postgres.ts"));

const cutOffFile = join(workDir, "platform-cut-off");
let platform;
let platformApp;
let platformSettings;

/** Stands between the platform and the site, to keep each logout notice and to lose some. */
const notices = { address: `http://127.0.0.1:${Number(SITE_PORT) + 3}/logout`, seen: [], answers: [], lost: false };
notices.server = createServer(async (request, response) => {
  const body = (await request.toArray()).join("");
  notices.seen.push(body);
  if (notices.lost) return void response.destroy();
  const started = Date.now();
  const status = await notices.send(body);
  notices.answers.push({ status, took: Date.now() - started });
  response.writeHead(status).end();
});
notices.send = async (body) => (await fetch(`${siteUrl}/api/platform/logout`, {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body,
})).status;

before(async () => {
  notices.server.listen(new URL(notices.address).port, "127.0.0.1");
  await platformDatabase.globalSetup();
  platform = await launchService({ PLATFORM_NAME: "Test platform" });
  platformApp = await platform.createApp({
    name: "WynnMarket", project: "WynnMarket", redirectUri: `${siteUrl}/api/platform/callback`, logoutUri: notices.address,
  });
  platformSettings = {
    PLATFORM_URL: platform.url, PLATFORM_CLIENT_ID: platformApp.id, PLATFORM_CLIENT_SECRET: platformApp.secret,
    CUT_OFF_FILE: cutOffFile, SUPABASE_JWT_SECRET: stack.jwtSecret,
    NODE_OPTIONS: `--import=${join(import.meta.dirname, "outside-world.mjs")}`,
  };
  stack.startDatabase();
  await stack.startSite(stack.buildSite("with-platform", { NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED: "true" }), platformSettings);
});

after(async () => {
  notices.server.close();
  await stack.stop();
  await platform?.stop();
  await platformDatabase.globalTeardown();
  if (!process.env.STACK_DIR) rmSync(workDir, { recursive: true });
});

/** A request to the site or its data API, with no cookies. */
async function call(method, path, { token, key = stack.anonKey, body, headers } = {}) {
  const response = await fetch(siteUrl + path, {
    method,
    headers: { apikey: key, "content-type": "application/json", prefer: "return=representation", ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: text };
  }
}

async function eventually(check, seconds = 20) {
  for (const giveUpAt = Date.now() + seconds * 1000; Date.now() < giveUpAt;) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Nothing after ${seconds} seconds: ${check}`);
}

/** Someone with a browser and a Minecraft player. */
class Person {
  constructor(player = newPlayer("MossyLantern")) {
    this.player = player;
    this.browser = platform.browser().useMicrosoft({ minecraft: player });
  }

  /** Goes to the platform and stops when it sends the browser back, before the site has seen the answer. */
  async getCode(path = "/api/platform/sign-in?return_to=%2Fsaved") {
    const start = await this.browser.request(siteUrl + path);
    assert.equal(start.status, 307);
    let page = await this.browser.open(start.headers.get("location"));
    for (let step = 0; page.url.origin !== siteUrl; step += 1) {
      const next = page.controls.find((name) => name === "Sign in with Microsoft" || name === "Continue" || name.startsWith("Continue as "));
      if (!next || step > 5) throw new Error(`Stuck at "${page.heading}": ${page.text}`);
      page = await page.click(next);
    }
    return page.url.href;
  }

  async signIn() {
    const back = await this.browser.request(await this.getCode());
    assert.equal(back.headers.get("location"), `${siteUrl}/saved`);
    const { session } = await this.askForSession();
    assert.ok(session, "no session after signing in");
    this.userId = session.user.id;
    this.token = session.access_token;
    return this;
  }

  async askForSession() {
    const response = await this.browser.request(`${siteUrl}/api/platform/session`);
    return { status: response.status, headers: response.headers, ...(await response.json()) };
  }

  call(method, path, body) {
    return call(method, path, { token: this.token, body });
  }

  save(name) {
    return this.call("POST", "/rest/v1/saved_items", { user_id: this.userId, item_key: name.toLowerCase(), item_name: name });
  }

  async saved() {
    return (await this.call("GET", "/rest/v1/saved_items?order=item_name")).body.map((row) => row.item_name);
  }

  /** Removes the site's access on the platform's own page. */
  async removeAccess() {
    const page = await (await this.browser.open("/account/apps")).click(`Remove access: WynnMarket as ${this.player.name}`);
    assert.equal((await page.click("Remove access")).status, 200);
  }

  async trades() {
    const { body } = await this.call("GET", "/api/trade/listings?mine=1");
    return body.listings.map(({ note, status }) => `${note}: ${status}`).sort();
  }

  postTrade(note = "Made-up trade") {
    return this.call("POST", "/api/trade/listings", { side: "sell", itemName: "Test Ingot", amount: 2, price: 100, note });
  }
}

test("a new player signs in, is linked without another step, saves an item and posts a trade", async () => {
  const mossy = await new Person().signIn();

  assert.equal((await mossy.save("Warp")).status, 201);
  assert.deepEqual(await mossy.saved(), ["Warp"]);
  const { body: [link] } = await mossy.call("GET", "/rest/v1/wynncraft_connections");
  assert.equal(link.wynncraft_uuid, mossy.player.uuid);
  assert.equal(link.username, "MossyLantern");

  const { status, body } = await mossy.postTrade();
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.listing.lister_username, "MossyLantern");
  assert.equal(body.listing.lister_uuid, mossy.player.uuid);
});

/** A user from before the platform, with a saved item and two trades, linked as the site's own Wynncraft step did it. */
async function oldUser(uuid, { spelledAs = uuid, wynncraftSaid = { profiles: { [spelledAs]: { username: "OldName", primary: true } } }, marker = "Old" } = {}) {
  const { status, body: user } = await call("POST", "/auth/v1/admin/users", {
    key: stack.serviceKey, token: stack.serviceKey, body: { email: `${randomUUID()}@example.invalid`, email_confirm: true },
  });
  assert.equal(status, 200);
  stack.psql(`
    insert into saved_items (user_id, item_key, item_name) values ('${user.id}', 'oblivion', '${marker} Oblivion');
    insert into wynncraft_connections (user_id, wynncraft_uuid, username, rank, raw_identity)
      values ('${user.id}', '${spelledAs}', 'OldName', 'Champion', '${JSON.stringify(wynncraftSaid)}');
    insert into market_listings (user_id, side, item_name, price, note, status, lister_uuid, lister_username)
      select '${user.id}', 'sell', 'Oblivion', 5, '${marker} ' || status, status, '${spelledAs}', 'OldName' from unnest(array['active', 'sold']) status;`);
  return user.id;
}

const playersOf = (userId) => stack.psql(`select wynncraft_uuid from wynncraft_connections where user_id = '${userId}'`);

for (const [spelling, spell] of Object.entries({
  "with dashes": (uuid) => uuid,
  "without dashes": (uuid) => uuid.replaceAll("-", ""),
  "in capitals": (uuid) => uuid.toUpperCase(),
})) {
  test(`an old user whose linked player matches gets their saved items and trades (ID stored ${spelling})`, async () => {
    const player = newPlayer("NewName");
    const userId = await oldUser(player.uuid, { spelledAs: spell(player.uuid) });
    const person = await new Person(player).signIn();

    assert.equal(person.userId, userId);
    assert.deepEqual(await person.saved(), ["Old Oblivion"]);
    assert.deepEqual(await person.trades(), ["Old active: active", "Old sold: sold"]);
    const { body: [link] } = await person.call("GET", "/rest/v1/wynncraft_connections");
    assert.deepEqual([link.wynncraft_uuid, link.username], [player.uuid, "NewName"]);

    const { body: { listings } } = await person.call("GET", "/api/trade/listings?mine=1");
    const active = listings.find(({ status }) => status === "active");
    assert.equal((await person.call("PATCH", `/api/trade/listings/${active.id}`, { action: "sold" })).body.listing.status, "sold");
  });
}

test("a link Wynncraft never confirmed gives nobody else's data away", async () => {
  const player = newPlayer("RealOwner");
  const pretender = await oldUser(player.uuid, { wynncraftSaid: {} });
  const owner = await new Person(player).signIn();

  assert.notEqual(owner.userId, pretender);
  assert.deepEqual(await owner.saved(), []);
  assert.deepEqual(await owner.trades(), []);
  assert.equal(playersOf(pretender), "", "the unconfirmed link is still there");
  assert.equal(stack.psql(`select count(*) from saved_items where user_id = '${pretender}'`), "1", "the old user's own items must stay");
});

test("two old users linked to one player are not guessed between, and both keep their data", async () => {
  const player = newPlayer("Twice");
  const users = [await oldUser(player.uuid), await oldUser(player.uuid, { spelledAs: player.uuid.replaceAll("-", "") })];
  const person = await new Person(player).signIn();

  assert.ok(!users.includes(person.userId));
  assert.deepEqual(await person.saved(), []);
  for (const user of users) assert.equal(stack.psql(`select count(*) from saved_items where user_id = '${user}'`), "1");
});

test("two first sign-ins at once make one user", async () => {
  for (let round = 0; round < 4; round += 1) {
    const player = newPlayer("InAHurry");
    const people = Array.from({ length: 4 }, () => new Person(player));
    const codes = [];
    for (const person of people) codes.push(await person.getCode());
    await Promise.all(people.map((person, index) => person.browser.request(codes[index])));
    const sessions = await Promise.all(people.map((person) => person.askForSession()));
    assert.equal(new Set(sessions.map(({ session }) => session.user.id)).size, 1);
    assert.equal(stack.psql(`select count(*) from wynncraft_connections where wynncraft_uuid = '${player.uuid}'`), "1");
  }
});

test("someone who deletes their own player link still comes back as the same user", async () => {
  const person = await new Person().signIn();
  await person.save("Warp");
  assert.equal((await person.call("DELETE", `/rest/v1/wynncraft_connections?user_id=eq.${person.userId}`)).status, 200);
  const again = await new Person(person.player).signIn();
  assert.equal(again.userId, person.userId);
  assert.deepEqual(await again.saved(), ["Warp"]);
  assert.equal(playersOf(person.userId), person.player.uuid);
});

test("Wynncraft's profile is added after signing in, but can't change who the player is", async () => {
  const person = await new Person().signIn();
  const link = await eventually(async () => {
    const { body: [row] } = await person.call("GET", "/rest/v1/wynncraft_connections");
    return row.shortened_rank && row;
  });
  assert.deepEqual([link.wynncraft_uuid, link.username, link.shortened_rank], [person.player.uuid, "MossyLantern", "VIP"]);
});

/** Makes the last check with the platform look older, as if this much time had passed. */
const letPass = (person, seconds) => stack.psql(
  `update platform_sessions set checked_at = checked_at - interval '${seconds} seconds' where player_uuid = '${person.player.uuid}'`);

const claimsOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url"));

test("the browser gets a short-lived token with only what the data API needs, and nothing of the platform's", async () => {
  const before = Date.now() / 1000;
  const person = new Person();
  const back = await person.browser.request(await person.getCode());
  const [cookie] = back.headers.getSetCookie().filter((line) => line.startsWith("wm_session="));
  assert.match(cookie, /; HttpOnly/i);
  assert.match(cookie, /; SameSite=strict/i);
  assert.match(cookie, /; Path=\//i);

  const { headers, session } = await person.askForSession();
  assert.equal(headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(session).sort(), ["access_token", "expires_at", "user"]);
  const claims = claimsOf(session.access_token);
  assert.deepEqual(Object.keys(claims).sort(), ["aud", "exp", "iat", "iss", "role", "session_id", "sub"]);
  assert.equal(claims.role, "authenticated");
  assert.ok(claims.exp - before <= 245, `lasts ${claims.exp - before} seconds`);

  const refreshToken = stack.psql(`select refresh_token from platform_sessions where player_uuid = '${person.player.uuid}'`);
  const seen = JSON.stringify([[...back.headers], [...headers], session, person.browser.cookiesFor(siteUrl)]);
  assert.ok(refreshToken.length > 20 && !seen.includes(refreshToken));
});

test("many requests renewing at once keep the person signed in, again and again", async () => {
  const person = await new Person().signIn();
  let expiresAt = 0;
  for (let round = 0; round < 3; round += 1) {
    letPass(person, 200);
    const answers = await Promise.all(Array.from({ length: 12 }, () => person.askForSession()));
    for (const { status, session } of answers) {
      assert.equal(status, 200);
      assert.equal(session?.user.id, person.userId);
      assert.ok(session.expires_at * 1000 > Date.now() + 200_000, "not renewed");
    }
    expiresAt = Math.max(expiresAt, answers[0].session.expires_at);
  }
  person.token = (await person.askForSession()).session.access_token;
  assert.equal((await person.save("Warp")).status, 201);
});

test("a renewal that stopped halfway doesn't lock the person out", async () => {
  const person = await new Person().signIn();
  letPass(person, 200);
  stack.psql(`update platform_sessions set renewing_until = now() + interval '3 seconds' where player_uuid = '${person.player.uuid}'`);
  assert.equal((await person.askForSession()).session.user.id, person.userId);
});

test("while the platform can't be reached nobody gets a new token, and sessions survive", async () => {
  const person = await new Person().signIn();
  letPass(person, 241);
  writeFileSync(cutOffFile, "");
  const during = await person.askForSession();
  rmSync(cutOffFile);
  assert.equal(during.status, 503);
  assert.equal(during.session, undefined);
  assert.equal((await person.askForSession()).session.user.id, person.userId);
});

test("signing out ends this browser's session and no other", async () => {
  const [here, elsewhere] = [await new Person().signIn(), new Person()];
  elsewhere.player = here.player;
  elsewhere.browser.useMicrosoft({ minecraft: here.player });
  await elsewhere.signIn();
  const cookie = here.browser.cookiesFor(siteUrl).wm_session;

  assert.equal((await here.browser.request(`${siteUrl}/api/platform/session`, { method: "DELETE" })).status, 204);
  assert.equal(here.browser.cookiesFor(siteUrl).wm_session, undefined);
  assert.equal((await here.askForSession()).session, null);
  const withOldCookie = await fetch(`${siteUrl}/api/platform/session`, { headers: { cookie: `wm_session=${cookie}` } });
  assert.deepEqual(await withOldCookie.json(), { session: null });
  assert.equal((await elsewhere.askForSession()).session.user.id, here.userId);
});

test("removing access on the platform ends the session as soon as the site is told", async () => {
  const [person, bystander] = [await new Person().signIn(), await new Person(newPlayer("Bystander")).signIn()];
  await person.removeAccess();
  await eventually(async () => (await person.askForSession()).session === null);
  const { status, took } = notices.answers.at(-1);
  assert.equal(status, 204);
  assert.ok(took < 2500, `took ${took} ms`);
  assert.ok((await bystander.askForSession()).session);
});

test("a repeated logout notice is harmless, also to a later sign-in", async () => {
  const person = await new Person().signIn();
  await person.removeAccess();
  await eventually(async () => (await person.askForSession()).session === null);
  const notice = notices.seen.at(-1);
  assert.equal(await notices.send(notice), 204);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await person.signIn();
  assert.equal(await notices.send(notice), 204);
  assert.ok((await person.askForSession()).session);
});

test("removing access ends the session within 5 minutes even if the site is never told", async () => {
  const person = await new Person().signIn();
  notices.lost = true;
  try {
    const seen = notices.seen.length;
    await person.removeAccess();
    await eventually(() => notices.seen.length > seen);
  } finally {
    notices.lost = false;
  }
  // The last token was checked before the removal, and lasts 4 minutes from then. The data API allows 30 seconds more.
  const lastToken = (await person.askForSession()).session;
  assert.ok(lastToken.expires_at + 30 < Date.now() / 1000 + 300);
  letPass(person, 181);
  assert.equal((await person.askForSession()).session, null);
});

test("only a real logout notice for this site is accepted", async () => {
  const person = await new Person().signIn();
  const real = await (async () => {
    const other = await new Person(newPlayer("SomeoneElse")).signIn();
    await other.removeAccess();
    await eventually(async () => (await other.askForSession()).session === null);
    return new URLSearchParams(notices.seen.at(-1)).get("logout_token");
  })();
  const [header, payload, signature] = real.split(".");
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const aboutPerson = encode({ ...claimsOf(real), sub: person.player.uuid });
  const { tokens } = await platformApp.signIn(person.browser);

  const elsewhere = await platform.createApp({ name: "Loot Timer", redirectUri: "https://loot.example/callback", logoutUri: notices.address });
  await elsewhere.signIn(person.browser);
  const page = await (await person.browser.open("/account/apps")).click(`Remove access: Loot Timer as ${person.player.name}`);
  const seen = notices.answers.length;
  await page.click("Remove access");
  await eventually(() => notices.answers.length > seen);
  assert.equal(notices.answers.at(-1).status, 400, "another app's notice was accepted");

  for (const [name, token] of Object.entries({
    "another player put in": [header, aboutPerson, signature].join("."),
    "no signature": [encode({ alg: "none", typ: "logout+jwt" }), aboutPerson, ""].join("."),
    "signed with the site's own secret": signToken(claimsOf([header, aboutPerson].join(".")), stack.jwtSecret, { alg: "HS256", typ: "logout+jwt" }),
    "an ID token": tokens.id_token,
    "not a token": "hello",
    "empty": "",
  })) {
    assert.equal(await notices.send(new URLSearchParams({ logout_token: token })), 400, name);
  }
  assert.ok((await person.askForSession()).session);
});

test("a browser can't finish a sign-in that another one started, or finish one twice", async () => {
  const [attacker, victim] = [new Person(newPlayer("Attacker")), await new Person().signIn()];
  const signedInAs = async () => (await victim.askForSession()).session.user.id;
  const attackersCode = await attacker.getCode();

  const failed = (response) => assert.match(response.headers.get("location"), new RegExp(`^${siteUrl}/.*sign_in=failed`));
  failed(await victim.browser.request(attackersCode));
  assert.equal(await signedInAs(), victim.userId);

  const ownCode = await victim.getCode();
  failed(await victim.browser.request(attackersCode));
  assert.equal(await signedInAs(), victim.userId);
  failed(await victim.browser.request(ownCode));

  const code = await victim.getCode();
  assert.equal((await victim.browser.request(code)).headers.get("location"), `${siteUrl}/saved`);
  failed(await victim.browser.request(code));
  assert.equal(await signedInAs(), victim.userId);
});

test("signing in only ever returns to this site", async () => {
  for (const address of ["https://evil.example/", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "saved", `/${"x".repeat(5000)}`]) {
    const person = new Person();
    const back = await person.browser.request(await person.getCode(`/api/platform/sign-in?return_to=${encodeURIComponent(address)}`));
    assert.equal(back.headers.get("location"), `${siteUrl}/`, address);
  }
});
