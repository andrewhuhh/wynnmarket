// Checks platform sign-in on the whole site, against the real platform with stand-ins for Microsoft, Discord and Google.
//   INFRA_DIR=<infra>/projects/wynnmarket PLATFORM_DIR=<platform repo, after npm ci> node --test tests/stack/sign-in.mjs
// Needs Docker. Uses made-up players only. SLOW=1 adds a check that takes 5 minutes.
// STACK_NAME names the containers, SITE_PORT and the two after it are used, and STACK_DIR keeps the built site and its log.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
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
const { newDiscordUser, newGoogleUser } = await import(join(PLATFORM_DIR, "test/harness/logins.ts"));
const { link, someoneWith } = await import(join(PLATFORM_DIR, "test/harness/people.ts"));
const platformDatabase = await import(join(PLATFORM_DIR, "test/harness/postgres.ts"));

const cutOffFile = join(workDir, "platform-cut-off");
let platform;
let platformApp;
let platformSettings;

/** Stands between the platform and the site, to keep each logout notice and to lose some. */
const notices = { address: `http://127.0.0.1:${Number(SITE_PORT) + 2}/logout`, seen: [], answers: [], lost: false };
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
  platform = await launchService({ PLATFORM_NAME: "Test platform", SHARE_GOOGLE_ID: "on" });
  platformApp = await platform.createApp({
    name: "WynnMarket", project: "WynnMarket", redirectUri: `${siteUrl}/api/platform/callback`, logoutUri: notices.address,
    asksForDiscord: true, asksForGoogle: true,
  });
  platformSettings = {
    PLATFORM_URL: platform.url, PLATFORM_CLIENT_ID: platformApp.id, PLATFORM_CLIENT_SECRET: platformApp.secret,
    CUT_OFF_FILE: cutOffFile, SUPABASE_JWT_SECRET: stack.jwtSecret,
    NODE_OPTIONS: `--import=${join(import.meta.dirname, "outside-world.mjs")}`,
  };
  stack.startDatabase();
  await stack.startSite(stack.buildSite("with-platform", {
    NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED: "true", NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES: "discord google",
  }), platformSettings);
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

/** What a redirect back to the page says about an old account. */
function outcomeOf(response) {
  const url = new URL(response.headers.get("location"));
  assert.equal(url.origin + url.pathname, `${siteUrl}/saved`);
  const { old_account: outcome, ...details } = Object.fromEntries(url.searchParams);
  return { outcome, ...Object.fromEntries(Object.entries(details).map(([name, value]) => [name.replace("old_account_", ""), value])) };
}

/** What "Switch player" opens. The platform otherwise goes on as the player who was chosen before. */
const SWITCH_PLAYER = "/api/platform/sign-in?return_to=%2Fsaved&choose_player=1";
/** What "Find my old account" opens. */
const FIND_OLD_ACCOUNT = "/api/platform/sign-in?return_to=%2Fsaved&find_old_account=1";

/** Someone with a browser and a Minecraft player. */
class Person {
  constructor(player = newPlayer("MossyLantern")) {
    this.player = player;
    this.browser = platform.browser().useMicrosoft({ minecraft: player });
  }

  /** The logins whose box they tick at the platform. */
  shares = [];

  /** Goes to the platform and stops when it sends the browser back, before the site has seen the answer. */
  async getCode(path = "/api/platform/sign-in?return_to=%2Fsaved") {
    const start = await this.browser.request(siteUrl + path);
    assert.equal(start.status, 307);
    return this.agreeAtPlatform(start.headers.get("location"));
  }

  async agreeAtPlatform(address) {
    let page = await this.browser.open(address);
    for (let step = 0; page.url.origin !== siteUrl; step += 1) {
      const next = page.controls.find((name) => /^(Sign in with Microsoft|Share (it|them) anyway)$/.test(name)) ?? page.controls.find((name) => name.startsWith("Continue"));
      if (!next || step > 5) throw new Error(`Stuck at "${page.heading}": ${page.text}`);
      const ticked = ["discord", "google"].map((login) => {
        const box = page.document.querySelector(`input[type=checkbox][name=${login}]`);
        return [login, box && this.shares.includes(login) ? box.getAttribute("value") : []];
      });
      page = await page.click(next, next.startsWith("Continue") ? { player: this.player.uuid, ...Object.fromEntries(ticked) } : {});
    }
    return page.url.href;
  }

  async signIn() {
    const back = await this.browser.request(await this.getCode());
    assert.equal(back.headers.get("location"), `${siteUrl}/saved`);
    return this.useSession();
  }

  /** Signs in, or looks for their old account if they choose that. Returns what the site then tells them about it. */
  async outcome(path) {
    const back = await this.browser.request(await this.getCode(path));
    await this.useSession();
    return outcomeOf(back);
  }

  findOldAccount() {
    return this.outcome(FIND_OLD_ACCOUNT);
  }

  async useSession() {
    const { session } = await this.askForSession();
    assert.ok(session, "no session after signing in");
    this.userId = session.user.id;
    this.token = session.access_token;
    this.hasOldAccount = session.user.has_old_account;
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
    platform_connected_users: [own, { user_id: attacker.userId }, { old_user_id: victim.userId, user_id: attacker.userId }],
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
      find_old_accounts: { player: attacker.player.uuid, discord_id: "1", google_id: null, look_again: true },
      has_old_account: {},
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

/** A token as Supabase Auth gave them to this user, before the platform. */
const supabaseToken = (userId) => signToken(
  { sub: userId, role: "authenticated", aud: "authenticated", iss: `${siteUrl}/auth/v1`, exp: Math.floor(Date.now() / 1000) + 600 }, stack.jwtSecret);

test("the site's own addresses refuse the same tokens, and other people's trades", async () => {
  const [victim, attacker] = [await new Person(newPlayer("Victim")).signIn(), await new Person(newPlayer("Attacker")).signIn()];
  const { body: { listing } } = await victim.postTrade("Victim's trade");
  const old = await oldUser(randomUUID());
  const forAnotherAudience = signToken({ ...claimsOf(victim.token), aud: "somewhere-else" }, stack.jwtSecret);

  for (const [kind, token] of Object.entries({ ...badTokens(victim, attacker), "for another audience": forAnotherAudience, "from the old sign-in": supabaseToken(old), "none": undefined })) {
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

/** A user from before the platform who never linked a player, and signed in with these logins. */
async function unlinkedUser({ discord, google, saved = [], trades = [] } = {}) {
  const { status, body: user } = await call("POST", "/auth/v1/admin/users", {
    key: stack.serviceKey, token: stack.serviceKey, body: { email: `${randomUUID()}@example.invalid`, email_confirm: true },
  });
  assert.equal(status, 200);
  for (const [provider, login] of Object.entries({ discord, google })) {
    if (login) stack.psql(`insert into auth.identities (provider, provider_id, user_id, identity_data) values ('${provider}', '${login.id}', '${user.id}', '{}')`, { user: "postgres" });
  }
  for (const name of saved) {
    stack.psql(`insert into saved_items (user_id, item_key, item_name) values ('${user.id}', '${name.toLowerCase()}', '${name}')`);
  }
  for (const note of trades) {
    stack.psql(`insert into market_listings (user_id, side, item_name, price, note, lister_uuid, lister_username)
      values ('${user.id}', 'sell', 'Oblivion', 5, '${note}', '${randomUUID()}', 'OldName')`);
  }
  return { id: user.id };
}

const newDiscord = () => newDiscordUser("mossy_on_discord");
const newGoogle = () => newGoogleUser("mossy.lantern");

/** People with one account at the platform, which these logins are linked to. Each has their own browser and player, and shares all the logins. */
async function peopleSharing(logins, ...names) {
  const { browser, players } = await someoneWith(platform, ...names);
  if (logins.discord) await link(browser.useDiscord(logins.discord), "Discord");
  if (logins.google) await link(browser.useGoogle(logins.google), "Google");
  return players.map((player) => Object.assign(new Person(player), { shares: Object.keys(logins) }));
}

const NOTHING_SAID = { outcome: undefined };

test("someone who shares their Discord gets the saved items and trades of the old account with that ID", async () => {
  const discord = newDiscord();
  await unlinkedUser({ discord, saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  const [person] = await peopleSharing({ discord }, "MossyLantern");

  assert.deepEqual(await person.outcome(), { outcome: "found", saved: "2", trades: "1", accounts: "1", player: "MossyLantern", shared: "discord" });
  assert.deepEqual(await person.saved(), ["Oblivion", "Warp"]);
  assert.deepEqual(await person.trades(), ["Old trade: active"]);
  assert.equal(person.hasOldAccount, true);
  assert.deepEqual(await person.outcome(), NOTHING_SAID, "they are told once");
});

test("the same with Google", async () => {
  const google = newGoogle();
  await unlinkedUser({ google, saved: ["Warp"] });
  const [person] = await peopleSharing({ google }, "MossyLantern");

  assert.deepEqual(await person.outcome(), { outcome: "found", saved: "1", trades: "0", accounts: "1", player: "MossyLantern", shared: "google" });
  assert.deepEqual(await person.saved(), ["Warp"]);
});

test("with both, two old accounts are added up in one message, and one account with both logins counts once", async () => {
  const [discord, google] = [newDiscord(), newGoogle()];
  await unlinkedUser({ discord, saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  await unlinkedUser({ google, saved: ["Idol"], trades: ["Older trade"] });
  const [person] = await peopleSharing({ discord, google }, "MossyLantern");
  assert.deepEqual(await person.outcome(), { outcome: "found", saved: "3", trades: "2", accounts: "2", player: "MossyLantern", shared: "discord google" });
  assert.deepEqual(await person.saved(), ["Idol", "Oblivion", "Warp"]);
  assert.deepEqual(await person.trades(), ["Old trade: active", "Older trade: active"]);

  const both = { discord: newDiscord(), google: newGoogle() };
  await unlinkedUser({ ...both, saved: ["Warp"] });
  const [other] = await peopleSharing(both, "Tinbirch_");
  assert.deepEqual(await other.outcome(), { outcome: "found", saved: "1", trades: "0", accounts: "1", player: "Tinbirch_", shared: "discord google" });
});

/** Every row in one of these tables that belongs to a user, as text. */
const rowsOf = (userId, table) => stack.psql(`select t::text from ${table} t where user_id::text = '${userId}' order by 1`);
const dataOf = (userId) => ["saved_items", "market_listings", "chat_messages"].map((table) => rowsOf(userId, table)).join("\n--\n");

test("an old account is added to what the player already has: nothing is overwritten or lost, and the same item appears once", async () => {
  const discord = newDiscord();
  const [person] = await peopleSharing({ discord }, "MossyLantern");
  person.shares = [];
  await person.signIn();
  await person.save("Warp");
  await person.save("Idol");
  assert.equal((await person.postTrade("New trade")).status, 201);
  const own = dataOf(person.userId).split("\n").filter((row) => row.length > 2);
  const old = await unlinkedUser({ discord, saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  stack.psql(`
    update saved_items set item_name = 'WARP', saved_at = '2026-01-02', created_at = '2026-01-01' where user_id = '${old.id}' and item_key = 'warp';
    update saved_items set saved_at = '2026-01-04', created_at = '2026-01-03' where user_id = '${old.id}' and item_key = 'oblivion';
    insert into chat_messages (message, user_id) values ('Old message', '${old.id}');
    insert into market_listings (user_id, side, item_name, price, note, status, lister_uuid, lister_username, created_at, bumped_at, expires_at, updated_at)
      values ('${old.id}', 'buy', 'Warp', 7, 'Sold long ago', 'sold', 'old-uuid', 'OldName', '2026-02-01', '2026-02-02', '2026-02-15', '2026-02-03');`);
  const oldTrades = rowsOf(old.id, "market_listings");

  person.shares = ["discord"];
  const { outcome, saved, trades } = await person.findOldAccount();
  assert.deepEqual({ outcome, saved, trades }, { outcome: "found", saved: "1", trades: "2" });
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

test("every table that says whose something is, is one that finding an account deals with", () => {
  const known = ["chat_messages.user_id", "market_listings.user_id", "platform_connected_users.old_user_id", "platform_connected_users.user_id",
    "platform_users.user_id", "saved_items.user_id", "wynncraft_connections.user_id"];
  const byKey = stack.psql(`
    select format('%s.%s', conrelid::regclass, attname) from pg_constraint join pg_attribute on attrelid = conrelid and attnum = any(conkey)
    where confrelid = 'auth.users'::regclass and connamespace = 'public'::regnamespace`, { user: "postgres" }).split("\n");
  const byName = stack.psql(`
    select format('%s.%s', attrelid::regclass, attname) from pg_attribute join pg_class on pg_class.oid = attrelid
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and attnum > 0 and not attisdropped
      and attname ~ '(user|account|owner|author|member|profile)_?(id|uuid)$'`).split("\n");
  assert.deepEqual([...new Set([...byKey, ...byName])].sort(), known);
});

test("an ID without an old account is looked up once, and kept nowhere", async () => {
  const logins = { discord: newDiscord(), google: newGoogle() };
  const [person] = await peopleSharing(logins, "MossyLantern");
  const back = await person.browser.request(await person.getCode());
  await person.useSession();
  const nothing = { outcome: "not_found", player: "MossyLantern", shared: "discord google" };
  assert.deepEqual(outcomeOf(back), nothing);
  assert.equal(person.hasOldAccount, false);
  assert.deepEqual(await person.outcome(), NOTHING_SAID, "signing in again must not say it again");
  assert.deepEqual(await person.findOldAccount(), nothing, "asking for it must");

  const kept = {
    "the database": stack.compose("exec", "-T", "db", "pg_dump", "-U", "postgres", "--data-only", "wynnmarket"),
    "the site's log": stack.siteLog(),
    "the other logs": stack.compose("logs"),
    "the answer to the browser": JSON.stringify([[...back.headers], await back.text(), await person.askForSession(), person.browser.cookiesFor(siteUrl)]),
  };
  assert.ok(kept["the database"].includes(person.userId) && kept["the other logs"].length > 0);
  for (const [where, text] of Object.entries(kept)) {
    for (const { id } of Object.values(logins)) assert.ok(!text.includes(id), `an ID is in ${where}`);
  }
});

test("an old account belongs to the first player who shares its ID, for good", async () => {
  const discord = newDiscord();
  await unlinkedUser({ discord, saved: ["Warp"], trades: ["Old trade"] });
  const [first, other] = await peopleSharing({ discord }, "First", "Other");
  assert.equal((await first.outcome()).outcome, "found");
  const before = dataOf(first.userId);

  assert.deepEqual(await first.findOldAccount(), { outcome: "already_yours", player: "First", shared: "discord" });
  assert.deepEqual(await other.outcome(SWITCH_PLAYER), { outcome: "other_player", player: "First", shared: "discord" });
  assert.deepEqual([await other.saved(), await other.trades(), other.hasOldAccount], [[], [], false]);
  assert.equal(dataOf(first.userId), before);
});

/** An old user who linked this player in the old way, as Wynncraft confirmed. */
async function linkedUser(player, logins) {
  const old = await unlinkedUser({ ...logins, saved: ["Warp"], trades: ["Old trade"] });
  stack.psql(`insert into wynncraft_connections (user_id, wynncraft_uuid, username, raw_identity)
    values ('${old.id}', '${player.uuid}', '${player.name}', '${JSON.stringify({ profiles: { [player.uuid]: {} } })}')`);
  return old;
}

test("an account that connects by itself shows as connected, without sharing anything", async () => {
  const discord = newDiscord();
  const [person] = await peopleSharing({ discord }, "Mossy");
  const old = await linkedUser(person.player, { discord });
  person.shares = [];
  await person.signIn();
  assert.deepEqual([person.userId, person.hasOldAccount, await person.saved()], [old.id, true, ["Warp"]]);
  person.shares = ["discord"];
  assert.deepEqual(await person.findOldAccount(), { outcome: "already_yours", player: "Mossy", shared: "discord" });
});

test("an old account with another player stays there, whether or not that player has signed in, and the person reads which one", async () => {
  const discord = newDiscord();
  const [main, alt] = await peopleSharing({ discord }, "MainPlayer", "AltPlayer");
  const old = await linkedUser(main.player, { discord });
  const before = dataOf(old.id);

  const elsewhere = { outcome: "other_player", player: "MainPlayer", shared: "discord" };
  assert.deepEqual(await alt.outcome(), elsewhere);
  main.shares = [];
  assert.deepEqual(await main.outcome(SWITCH_PLAYER), NOTHING_SAID);
  assert.equal(main.userId, old.id);
  assert.deepEqual(await alt.findOldAccount(), elsewhere);
  await main.call("DELETE", `/rest/v1/wynncraft_connections?user_id=eq.${main.userId}`);
  assert.deepEqual(await alt.findOldAccount(), { outcome: "other_player", shared: "discord" });
  assert.deepEqual([dataOf(old.id), await alt.saved()], [before, []]);
});

test("someone who doesn't share a login is signed in all the same, and can change their mind", async () => {
  const discord = newDiscord();
  await unlinkedUser({ discord, saved: ["Warp"] });
  const [person] = await peopleSharing({ discord }, "MossyLantern");
  person.shares = [];
  assert.deepEqual(await person.outcome(), NOTHING_SAID);
  assert.equal(person.hasOldAccount, false);
  assert.deepEqual(await person.findOldAccount(), { outcome: "refused" });
  assert.deepEqual(await person.saved(), []);

  person.shares = ["discord"];
  assert.equal((await person.findOldAccount()).outcome, "found");
  assert.deepEqual(await person.saved(), ["Warp"]);
});

test("going back at the platform is a no, and says so only to someone who was looking", async () => {
  const person = await new Person().signIn();
  const goBack = async (path) => {
    const start = await person.browser.request(siteUrl + path);
    const page = await person.browser.open(start.headers.get("location"));
    return outcomeOf(await person.browser.request((await page.click("Back to WynnMarket")).url.href));
  };
  assert.deepEqual(await goBack(FIND_OLD_ACCOUNT), { outcome: "refused" });
  assert.deepEqual(await goBack(SWITCH_PLAYER), NOTHING_SAID);
  assert.equal((await person.askForSession()).session.user.id, person.userId);
});

test("if it fails at the very end, both accounts are as they were, the person is signed in and can try again", async () => {
  const discord = newDiscord();
  const old = await unlinkedUser({ discord, saved: ["Oblivion", "Warp"], trades: ["Old trade"] });
  stack.psql(`insert into chat_messages (message, user_id) values ('Old message', '${old.id}')`);
  const [person] = await peopleSharing({ discord }, "MossyLantern");
  person.shares = [];
  await person.signIn();
  await person.save("Warp");
  await person.postTrade("New trade");
  const before = [dataOf(old.id), dataOf(person.userId)];
  person.shares = ["discord"];

  // Fails when everything has been written and the database is about to keep it.
  stack.psql(`
    create function fail_late() returns trigger language plpgsql as $$ begin raise exception 'made-up failure'; end $$;
    create constraint trigger fail_late after update on chat_messages deferrable initially deferred for each row execute function fail_late();`);
  let failed;
  try {
    failed = await person.findOldAccount();
  } finally {
    stack.psql("drop trigger fail_late on chat_messages; drop function fail_late();");
  }
  assert.deepEqual(failed, { outcome: "failed" });
  assert.deepEqual([dataOf(old.id), dataOf(person.userId), person.hasOldAccount], [...before, false]);
  assert.ok(!(stack.siteLog() + stack.compose("logs")).includes(discord.id), "the ID is in a log");

  const { outcome, saved, trades } = await person.findOldAccount();
  assert.deepEqual({ outcome, saved, trades }, { outcome: "found", saved: "1", trades: "1" });
  assert.deepEqual(await person.saved(), ["Oblivion", "Warp"]);
});

test("of three players who share the same ID at once, one gets everything and the others nothing", async () => {
  for (let round = 0; round < 4; round += 1) {
    const logins = { discord: newDiscord(), google: newGoogle() };
    await unlinkedUser({ discord: logins.discord, saved: ["Oblivion"], trades: ["Old trade"] });
    await unlinkedUser({ google: logins.google, saved: ["Warp"] });
    const people = await peopleSharing(logins, "One", "Two", "Three");
    const codes = [];
    for (const person of people) codes.push(await person.getCode(SWITCH_PLAYER));
    const answers = await Promise.all(people.map((person, index) => person.browser.request(codes[index])));
    assert.deepEqual(answers.map((answer) => outcomeOf(answer).outcome).sort(), ["found", "other_player", "other_player"]);
    for (const [index, person] of people.entries()) {
      await person.useSession();
      const won = outcomeOf(answers[index]).outcome === "found";
      assert.deepEqual([await person.saved(), await person.trades()], won ? [["Oblivion", "Warp"], ["Old trade: active"]] : [[], []]);
    }
  }
});

test("two old accounts found for one player at once are both added", async () => {
  for (let round = 0; round < 4; round += 1) {
    const names = Array.from({ length: 40 }, (_, index) => `Item ${String(index).padStart(2, "0")}`);
    const [discord, google] = [newDiscord(), newGoogle()];
    const olds = [await unlinkedUser({ discord, saved: ["Warp"] }), await unlinkedUser({ google, saved: ["Oblivion"] })];
    // The same items, stored in opposite orders.
    stack.psql(names.map((name) => `insert into saved_items values ('${olds[0].id}', '${name}', '${name}');`).join(""));
    stack.psql(names.toReversed().map((name) => `insert into saved_items values ('${olds[1].id}', '${name}', '${name}');`).join(""));
    const person = await new Person(newPlayer("InAHurry")).signIn();
    const find = (logins) => call("POST", "/rest/v1/rpc/find_old_accounts", {
      key: stack.serviceKey, token: stack.serviceKey, body: { player: person.player.uuid, discord_id: null, google_id: null, look_again: true, ...logins },
    });
    const answers = await Promise.all([find({ discord_id: discord.id }), find({ google_id: google.id })]);
    assert.deepEqual(answers.map(({ body }) => body.outcome), ["found", "found"]);
    assert.deepEqual(await person.saved(), [...names, "Oblivion", "Warp"]);
  }
});

const connectedTo = (userId) => stack.psql(`select user_id from platform_connected_users where old_user_id = '${userId}'`);

test("nobody can make someone else's browser take an old account, or give theirs away", async () => {
  const discord = newDiscord();
  const old = await unlinkedUser({ discord, trades: ["Planted"] });
  const [attacker] = await peopleSharing({ discord }, "Attacker");
  const victim = await new Person(newPlayer("Victim")).signIn();

  const answer = await attacker.getCode(FIND_OLD_ACCOUNT);
  assert.match((await victim.browser.request(answer)).headers.get("location"), /sign_in=failed/);
  await victim.getCode(FIND_OLD_ACCOUNT);
  assert.deepEqual(outcomeOf(await victim.browser.request(answer)), { outcome: "failed" });
  assert.equal(connectedTo(old.id), "");
  assert.equal((await victim.askForSession()).session.user.id, victim.userId);
});

test("while the platform doesn't let the site ask for these logins, people sign in without them", async () => {
  const [person] = await peopleSharing({ discord: newDiscord() }, "MossyLantern");
  const allow = (change) => Promise.all(["app", "app_approval"].map((table) => platform.db.query(`UPDATE ${table} SET scopes = ${change}`)));
  await allow("array_remove(array_remove(scopes, 'discord'), 'google')");
  try {
    const refused = await person.browser.request(await person.getCode());
    assert.equal(refused.headers.get("location"), `${siteUrl}/api/platform/sign-in?return_to=%2Fsaved&choose_player=1&without_old_logins=1`);
    assert.deepEqual(await person.outcome("/api/platform/sign-in?return_to=%2Fsaved&choose_player=1&without_old_logins=1"), NOTHING_SAID);
    assert.deepEqual(await person.findOldAccount(), { outcome: "failed" });
    assert.deepEqual(await person.saved(), []);
  } finally {
    await allow("scopes || '{discord,google}'");
  }
  assert.equal((await person.findOldAccount()).outcome, "not_found");
});

test("an old account can't be used at the data address, even with a token Supabase Auth gave it", async () => {
  const old = await unlinkedUser({ saved: ["Warp"], trades: ["Old trade"] });
  const token = supabaseToken(old.id);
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

test("from outside, the old sign-in service does nothing", async () => {
  const old = await unlinkedUser();
  const token = supabaseToken(old.id);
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
    assert.ok(!body.includes(old.id), `${path} answered about the old account`);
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

test("without the setting for it, nobody is asked for a login and nothing is looked up", async () => {
  await stack.startSite(stack.buildSite("without-old-accounts", { NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED: "true" }), platformSettings);
  const discord = newDiscord();
  const old = await unlinkedUser({ discord, saved: ["Warp"] });
  const [person] = await peopleSharing({ discord }, "MossyLantern");
  const start = await person.browser.request(`${siteUrl}/api/platform/sign-in?return_to=%2Fsaved`);
  assert.equal(new URL(start.headers.get("location")).searchParams.get("scope"), "openid profile");
  assert.deepEqual(await person.outcome(), NOTHING_SAID);
  assert.deepEqual(await person.findOldAccount(), NOTHING_SAID);
  assert.deepEqual([await person.saved(), person.hasOldAccount, connectedTo(old.id)], [[], false, ""]);
});

test("with platform sign-in off, nobody can sign in, and visitors can still use the site", async () => {
  const beforeSwitch = await new Person().signIn();
  // Even with the platform's settings still there.
  await stack.startSite(stack.buildSite("without-platform"), platformSettings);
  for (const [method, path] of [["GET", "sign-in"], ["GET", "callback"], ["GET", "session"], ["DELETE", "session"], ["POST", "logout"]]) {
    assert.equal((await beforeSwitch.browser.request(`${siteUrl}/api/platform/${path}`, { method })).status, 404, `${method} ${path}`);
  }
  assert.equal((await beforeSwitch.postTrade()).status, 401);
  assert.equal((await call("POST", "/api/trade/listings", { token: supabaseToken(beforeSwitch.userId), body: {} })).status, 401);
  assert.equal((await call("GET", "/api/items?limit=1")).status, 200);
});
