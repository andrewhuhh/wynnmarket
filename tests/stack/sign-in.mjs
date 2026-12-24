// Checks platform sign-in on the whole site, against the real platform with a stand-in for Microsoft.
//   INFRA_DIR=<infra>/projects/wynnmarket PLATFORM_DIR=<platform repo, after npm ci> node --test tests/stack/sign-in.mjs
// Needs Docker. Uses made-up players only. SLOW=1 adds a check that takes 5 minutes.
// STACK_NAME names the containers, SITE_PORT and the three after it are used, and STACK_DIR keeps the built site and its log.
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
    insert into api_rate_limit_buckets (key, window_start) values ('${secret}', now());`);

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
  };
  const everything = () => Object.keys(tables).map((table) => stack.psql(`select t::text from ${table} t order by 1`)).join("\n");
  const before = everything();
  assert.equal(before.split(secret).length - 1, 6, "the made-up private data is missing");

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
  assert.equal(everything(), before, "something changed");

  // Nothing else the data API offers shows it either: every table, view and function.
  const relations = stack.psql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm', 'p')").split("\n");
  for (const token of [attacker.token, undefined]) {
    for (const relation of relations) {
      const { body } = await call("GET", `/rest/v1/${relation}?select=*`, { token });
      assert.ok(!JSON.stringify(body).includes(secret), `${relation} shows private data`);
    }
    const { status } = await call("POST", "/rest/v1/rpc/sign_in_platform_player", { token, body: { player: victim.player.uuid, player_name: "Victim" } });
    assert.ok(status === 401 || status === 403 || status === 404, `sign_in_platform_player answered ${status}`);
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
  // Even with the platform's settings still there.
  const site = stack.buildSite("without-platform");
  await stack.startSite(site, { ...platformSettings, WYNNCRAFT_CLIENT_ID: "made-up", WYNNCRAFT_CLIENT_SECRET: "made-up" });

  await t.test("the platform's addresses are gone, and its sessions with them", async () => {
    for (const [method, path] of [["GET", "sign-in"], ["GET", "callback"], ["GET", "session"], ["DELETE", "session"], ["POST", "logout"]]) {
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

  await t.test("the live site's own check passes, without any of the new settings", async () => {
    await stack.startSite(site, { NODE_OPTIONS: platformSettings.NODE_OPTIONS });
    const { passed, output } = stack.runLiveCheck();
    assert.ok(passed, output);
  });
});
