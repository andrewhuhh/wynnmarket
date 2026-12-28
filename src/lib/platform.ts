import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import * as oidc from "openid-client";

const PLAYER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const TIMEOUT_SECONDS = 5;

export interface ProvenPlayer {
  uuid: string;
  name: string;
}

export interface PlatformSignIn {
  player: ProvenPlayer;
  refreshToken: string;
  /** Just before the platform was asked, so nothing is counted as checked later than it was. */
  checkedAt: Date;
}

export interface SignInAttempt {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  /** Set if this sign-in finishes connecting an old account. See old-sign-in.ts. */
  oldSignIn?: string;
}

interface Platform {
  config: oidc.Configuration;
  clientId: string;
  keys: JWTVerifyGetKey;
}

let connected: Promise<Platform> | undefined;

export function requireSetting(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Platform sign-in needs ${name}.`);
  return value;
}

function connect() {
  connected ??= readPlatform().catch((error) => {
    connected = undefined;
    throw error;
  });
  return connected;
}

async function readPlatform(): Promise<Platform> {
  const url = new URL(requireSetting("PLATFORM_URL"));
  const clientId = requireSetting("PLATFORM_CLIENT_ID");
  const onThisComputer = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  const config = await oidc.discovery(url, clientId, requireSetting("PLATFORM_CLIENT_SECRET"), undefined, {
    timeout: TIMEOUT_SECONDS,
    // Without the first, the library trusts the connection and doesn't check an ID token's signature.
    execute: [oidc.enableNonRepudiationChecks, ...(onThisComputer ? [oidc.allowInsecureRequests] : [])],
  });
  const keys = createRemoteJWKSet(new URL(config.serverMetadata().jwks_uri!));
  return { config, clientId, keys };
}

export async function startSignIn({ redirectUri, returnTo, choosePlayer }: { redirectUri: string; returnTo: string; choosePlayer: boolean }) {
  const { config } = await connect();
  const attempt: SignInAttempt = {
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(),
    returnTo,
  };
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: "openid profile",
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier),
    code_challenge_method: "S256",
    ...(choosePlayer && { prompt: "select_account" }),
  });
  return { url, attempt };
}

/** Swaps the code for tokens and checks the ID token: signature, issuer, app, expiry and nonce. */
export async function finishSignIn(callbackUrl: URL, attempt: SignInAttempt): Promise<PlatformSignIn> {
  const { config } = await connect();
  const checkedAt = new Date();
  const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
    expectedState: attempt.state,
    expectedNonce: attempt.nonce,
    pkceCodeVerifier: attempt.verifier,
    idTokenExpected: true,
  });
  const uuid = tokens.claims()!.sub;
  const { name } = await oidc.fetchUserInfo(config, tokens.access_token, uuid);
  if (!PLAYER_ID.test(uuid) || !name || !tokens.refresh_token) {
    throw new Error("The platform's answer has no player or can't be renewed.");
  }
  return { player: { uuid, name }, refreshToken: tokens.refresh_token, checkedAt };
}

export const wasCancelled = (error: unknown) =>
  error instanceof oidc.AuthorizationResponseError && error.error === "access_denied";

/** Uses up the refresh token. Returns null if the platform says this sign-in has ended. */
export async function renewSignIn(refreshToken: string, playerUuid: string) {
  const { config } = await connect();
  const checkedAt = new Date();
  try {
    const tokens = await oidc.refreshTokenGrant(config, refreshToken);
    const claims = tokens.claims();
    if (claims && claims.sub !== playerUuid) return null;
    return { refreshToken: tokens.refresh_token ?? refreshToken, checkedAt };
  } catch (error) {
    if (error instanceof oidc.ResponseBodyError && error.error === "invalid_grant") return null;
    throw error;
  }
}

/** Checks a logout notice as OpenID Connect Back-Channel Logout says to, and returns whose sign-in ended. */
export async function readLogoutNotice(token: string) {
  const { config, clientId, keys } = await connect();
  return checkLogoutNotice(token, keys, { issuer: config.serverMetadata().issuer, audience: clientId });
}

export async function checkLogoutNotice(token: string, keys: JWTVerifyGetKey, expected: { issuer: string; audience: string }) {
  const { payload } = await jwtVerify(token, keys, {
    ...expected,
    typ: "logout+jwt",
    maxTokenAge: "5 minutes",
    clockTolerance: "30 seconds",
    requiredClaims: ["sub", "exp", "jti"],
  });
  const event = (payload.events as Record<string, unknown> | undefined)?.[LOGOUT_EVENT];
  if (typeof event !== "object" || event === null || "nonce" in payload || !PLAYER_ID.test(payload.sub!)) {
    throw new InvalidLogoutNotice("Not a logout notice about a player.");
  }
  return { playerUuid: payload.sub!, issuedAt: new Date(payload.iat! * 1000) };
}

export class InvalidLogoutNotice extends Error {}
