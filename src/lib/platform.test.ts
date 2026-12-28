import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT, type JWTPayload } from "jose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkLogoutNotice, finishSignIn, mayNotAsk, renewSignIn, wasCancelled } from "./platform";

const PLATFORM = "https://platform.example";
const APP = "wynnmarket";
const APP_SECRET = "made-up-secret-made-up-secret-made-up";
const PLAYER = "0f5c2a4e-3b1d-4c8a-9e7f-2d6b1a8c4e30";
const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const ATTEMPT = { state: "made-up-state", nonce: "made-up-nonce", verifier: "v".repeat(43), returnTo: "/", asksForOldLogins: false, findOldAccount: false };
const CALLBACK = new URL(`https://wynnmarket.example/api/platform/callback?code=made-up&state=${ATTEMPT.state}&iss=${encodeURIComponent(PLATFORM)}`);

let platformKeys: Awaited<ReturnType<typeof generateKeyPair>>;
let strangerKeys: typeof platformKeys;
let answers: { token: () => Response; userinfo: object };

const now = () => Math.floor(Date.now() / 1000);
const sign = (claims: JWTPayload, { key = platformKeys.privateKey, alg = "RS256", typ = "JWT" }: { key?: CryptoKey | Uint8Array; alg?: string; typ?: string } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg, typ, kid: "platform" }).sign(key);
const tokens = (idToken: string | undefined, rest: object = { refresh_token: "made-up-refresh" }) =>
  Response.json({ access_token: "made-up-access", token_type: "Bearer", expires_in: 300, id_token: idToken, ...rest });

beforeAll(async () => {
  [platformKeys, strangerKeys] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
  const publicKey = { ...(await exportJWK(platformKeys.publicKey)), kid: "platform", alg: "RS256", use: "sig" };
  vi.stubEnv("PLATFORM_URL", PLATFORM);
  vi.stubEnv("PLATFORM_CLIENT_ID", APP);
  vi.stubEnv("PLATFORM_CLIENT_SECRET", APP_SECRET);
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    if (pathname === "/token") return answers.token();
    if (pathname === "/me") return Response.json(answers.userinfo);
    if (pathname === "/jwks") return Response.json({ keys: [publicKey] });
    return Response.json({
      issuer: PLATFORM,
      authorization_endpoint: `${PLATFORM}/auth`,
      token_endpoint: `${PLATFORM}/token`,
      userinfo_endpoint: `${PLATFORM}/me`,
      jwks_uri: `${PLATFORM}/jwks`,
      id_token_signing_alg_values_supported: ["RS256"],
      authorization_response_iss_parameter_supported: true,
    });
  });
});

describe("startSignIn", () => {
  const REDIRECT = { redirectUri: "https://wynnmarket.example/api/platform/callback", returnTo: "/" };
  /** What the platform is asked, with this setting for finding old accounts. */
  async function askedWith(setting: string | undefined, options = {}) {
    vi.stubEnv("NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES", setting);
    vi.resetModules();
    const { startSignIn } = await import("./platform");
    const { url, attempt } = await startSignIn({ ...REDIRECT, ...options });
    return { scope: url.searchParams.get("scope"), prompt: url.searchParams.get("prompt"), asks: attempt.asksForOldLogins, finds: attempt.findOldAccount };
  }

  it.each([
    [undefined, "openid profile"],
    ["", "openid profile"],
    ["google", "openid profile"],
    ["discord wynncraft.stats", "openid profile"],
    ["discord", "openid profile discord"],
    ["discord google", "openid profile discord google"],
  ])("asks for old logins only as set: %o", async (setting, scope) => {
    expect(await askedWith(setting)).toEqual({ scope, prompt: null, asks: scope !== "openid profile", finds: false });
  });

  it("asks again when someone looks for their old account, and leaves the logins out when told to", async () => {
    expect(await askedWith("discord", { findOldAccount: true })).toEqual({ scope: "openid profile discord", prompt: "consent", asks: true, finds: true });
    expect(await askedWith("discord", { choosePlayer: true, withoutOldLogins: true })).toEqual({ scope: "openid profile", prompt: "select_account", asks: false, finds: false });
  });
});

describe("finishSignIn", () => {
  const goodClaims = () => ({ iss: PLATFORM, aud: APP, sub: PLAYER, nonce: ATTEMPT.nonce, iat: now(), exp: now() + 300 });

  beforeEach(() => {
    answers = { token: () => tokens(undefined), userinfo: { sub: PLAYER, name: "MossyLantern" } };
  });

  it("returns the player the platform proved", async () => {
    const idToken = await sign(goodClaims());
    answers.token = () => tokens(idToken);
    expect(await finishSignIn(CALLBACK, ATTEMPT)).toMatchObject({
      player: { uuid: PLAYER, name: "MossyLantern" },
      refreshToken: "made-up-refresh",
      oldLogins: {},
    });
  });

  it("returns the IDs the person shares, and nothing else about those logins", async () => {
    const idToken = await sign(goodClaims());
    answers.token = () => tokens(idToken);
    answers.userinfo = { ...answers.userinfo, discord_id: "123", discord_username: "mossy" };
    expect((await finishSignIn(CALLBACK, ATTEMPT)).oldLogins).toEqual({ discord: "123" });
    answers.userinfo = { ...answers.userinfo, discord_id: { not: "text" }, google_id: "456" };
    expect((await finishSignIn(CALLBACK, ATTEMPT)).oldLogins).toEqual({ google: "456" });
  });

  it("tells a person who stopped from an app that may not ask", async () => {
    const answerWith = (code: string) => {
      const callback = new URL(CALLBACK);
      callback.searchParams.delete("code");
      callback.searchParams.set("error", code);
      return finishSignIn(callback, ATTEMPT).catch((error) => [wasCancelled(error), mayNotAsk(error)]);
    };
    expect(await answerWith("access_denied")).toEqual([true, false]);
    expect(await answerWith("invalid_scope")).toEqual([false, true]);
    expect(await answerWith("server_error")).toEqual([false, false]);
  });

  it.each<[string, () => string | Promise<string>]>([
    ["from another sign-in", () => sign({ ...goodClaims(), nonce: "another" })],
    ["without a nonce", () => sign({ ...goodClaims(), nonce: undefined })],
    ["for another app", () => sign({ ...goodClaims(), aud: "another-app" })],
    ["from another issuer", () => sign({ ...goodClaims(), iss: "https://elsewhere.example" })],
    ["that has expired", () => sign({ ...goodClaims(), iat: now() - 900, exp: now() - 600 })],
    ["signed with a stranger's key", () => sign(goodClaims(), { key: strangerKeys.privateKey })],
    ["signed with the app's secret", () => sign(goodClaims(), { key: new TextEncoder().encode(APP_SECRET), alg: "HS256" })],
    ["without a signature", () => new UnsecuredJWT(goodClaims()).encode()],
  ])("refuses an ID token %s", async (_name, makeToken) => {
    const idToken = await makeToken();
    answers.token = () => tokens(idToken);
    await expect(finishSignIn(CALLBACK, ATTEMPT)).rejects.toThrow();
  });

  it("refuses a proven someone who isn't a player", async () => {
    const idToken = await sign({ ...goodClaims(), sub: "someone" });
    answers = { token: () => tokens(idToken), userinfo: { sub: "someone", name: "MossyLantern" } };
    await expect(finishSignIn(CALLBACK, ATTEMPT)).rejects.toThrow("has no player");
  });

  it("refuses an answer with no ID token, no way to renew, or someone else's name", async () => {
    await expect(finishSignIn(CALLBACK, ATTEMPT)).rejects.toThrow();
    const idToken = await sign(goodClaims());
    answers.token = () => tokens(idToken, {});
    await expect(finishSignIn(CALLBACK, ATTEMPT)).rejects.toThrow("can't be renewed");
    answers.token = () => tokens(idToken);
    answers.userinfo = { sub: "11111111-1111-4111-8111-111111111111", name: "SomeoneElse" };
    await expect(finishSignIn(CALLBACK, ATTEMPT)).rejects.toThrow();
  });

  it("refuses a callback with another state or from another issuer", async () => {
    const idToken = await sign(goodClaims());
    answers.token = () => tokens(idToken);
    for (const [name, value] of [["state", "another"], ["iss", "https://elsewhere.example"]]) {
      const callback = new URL(CALLBACK);
      callback.searchParams.set(name, value);
      await expect(finishSignIn(callback, ATTEMPT)).rejects.toThrow();
    }
  });
});

describe("renewSignIn", () => {
  it("tells an ended sign-in from a platform that can't answer", async () => {
    answers.token = () => tokens(undefined, { refresh_token: "next" });
    expect(await renewSignIn("made-up-refresh", PLAYER)).toMatchObject({ refreshToken: "next" });
    answers.token = () => Response.json({ error: "invalid_grant" }, { status: 400 });
    expect(await renewSignIn("made-up-refresh", PLAYER)).toBeNull();
    answers.token = () => new Response("Bad gateway", { status: 502 });
    await expect(renewSignIn("made-up-refresh", PLAYER)).rejects.toThrow();
    answers.token = () => Response.json({ error: "invalid_client" }, { status: 401 });
    await expect(renewSignIn("made-up-refresh", PLAYER)).rejects.toThrow();
  });
});

describe("checkLogoutNotice", () => {
  const goodClaims = () => ({ iss: PLATFORM, aud: APP, sub: PLAYER, jti: "made-up", iat: now(), exp: now() + 120, events: { [LOGOUT_EVENT]: {} } });
  const check = (token: string) => checkLogoutNotice(token, async () => platformKeys.publicKey, { issuer: PLATFORM, audience: APP });
  const asNotice = { typ: "logout+jwt" };

  it("returns whose sign-in ended and when", async () => {
    const claims = goodClaims();
    expect(await check(await sign(claims, asNotice))).toEqual({ playerUuid: PLAYER, issuedAt: new Date(claims.iat * 1000) });
  });

  it.each<[string, () => string | Promise<string>]>([
    ["for another app", () => sign({ ...goodClaims(), aud: "another-app" }, asNotice)],
    ["from another issuer", () => sign({ ...goodClaims(), iss: "https://elsewhere.example" }, asNotice)],
    ["signed with a stranger's key", () => sign(goodClaims(), { ...asNotice, key: strangerKeys.privateKey })],
    ["without a signature", () => new UnsecuredJWT(goodClaims()).encode()],
    ["of another type", () => sign(goodClaims())],
    ["that has expired", () => sign({ ...goodClaims(), iat: now() - 200, exp: now() - 60 }, asNotice)],
    ["made long ago", () => sign({ ...goodClaims(), iat: now() - 3600 }, asNotice)],
    ["with a nonce, like an ID token", () => sign({ ...goodClaims(), nonce: "x" }, asNotice)],
    ["about no event", () => sign({ ...goodClaims(), events: undefined }, asNotice)],
    ["about another event", () => sign({ ...goodClaims(), events: { "https://elsewhere.example/event": {} } }, asNotice)],
    ["about nobody", () => sign({ ...goodClaims(), sub: undefined }, asNotice)],
    ["about something that isn't a player", () => sign({ ...goodClaims(), sub: "*" }, asNotice)],
  ])("refuses a notice %s", async (_name, makeToken) => {
    await expect(check(await makeToken())).rejects.toThrow();
  });
});
