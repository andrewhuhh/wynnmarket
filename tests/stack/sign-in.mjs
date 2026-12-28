// Checks platform sign-in on the whole site, against the real platform with a stand-in for Microsoft.
//   INFRA_DIR=<infra>/projects/wynnmarket PLATFORM_DIR=<platform repo, after npm ci> node --test tests/stack/sign-in.mjs
// Needs Docker. Uses made-up players only. SLOW=1 adds a check that takes 5 minutes.
// STACK_NAME names the containers, SITE_PORT and the three after it are used, and STACK_DIR keeps the built site and its log.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createOldLogins } from "./old-logins.mjs";
import { createStack, signToken } from "./stack.mjs";

const { INFRA_DIR, PLATFORM_DIR, STACK_NAME = "wynnmarket-test", SITE_PORT = "25800" } = process.env;
if (!INFRA_DIR || !PLATFORM_DIR) throw new Error("Set INFRA_DIR and PLATFORM_DIR. See the top of this file.");

const workDir = process.env.STACK_DIR ?? mkdtempSync(join(tmpdir(), "wynnmarket-test-"));
const oldLogins = createOldLogins(Number(SITE_PORT) + 1);
const stack = createStack({ name: STACK_NAME, sitePort: Number(SITE_PORT), infraDir: INFRA_DIR, workDir, oldLoginsUrl: oldLogins.urlForContainers });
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
  await oldLogins.start();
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
  oldLogins.stop();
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

/** What a redirect back to the page says about an old account. */
function outcomeOf(response) {
  const url = new URL(response.headers.get("location"));
  assert.equal(url.origin + url.pathname, `${siteUrl}/saved`);
  const { old_account: outcome, ...details } = Object.fromEntries(url.searchParams);
  return { outcome, ...Object.fromEntries(Object.entries(details).map(([name, value]) => [name.replace("old_account_", ""), value])) };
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
    return this.agreeAtPlatform(start.headers.get("location"));
  }

  async agreeAtPlatform(address) {
    this.clicked = [];
    let page = await this.browser.open(address);
    for (let step = 0; page.url.origin !== siteUrl; step += 1) {
      const next = page.controls.find((name) => name === "Sign in with Microsoft" || name === "Continue" || name.startsWith("Continue as "));
      if (!next || step > 5) throw new Error(`Stuck at "${page.heading}": ${page.text}`);
      this.clicked.push(next);
      page = await page.click(next);
    }
    return page.url.href;
  }

  async signIn() {
    const back = await this.browser.request(await this.getCode());
    assert.equal(back.headers.get("location"), `${siteUrl}/saved`);
    return this.useSession();
  }

  startOldSignIn({ provider = "discord", returnTo = "/saved", origin = siteUrl } = {}) {
    return this.browser.request(`${siteUrl}/api/platform/old-sign-in`, {
      method: "POST", body: JSON.stringify({ provider, returnTo }), headers: { origin, "content-type": "application/json" },
    });
  }

  /** Signs in to an old account at Discord and stops when Supabase Auth sends the browser back, before the site has seen the answer. */
  async getOldCode(login) {
    const start = await this.startOldSignIn();
    assert.equal(start.status, 200, await start.clone().text());
    const back = await this.browser.request(oldLogins.agree((await start.json()).url, login));
    assert.equal(back.status, 302);
    return back.headers.get("location");
  }

  /** Signs in to an old account and then at the platform, and stops before the site has seen the platform's answer. */
  async getBothCodes(login) {
    const back = await this.browser.request(await this.getOldCode(login));
    assert.equal(back.status, 307);
    return this.agreeAtPlatform(back.headers.get("location"));
  }

  /** The whole of "I had an account before". Returns what the site then tells the person. */
  async connect(login) {
    const back = await this.browser.request(await this.getBothCodes(login));
    await this.useSession();
    return outcomeOf(back);
  }

  async useSession() {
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
  for (const says of [() => ({}), () => null, (uuid) => ({ profiles: [uuid] }), (uuid) => ({ profiles: uuid }), () => ({ profiles: { [randomUUID()]: {} } })]) {
    const player = newPlayer("RealOwner");
    const wynncraftSaid = says(player.uuid);
    const pretender = await oldUser(player.uuid, { wynncraftSaid });
    const owner = await new Person(player).signIn();

    assert.notEqual(owner.userId, pretender, JSON.stringify(wynncraftSaid));
    assert.deepEqual(await owner.saved(), []);
    assert.deepEqual(await owner.trades(), []);
    assert.equal(playersOf(pretender), "", "the unconfirmed link is still there");
    assert.equal(stack.psql(`select count(*) from saved_items where user_id = '${pretender}'`), "1", "the old user's own items must stay");
  }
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
  const { body: { connection } } = await person.call("POST", "/api/wynncraft/profile/refresh");
  assert.deepEqual([connection.wynncraft_uuid, connection.username, connection.shortened_rank], [person.player.uuid, "MossyLantern", "VIP"]);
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
  assert.match(cookie, /; SameSite=lax/i);
  assert.match(cookie, /; Path=\//i);

  const { headers, session } = await person.askForSession();
  assert.equal(headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(session).sort(), ["access_token", "expires_in", "user"]);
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
  for (let round = 0; round < 3; round += 1) {
    letPass(person, 200);
    const answers = await Promise.all(Array.from({ length: 12 }, () => person.askForSession()));
    for (const { status, session } of answers) {
      assert.equal(status, 200);
      assert.equal(session?.user.id, person.userId);
      assert.ok(session.expires_in > 200, "not renewed");
    }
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
  assert.ok(claimsOf(lastToken.access_token).exp + 30 < Date.now() / 1000 + 300);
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

/** The victim's token, spoiled in every way someone without the signing secret could present it. */
function badTokens(victim, attacker) {
  const claims = claimsOf(victim.token);
  const [, victimPayload] = victim.token.split(".");
  const [header, , signature] = attacker.token.split(".");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return {
    "expired": signToken({ ...claims, iat: now - 300, exp: now - 31 }, stack.jwtSecret),
    "signed with another secret": signToken(claims, "x".repeat(64)),
    "signed with the public key": signToken(claims, stack.anonKey),
    "unsigned": `${encode({ alg: "none", typ: "JWT" })}.${victimPayload}.`,
    "claims swapped under a real signature": `${header}.${victimPayload}.${signature}`,
  };
}

test("nobody can read or change someone else's private data at the data address", async () => {
  const [victim, attacker] = [await new Person(newPlayer("Victim")).signIn(), await new Person(newPlayer("Attacker")).signIn()];
  const secret = `private-${randomUUID()}`;
  stack.psql(`
    insert into saved_items (user_id, item_key, item_name) values ('${victim.userId}', 'warp', '${secret}');
    update wynncraft_connections set rank = '${secret}' where user_id = '${victim.userId}';
    insert into market_listings (user_id, side, item_name, price, note, status, lister_uuid, lister_username)
      values ('${victim.userId}', 'sell', 'Warp', 5, '${secret}', 'sold', '${victim.player.uuid}', 'Victim');
    insert into survey_responses (campaign_id, survey_type, response) values ('${secret}', 'test', '{}');
    insert into estimate_api_keys (key_hash, label) values ('${"0".repeat(64)}', '${secret}');
    insert into api_rate_limit_buckets (key, window_start) values ('${secret}', now());
    insert into platform_old_sign_ins (token_hash, user_id) values ('${secret}', '${victim.userId}');
    insert into platform_connected_users (old_user_id, user_id) values ('${await oldUser(randomUUID())}', '${victim.userId}');`);

  // What each private table holds of the victim's, how to point at it, and a change to try.
  const refreshToken = stack.psql(`select refresh_token from platform_sessions where player_uuid = '${victim.player.uuid}'`);
  const own = `user_id=eq.${victim.userId}`;
  const tables = {
    saved_items: [own, { item_name: "stolen" }, { user_id: victim.userId, item_key: "planted", item_name: "planted" }],
    wynncraft_connections: [own, { username: "stolen" }, { user_id: attacker.userId, wynncraft_uuid: victim.player.uuid, username: "Victim" }],
    market_listings: [own, { note: "stolen" }, { user_id: victim.userId, side: "sell", item_name: "planted", price: 1, lister_uuid: victim.player.uuid, lister_username: "Victim" }],
    survey_responses: [`campaign_id=eq.${secret}`, { survey_type: "stolen" }, { campaign_id: "planted", survey_type: "planted", response: {} }],
    estimate_api_keys: [`label=eq.${secret}`, { active: false }, { key_hash: "1".repeat(64), label: "planted" }],
    api_rate_limit_buckets: [`key=eq.${secret}`, { count: 0 }, { key: "planted", window_start: new Date().toISOString() }],
    platform_users: [own, { user_id: attacker.userId }, { player_uuid: randomUUID(), user_id: attacker.userId }],
    platform_sessions: [`player_uuid=eq.${victim.player.uuid}`, { player_uuid: attacker.player.uuid },
      { cookie_hash: "planted", player_uuid: victim.player.uuid, player_name: "Victim", refresh_token: "planted", checked_at: new Date().toISOString() }],
    platform_old_sign_ins: [own, { user_id: attacker.userId }, { token_hash: "planted", user_id: victim.userId }],
    platform_connected_users: [own, { user_id: attacker.userId }, { old_user_id: victim.userId, user_id: attacker.userId }],
  };
  const everything = () => Object.keys(tables).map((table) => stack.psql(`select t::text from ${table} t order by 1`)).join("\n");
  const before = everything();
  assert.equal(before.split(secret).length - 1, 7, "the made-up private data is missing");

  const bad = badTokens(victim, attacker);
  const attackers = { ...bad, "the attacker's own": attacker.token, "none": undefined };
  for (const [kind, token] of Object.entries(attackers)) {
    for (const [table, [where, change, planted]] of Object.entries(tables)) {
      const attempts = [
        ["GET", `/rest/v1/${table}?select=*`],
        ["GET", `/rest/v1/${table}?${where}`],
        ["PATCH", `/rest/v1/${table}?${where}`, change],
        ["DELETE", `/rest/v1/${table}?${where}`],
        ["POST", `/rest/v1/${table}`, planted],
        ["POST", `/rest/v1/${table}`, planted, { prefer: "resolution=merge-duplicates" }],
      ];
      for (const [method, path, body, headers] of attempts) {
        const answer = await call(method, path, { token, body, headers });
        const what = `${method} ${table} with ${kind === "none" ? "no token" : `a token that is ${kind}`}`;
        const text = JSON.stringify(answer.body);
        if (kind in bad) assert.equal(answer.status, 401, what);
        assert.ok(answer.status < 500, `${what}: ${answer.status} ${text}`);
        assert.ok(!text.includes(secret) && !text.includes(refreshToken), `${what} showed private data`);
        if (method === "POST") assert.ok(answer.status >= 400, `${what} was accepted: ${text}`);
        else if (path.includes(where) && answer.status < 300) assert.equal(text, "[]", `${what} found something`);
      }
    }
  }
  // A trade carries a player's name and contact, so only the site's server may write one, even for its own user.
  const forged = { user_id: attacker.userId, side: "sell", item_name: "planted", price: 1, lister_uuid: victim.player.uuid, lister_username: "Victim" };
  assert.equal((await attacker.call("POST", "/rest/v1/market_listings", forged)).status, 403, "a trade under another player's name was accepted");
  assert.equal(everything(), before, "something changed");

  // Nothing else the data API offers shows it either: every table, view and function.
  const relations = stack.psql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm', 'p')").split("\n");
  for (const token of [attacker.token, undefined]) {
    for (const relation of relations) {
      const { body } = await call("GET", `/rest/v1/${relation}?select=*`, { token });
      assert.ok(!JSON.stringify(body).includes(secret), `${relation} shows private data`);
    }
    for (const [name, body] of Object.entries({
      sign_in_platform_player: { player: victim.player.uuid, player_name: "Victim" },
      connect_old_user: { sign_in_hash: secret, player: attacker.player.uuid },
    })) {
      const { status } = await call("POST", `/rest/v1/rpc/${name}`, { token, body });
      assert.ok(status === 401 || status === 403 || status === 404, `${name} answered ${status}`);
    }
  }

  // The same attempts work for the owner, so the refusals above mean something.
  assert.deepEqual(await victim.saved(), [secret]);
  assert.equal((await victim.call("PATCH", `/rest/v1/saved_items?${own}`, { item_name: "Mine" })).body[0].item_name, "Mine");
  assert.equal((await victim.call("DELETE", `/rest/v1/saved_items?${own}`)).body.length, 1);
});

test("the site's own addresses refuse the same tokens, and other people's trades", async () => {
  const [victim, attacker] = [await new Person(newPlayer("Victim")).signIn(), await new Person(newPlayer("Attacker")).signIn()];
  const { body: { listing } } = await victim.postTrade("Victim's trade");
  const old = await oldUser(randomUUID());
  const forAnotherAudience = signToken({ ...claimsOf(victim.token), aud: "somewhere-else" }, stack.jwtSecret);
  const supabaseToken = signToken({ sub: old, role: "authenticated", aud: "authenticated", iss: `${siteUrl}/auth/v1`, exp: Math.floor(Date.now() / 1000) + 600 }, stack.jwtSecret);

  for (const [kind, token] of Object.entries({ ...badTokens(victim, attacker), "for another audience": forAnotherAudience, "from the old sign-in": supabaseToken, "none": undefined })) {
    for (const [method, path, body] of [
      ["POST", "/api/trade/listings", { side: "sell", itemName: "Test Ingot", amount: 1, price: 1 }],
      ["PATCH", `/api/trade/listings/${listing.id}`, { action: "sold" }],
      ["DELETE", `/api/trade/listings/${listing.id}`],
      ["POST", "/api/wynncraft/profile/refresh"],
    ]) {
      const { status } = await call(method, path, { token, body });
      assert.equal(status, 401, `${method} ${path}, token: ${kind}`);
    }
    const mine = await call("GET", "/api/trade/listings?mine=1", { token });
    assert.ok(mine.status === 401 || mine.body.listings.length === 0, `own trades, token: ${kind}`);
  }
  for (const [method, body] of [["PATCH", { action: "sold" }], ["DELETE"]]) {
    const { status } = await attacker.call(method, `/api/trade/listings/${listing.id}`, body);
    assert.ok(status === 403 || status === 404, `${method} someone else's trade: ${status}`);
  }
  assert.deepEqual(await victim.trades(), ["Victim's trade: active"]);
});

test("the old sign-in service does nothing for a platform token, for new and old users", async () => {
  const oldPlayer = newPlayer("OldPlayer");
  const oldUserId = await oldUser(oldPlayer.uuid);
  const [fresh, matched] = [await new Person().signIn(), await new Person(oldPlayer).signIn()];
  assert.equal(matched.userId, oldUserId);
  for (const [who, person] of Object.entries({ fresh, matched })) {
    for (const [method, path, body] of [
      ["GET", "/auth/v1/user"],
      ["PUT", "/auth/v1/user", { email: "taken@example.invalid" }],
      ["PUT", "/auth/v1/user", { password: "a-made-up-password" }],
      ["POST", "/auth/v1/factors", { factor_type: "totp", friendly_name: "x" }],
      ["GET", "/auth/v1/user/identities/authorize?provider=discord&skip_http_redirect=true"],
      ["GET", "/auth/v1/admin/users"],
    ]) {
      const answer = await person.call(method, path, body);
      assert.ok([401, 403].includes(answer.status), `${who} ${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
    }
  }
});

/** A user from before the platform who never linked a player, and the Discord login they used. */
async function unlinkedUser({ saved = [], trades = [] } = {}) {
  const email = `${randomUUID()}@example.invalid`;
  const { status, body: user } = await call("POST", "/auth/v1/admin/users", {
    key: stack.serviceKey, token: stack.serviceKey, body: { email, email_confirm: true },
  });
  assert.equal(status, 200);
  for (const name of saved) {
    stack.psql(`insert into saved_items (user_id, item_key, item_name) values ('${user.id}', '${name.toLowerCase()}', '${name}')`);
  }
  for (const note of trades) {
    stack.psql(`insert into market_listings (user_id, side, item_name, price, note, lister_uuid, lister_username)
      values ('${user.id}', 'sell', 'Oblivion', 5, '${note}', '${randomUUID()}', 'OldName')`);
  }
  return { id: user.id, login: oldLogins.newLogin(email) };
}

test("an old user who never linked a player signs in the old way and then with their player, and sees their saved items and trades", async () => {
  const old = await unlinkedUser({ saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  const person = new Person();

  assert.deepEqual(await person.connect(old.login), { outcome: "connected", saved: "2", trades: "1" });
  assert.deepEqual(await person.saved(), ["Oblivion", "Warp"]);
  assert.deepEqual(await person.trades(), ["Old trade: active"]);
});

/** Every row in one of these tables that belongs to a user, as text. */
const rowsOf = (userId, table) => stack.psql(`select t::text from ${table} t where user_id::text = '${userId}' order by 1`);
const dataOf = (userId) => ["saved_items", "market_listings", "chat_messages"].map((table) => rowsOf(userId, table)).join("\n--\n");

test("an old account is added to what the player already has: nothing is overwritten or lost, and the same item appears once", async () => {
  const person = await new Person().signIn();
  await person.save("Warp");
  await person.save("Idol");
  assert.equal((await person.postTrade("New trade")).status, 201);
  const own = dataOf(person.userId).split("\n").filter((row) => row.length > 2);
  const old = await unlinkedUser({ saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  stack.psql(`
    update saved_items set item_name = 'WARP', saved_at = '2026-01-02', created_at = '2026-01-01' where user_id = '${old.id}' and item_key = 'warp';
    update saved_items set saved_at = '2026-01-04', created_at = '2026-01-03' where user_id = '${old.id}' and item_key = 'oblivion';
    insert into chat_messages (message, user_id) values ('Old message', '${old.id}');
    insert into market_listings (user_id, side, item_name, price, note, status, lister_uuid, lister_username, created_at, bumped_at, expires_at, updated_at)
      values ('${old.id}', 'buy', 'Warp', 7, 'Sold long ago', 'sold', 'old-uuid', 'OldName', '2026-02-01', '2026-02-02', '2026-02-15', '2026-02-03');`);
  const oldTrades = rowsOf(old.id, "market_listings");

  assert.deepEqual(await person.connect(old.login), { outcome: "connected", saved: "1", trades: "2" });
  assert.deepEqual(await person.saved(), ["Idol", "Oblivion", "Warp"]);
  assert.deepEqual(await person.trades(), ["New trade: active", "Old trade: active", "Sold long ago: sold"]);
  const after = dataOf(person.userId);
  for (const row of own) assert.ok(after.includes(row), `changed or lost: ${row}`);
  for (const row of oldTrades.split("\n")) assert.ok(after.includes(row.replace(old.id, person.userId)), `changed or lost: ${row}`);
  assert.match(after, /oblivion,Oblivion,"2026-01-04 00:00:00\+00","2026-01-03 00:00:00\+00"/);
  assert.match(after, /Old message/);
  assert.match(rowsOf(old.id, "saved_items"), /^\([^\n]*,WARP,"2026-01-02 [^\n]*$/, "the old copy of an item the player has too must stay as it was");
  assert.equal(rowsOf(old.id, "market_listings") + rowsOf(old.id, "chat_messages"), "");
});

test("every table that says whose something is, is one that connecting an account deals with", () => {
  const known = ["chat_messages.user_id", "market_listings.user_id", "platform_connected_users.old_user_id", "platform_connected_users.user_id",
    "platform_old_sign_ins.user_id", "platform_users.user_id", "saved_items.user_id", "wynncraft_connections.user_id"];
  const byKey = stack.psql(`
    select format('%s.%s', conrelid::regclass, attname) from pg_constraint join pg_attribute on attrelid = conrelid and attnum = any(conkey)
    where confrelid = 'auth.users'::regclass and connamespace = 'public'::regnamespace`, { user: "postgres" }).split("\n");
  const byName = stack.psql(`
    select format('%s.%s', attrelid::regclass, attname) from pg_attribute join pg_class on pg_class.oid = attrelid
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and attnum > 0 and not attisdropped
      and attname ~ '(user|account|owner|author|member|profile)_?(id|uuid)$'`).split("\n");
  assert.deepEqual([...new Set([...byKey, ...byName])].sort(), known);
});

const linkPlayer = (userId, uuid, name) => stack.psql(
  `insert into wynncraft_connections (user_id, wynncraft_uuid, username) values ('${userId}', '${uuid}', '${name}')`);

test("an old account can be connected once, and trying again says so and changes nothing", async () => {
  const old = await unlinkedUser({ saved: ["Warp"], trades: ["Old trade"] });
  const [first, other] = [new Person(newPlayer("First")), new Person(newPlayer("Other"))];
  assert.equal((await first.connect(old.login)).outcome, "connected");
  const before = dataOf(first.userId);

  assert.deepEqual(await first.connect(old.login), { outcome: "already_yours" });
  assert.deepEqual(await other.connect(old.login), { outcome: "already_connected" });
  assert.deepEqual([await other.saved(), await other.trades()], [[], []]);
  assert.equal(dataOf(first.userId), before);
});

test("two old accounts can be connected to one player", async () => {
  const [one, two] = [await unlinkedUser({ saved: ["Warp"] }), await unlinkedUser({ saved: ["Oblivion"] })];
  const person = new Person();
  assert.equal((await person.connect(one.login)).outcome, "connected");
  assert.equal((await person.connect(two.login)).outcome, "connected");
  assert.deepEqual(await person.saved(), ["Oblivion", "Warp"]);
});

test("an old account whose linked player matches is already the player's own", async () => {
  const player = newPlayer("Mossy");
  const old = await unlinkedUser({ saved: ["Warp"] });
  linkPlayer(old.id, player.uuid, "Mossy");
  stack.psql(`update wynncraft_connections set raw_identity = '${JSON.stringify({ profiles: { [player.uuid]: {} } })}' where user_id = '${old.id}'`);
  const person = new Person(player);
  assert.deepEqual(await person.connect(old.login), { outcome: "already_yours" });
  assert.equal(person.userId, old.id);
  assert.deepEqual(await person.saved(), ["Warp"]);
});

test("an old account with another player is refused, whether or not that player has signed in, and says which player it is", async () => {
  const player = newPlayer("MainPlayer");
  const old = await unlinkedUser({ saved: ["Warp"], trades: ["Old trade"] });
  linkPlayer(old.id, player.uuid, "MainPlayer");
  stack.psql(`update wynncraft_connections set raw_identity = '${JSON.stringify({ profiles: { [player.uuid]: {} } })}' where user_id = '${old.id}'`);
  const before = dataOf(old.id);
  const alt = new Person(newPlayer("AltPlayer"));

  const refused = { outcome: "other_player", player: "MainPlayer" };
  assert.deepEqual(await alt.connect(old.login), refused);
  const main = await new Person(player).signIn();
  assert.equal(main.userId, old.id);
  assert.deepEqual(await alt.connect(old.login), refused);
  await main.call("DELETE", `/rest/v1/wynncraft_connections?user_id=eq.${main.userId}`);
  assert.deepEqual(await alt.connect(old.login), { outcome: "other_player" });
  assert.deepEqual([dataOf(old.id), await alt.saved()], [before, []]);
});

test("if connecting fails at the very end, both accounts are as they were and the person can try again", async () => {
  const old = await unlinkedUser({ saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  stack.psql(`insert into chat_messages (message, user_id) values ('Old message', '${old.id}')`);
  const person = await new Person().signIn();
  await person.save("Warp");
  await person.postTrade("New trade");
  const before = [dataOf(old.id), dataOf(person.userId)];

  // Fails when everything has been written and the database is about to keep it.
  stack.psql(`
    create function fail_late() returns trigger language plpgsql as $$ begin raise exception 'made-up failure'; end $$;
    create constraint trigger fail_late after update on chat_messages deferrable initially deferred for each row execute function fail_late();`);
  let failed;
  try {
    failed = await person.connect(old.login);
  } finally {
    stack.psql("drop trigger fail_late on chat_messages; drop function fail_late();");
  }
  assert.deepEqual(failed, { outcome: "failed" });
  assert.deepEqual([dataOf(old.id), dataOf(person.userId)], before);

  assert.deepEqual(await person.connect(old.login), { outcome: "connected", saved: "1", trades: "1" });
  assert.deepEqual(await person.saved(), ["Oblivion", "Warp"]);
});

test("two people connecting the same old account at once: one gets everything and the other nothing", async () => {
  for (let round = 0; round < 4; round += 1) {
    const old = await unlinkedUser({ saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
    const people = [new Person(newPlayer("One")), new Person(newPlayer("Two")), new Person(newPlayer("Three"))];
    const codes = [];
    for (const person of people) codes.push(await person.getBothCodes(old.login));
    const answers = await Promise.all(people.map((person, index) => person.browser.request(codes[index])));
    assert.deepEqual(answers.map((answer) => outcomeOf(answer).outcome).sort(), ["already_connected", "already_connected", "connected"]);
    for (const [index, person] of people.entries()) {
      await person.useSession();
      const won = outcomeOf(answers[index]).outcome === "connected";
      assert.deepEqual([await person.saved(), await person.trades()], won ? [["Oblivion", "Warp"], ["Old trade: active"]] : [[], []]);
    }
  }
});

test("two old accounts connected to one player at once are both added", async () => {
  for (let round = 0; round < 4; round += 1) {
    const player = newPlayer("InAHurry");
    const names = Array.from({ length: 40 }, (_, index) => `Item ${String(index).padStart(2, "0")}`);
    const olds = [await unlinkedUser({ saved: ["Warp"] }), await unlinkedUser({ saved: ["Oblivion"] })];
    // The same items, stored in opposite orders.
    stack.psql(names.map((name) => `insert into saved_items values ('${olds[0].id}', '${name}', '${name}');`).join(""));
    stack.psql(names.toReversed().map((name) => `insert into saved_items values ('${olds[1].id}', '${name}', '${name}');`).join(""));
    const people = [new Person(player), new Person(player)];
    const codes = [];
    for (const [index, person] of people.entries()) codes.push(await person.getBothCodes(olds[index].login));
    const answers = await Promise.all(people.map((person, index) => person.browser.request(codes[index])));
    assert.deepEqual(answers.map((answer) => outcomeOf(answer).outcome), ["connected", "connected"]);
    assert.deepEqual(await (await people[0].useSession()).saved(), [...names, "Oblivion", "Warp"]);
  }
});

const connectedTo = (userId) => stack.psql(`select user_id from platform_connected_users where old_user_id = '${userId}'`);

test("nobody can make someone else's browser connect the wrong account, in either direction", async () => {
  const [attackersOld, victimsOld] = [await unlinkedUser({ trades: ["Planted"] }), await unlinkedUser({ saved: ["Warp"] })];
  const [attacker, victim] = [new Person(newPlayer("Attacker")), await new Person(newPlayer("Victim")).signIn()];
  const refused = (response) => assert.deepEqual(outcomeOf(response), { outcome: "failed" });
  const atHome = (response) => assert.equal(response.headers.get("location"), `${siteUrl}/?old_account=failed`);

  // The attacker's old sign-in, opened in the victim's browser: with nothing started there, and halfway through the victim's own.
  atHome(await victim.browser.request(await attacker.getOldCode(attackersOld.login)));
  await victim.startOldSignIn();
  refused(await victim.browser.request(await attacker.getOldCode(attackersOld.login)));

  // The attacker's address for signing in at Discord, where the victim then agrees.
  const { url } = await (await attacker.startOldSignIn()).json();
  const landed = await victim.browser.request(oldLogins.agree(url, victimsOld.login));
  atHome(await victim.browser.request(landed.headers.get("location")));

  // The attacker's platform answer, while the victim is on the way to the platform to connect their own.
  const attackersAnswer = await attacker.getBothCodes(attackersOld.login);
  await victim.getBothCodes(victimsOld.login);
  assert.match((await victim.browser.request(attackersAnswer)).headers.get("location"), /sign_in=failed/);

  assert.deepEqual([connectedTo(attackersOld.id), connectedTo(victimsOld.id)], ["", ""]);
  assert.deepEqual([await victim.saved(), await victim.trades()], [[], []]);
});

test("connecting can only be started from this site's own pages", async () => {
  const person = await new Person().signIn();
  for (const origin of ["https://evil.example", "null", `${siteUrl}.evil.example`, ""]) {
    const { status, headers } = await person.startOldSignIn({ origin });
    assert.equal(status, 403, origin);
    assert.deepEqual(headers.getSetCookie(), []);
  }
  const opened = await person.browser.request(`${siteUrl}/api/platform/old-sign-in?provider=discord`);
  assert.equal(opened.status, 405);
});

test("the old sign-in counts only for the platform sign-in that follows it, once, and not for long", async () => {
  const old = await unlinkedUser({ saved: ["Warp"] });

  const distracted = new Person();
  await distracted.browser.request(await distracted.getOldCode(old.login));
  await distracted.signIn();
  assert.equal(connectedTo(old.id), "", "an ordinary sign-in connected it");

  const slow = new Person();
  const answer = await slow.getBothCodes(old.login);
  stack.psql(`update platform_old_sign_ins set created_at = created_at - interval '15 minutes' where user_id = '${old.id}'`);
  assert.deepEqual(outcomeOf(await slow.browser.request(answer)), { outcome: "expired" });
  assert.ok((await slow.askForSession()).session, "the platform sign-in itself still counts");

  const twice = new Person();
  const oldCode = await twice.getOldCode(old.login);
  const cookie = `wm_old_sign_in=${twice.browser.cookiesFor(siteUrl).wm_old_sign_in}`;
  const open = (address) => fetch(address, { redirect: "manual", headers: { cookie } });
  assert.equal((await open(oldCode)).status, 307);
  assert.deepEqual(outcomeOf(await open(oldCode)), { outcome: "failed" });
  assert.equal(connectedTo(old.id), "");
});

test("a made-up old sign-in in the cookie connects nothing", async () => {
  const old = await unlinkedUser({ saved: ["Warp"] });
  const waiting = new Person();
  await waiting.getBothCodes(old.login);
  const storedHash = stack.psql(`select token_hash from platform_old_sign_ins where user_id = '${old.id}'`);

  for (const madeUp of [old.id, storedHash, "x", { user_id: old.id }]) {
    const attacker = new Person(newPlayer("Attacker"));
    const answer = await attacker.getCode();
    const attempt = JSON.parse(decodeURIComponent(attacker.browser.cookiesFor(siteUrl).wm_sign_in));
    const cookie = `wm_sign_in=${encodeURIComponent(JSON.stringify({ ...attempt, oldSignIn: madeUp }))}`;
    const { outcome } = outcomeOf(await fetch(answer, { redirect: "manual", headers: { cookie } }));
    assert.ok(["expired", "failed"].includes(outcome), outcome);
  }
  assert.equal(connectedTo(old.id), "");
});

test("the browser never holds anything of the old sign-in, which has ended by the time the platform's begins", async () => {
  const old = await unlinkedUser();
  const person = await new Person().signIn();
  const start = await person.startOldSignIn();
  const landed = await person.browser.request(oldLogins.agree((await start.clone().json()).url, old.login));
  const back = await person.browser.request(landed.headers.get("location"));
  for (const response of [start, back]) {
    assert.equal(response.headers.get("cache-control"), "no-store");
    for (const cookie of response.headers.getSetCookie()) assert.match(cookie, /; HttpOnly/i);
  }
  const seen = JSON.stringify([[...landed.headers], [...back.headers], await back.text(), person.browser.cookiesFor(siteUrl)]);
  assert.ok(!/eyJ|access_token|refresh_token/.test(seen.replaceAll(person.token, "")), seen);
  assert.ok(!seen.includes(old.id) && !seen.includes(old.login.email));
  assert.equal(stack.psql(`select count(*) from auth.sessions where user_id = '${old.id}'`, { user: "postgres" }), "0");

  await person.agreeAtPlatform(back.headers.get("location"));
  assert.ok(person.clicked.includes("Continue as MossyLantern"), `the person wasn't asked which player: ${person.clicked}`);
});

test("stopping at Discord brings the person back quietly", async () => {
  const person = new Person();
  const back = await person.browser.request(await person.getOldCode(null));
  assert.deepEqual(outcomeOf(back), { outcome: undefined });
  assert.equal(person.browser.cookiesFor(siteUrl).wm_old_sign_in, undefined);
});

test("a login that never had an account is told so, and doesn't get one", async () => {
  const person = new Person();
  const login = oldLogins.newLogin(`${randomUUID()}@example.invalid`);
  assert.deepEqual(outcomeOf(await person.browser.request(await person.getOldCode(login))), { outcome: "not_found" });
  assert.equal(stack.psql(`select count(*) from auth.users where email = '${login.email}'`, { user: "postgres" }), "0");
});

test("a way to sign in that isn't offered, or isn't set up, is refused", async () => {
  const person = new Person();
  for (const provider of ["github", "", null, { discord: 1 }, "discord&redirect_to=https://evil.example"]) {
    assert.equal((await person.startOldSignIn({ provider })).status, 400, String(provider));
  }
  assert.equal((await person.startOldSignIn({ provider: "google" })).status, 503);
});

test("connecting only ever returns to this site", async () => {
  for (const returnTo of ["https://evil.example/", "//evil.example", "/\\evil.example", 5, null]) {
    const person = new Person();
    const { url } = await (await person.startOldSignIn({ returnTo })).json();
    const landed = await person.browser.request(oldLogins.agree(url, null));
    const back = await person.browser.request(landed.headers.get("location"));
    assert.equal(back.headers.get("location"), `${siteUrl}/`, String(returnTo));
  }
});

/** A token Supabase Auth itself gives for this login, as the site got them before the switch. */
async function supabaseToken(login) {
  const query = new URLSearchParams({ provider: "discord", redirect_to: `${siteUrl}/saved` });
  const start = await fetch(`${siteUrl}/auth/v1/authorize?${query}`, { redirect: "manual" });
  const back = await fetch(oldLogins.agree(start.headers.get("location"), login), { redirect: "manual" });
  const token = new URLSearchParams(new URL(back.headers.get("location")).hash.slice(1)).get("access_token");
  assert.ok(token, "Supabase Auth gave no token");
  return token;
}

test("an old account can't be used at the data address, even with a token Supabase Auth gave it", async () => {
  const old = await unlinkedUser({ saved: ["Warp"], trades: ["Old trade"] });
  const token = await supabaseToken(old.login);
  assert.equal(claimsOf(token).sub, old.id);
  const before = dataOf(old.id);
  const own = `user_id=eq.${old.id}`;
  for (const [method, path, body] of [
    ["GET", "/rest/v1/saved_items"],
    ["POST", "/rest/v1/saved_items", { user_id: old.id, item_key: "idol", item_name: "Idol" }],
    ["PATCH", `/rest/v1/saved_items?${own}`, { item_name: "Changed" }],
    ["DELETE", `/rest/v1/saved_items?${own}`],
    ["GET", `/rest/v1/market_listings?${own}`],
    ["PATCH", `/rest/v1/market_listings?${own}`, { note: "Changed" }],
    ["DELETE", `/rest/v1/market_listings?${own}`],
    ["DELETE", `/rest/v1/wynncraft_connections?${own}`],
    ["GET", "/rest/v1/items?limit=1"],
    ["POST", "/rest/v1/rpc/get_listing_stats_for_items", { entries: [] }],
  ]) {
    const { status, body: answer } = await call(method, path, { token, body });
    assert.equal(status, 401, `${method} ${path}: ${status} ${JSON.stringify(answer)}`);
  }
  assert.equal(dataOf(old.id), before);

  assert.equal((await call("GET", "/rest/v1/items?limit=1")).body.length, 1, "visitors must still read items");
  assert.ok((await call("GET", `/rest/v1/saved_items?${own}`, { key: stack.serviceKey, token: stack.serviceKey })).body.length, "the site's own jobs must still work");
  assert.equal((await (await new Person().signIn()).save("Warp")).status, 201);
});

test("from outside, the old sign-in service does nothing but bring people back from Google or Discord", async () => {
  const old = await unlinkedUser();
  const token = await supabaseToken(old.login);
  const fromOutside = { "cf-connecting-ip": "203.0.113.9" };
  for (const [method, path, body] of [
    ["GET", "/auth/v1/user"],
    ["PUT", "/auth/v1/user", { data: { name: "Changed" } }],
    ["GET", "/auth/v1/authorize?provider=discord"],
    ["POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: "made-up" }],
    ["POST", "/auth/v1/logout"],
    ["GET", "/auth/v1/settings"],
  ]) {
    const { status } = await call(method, path, { token, body, headers: fromOutside });
    assert.equal(status, 404, `${method} ${path}: ${status}`);
  }
  // Sent as they are: fetch would tidy these up first.
  for (const path of ["/auth/v1/callback/../user", "/auth/v1/user/../callback", "/auth/v1/%75ser", "/auth/v1//user", "/auth/v1/callback%2f..%2fuser", "/auth/v1/callback;/user", "//auth/v1/user", "/AUTH/v1/user"]) {
    const body = await new Promise((resolve, reject) => httpRequest(siteUrl, { path, headers: { authorization: `Bearer ${token}`, ...fromOutside } },
      async (response) => resolve((await response.toArray()).join(""))).on("error", reject).end());
    assert.ok(!body.includes(old.id) && !body.includes(old.login.email), `${path} answered about the old account`);
  }
  const back = await fetch(`${siteUrl}/auth/v1/callback`, { redirect: "manual", headers: fromOutside });
  assert.notEqual(back.status, 404);
});

test("removing access just after a check still ends everything within 5 minutes", { skip: !process.env.SLOW }, async () => {
  const person = await new Person().signIn();
  notices.lost = true;
  try {
    await person.removeAccess();
    const removedAt = Date.now();
    const canRead = async () => (await person.call("GET", "/rest/v1/saved_items")).status === 200;
    assert.ok(await canRead());
    // An open page keeps asking, and tries every token it gets.
    while ((await canRead()) || (await person.askForSession()).session) {
      person.token = (await person.askForSession()).session?.access_token ?? person.token;
      assert.ok(Date.now() - removedAt < 300_000, "still signed in after 5 minutes");
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    console.log(`All access ended ${Math.round((Date.now() - removedAt) / 1000)} seconds after it was removed, with the notice lost.`);
  } finally {
    notices.lost = false;
  }
});

test("the live site's own check passes with platform sign-in on", () => {
  const { passed, output } = stack.runLiveCheck();
  assert.ok(passed, output);
});

test("with the setting off, everything is as it was", async (t) => {
  const beforeSwitch = await new Person().signIn();
  stack.turnPlatformSignInOff();
  // Even with the platform's settings still there.
  const site = stack.buildSite("without-platform");
  await stack.startSite(site, { ...platformSettings, WYNNCRAFT_CLIENT_ID: "made-up", WYNNCRAFT_CLIENT_SECRET: "made-up" });

  await t.test("the platform's addresses are gone, and its sessions with them", async () => {
    for (const [method, path] of [["GET", "sign-in"], ["GET", "callback"], ["GET", "session"], ["DELETE", "session"], ["POST", "logout"], ["POST", "old-sign-in"], ["GET", "old-sign-in/callback"]]) {
      assert.equal((await beforeSwitch.browser.request(`${siteUrl}/api/platform/${path}`, { method })).status, 404, `${method} ${path}`);
    }
    assert.equal((await beforeSwitch.postTrade()).status, 401);
  });

  await t.test("the old sign-in works on the site and at the data address", async () => {
    const player = newPlayer("OldName");
    const old = new Person(player);
    old.userId = await oldUser(player.uuid);
    old.token = signToken({ sub: old.userId, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 600 }, stack.jwtSecret);
    assert.deepEqual(await old.saved(), ["Old Oblivion"]);
    assert.deepEqual(await old.trades(), ["Old active: active", "Old sold: sold"]);
    assert.equal((await old.postTrade()).status, 201);

    const { status, body } = await old.call("POST", "/api/wynncraft/oauth/start", { returnTo: "/" });
    assert.equal(status, 200);
    assert.equal(new URL(body.url).searchParams.get("redirect_uri"), `${siteUrl}/api/wynncraft/oauth/callback`);
  });

  await t.test("someone new can still sign up with Discord, and use what they get", async () => {
    const token = await supabaseToken(oldLogins.newLogin(`${randomUUID()}@example.invalid`));
    const userId = claimsOf(token).sub;
    assert.equal((await call("GET", "/auth/v1/user", { token, headers: { "cf-connecting-ip": "203.0.113.9" } })).body.id, userId);
    assert.equal((await call("POST", "/rest/v1/saved_items", { token, body: { user_id: userId, item_key: "warp", item_name: "Warp" } })).status, 201);
  });

  await t.test("the live site's own check passes, without any of the new settings", async () => {
    await stack.startSite(site, { NODE_OPTIONS: platformSettings.NODE_OPTIONS });
    const { passed, output } = stack.runLiveCheck();
    assert.ok(passed, output);
  });
});
