import { createHmac, createHash, randomBytes } from "node:crypto";
import { getSupabaseAdminKey } from "@/lib/supabase-admin";

export const WYNNCRAFT_OAUTH_STATE_COOKIE = "wm_wynncraft_oauth_state";
const WYNNCRAFT_OAUTH_SCOPE = "identify";

const WYNNCRAFT_AUTHORIZE_URL = "https://wynncraft.com/authorize";
const WYNNCRAFT_TOKEN_URL = "https://api.wynncraft.com/v3/oauth/token";
const WYNNCRAFT_IDENTITY_URL = "https://api.wynncraft.com/v3/oauth/me";

interface WynncraftOAuthState {
  state: string;
  verifier: string;
  userId: string;
  redirectUri: string;
  returnTo: string;
  createdAt: number;
}

export interface WynncraftOAuthProfile {
  username?: unknown;
  primary?: unknown;
  rank?: unknown;
  supportRank?: unknown;
  shortenedRank?: unknown;
  rankBadge?: unknown;
  accessRules?: unknown;
}

export interface WynncraftOAuthIdentity {
  application?: {
    client_id?: unknown;
    scopes?: unknown;
  };
  profiles?: Record<string, WynncraftOAuthProfile>;
}

export interface WynncraftPrimaryProfile {
  uuid: string;
  username: string;
  profile: WynncraftOAuthProfile;
}

function base64Url(buffer: Buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function getStateSecret() {
  const secret = getSupabaseAdminKey();
  if (!secret) {
    throw new Error("A Supabase admin key is required for Wynncraft linking.");
  }

  return secret;
}

function signPayload(payload: string) {
  return base64Url(createHmac("sha256", getStateSecret()).update(payload).digest());
}

export function createCodeVerifier() {
  return base64Url(randomBytes(32));
}

export function createCodeChallenge(verifier: string) {
  return base64Url(createHash("sha256").update(verifier).digest());
}

export function createOAuthStateCookieValue(state: WynncraftOAuthState) {
  const payload = base64Url(Buffer.from(JSON.stringify(state), "utf8"));
  return `${payload}.${signPayload(payload)}`;
}

export function parseOAuthStateCookieValue(value: string | undefined): WynncraftOAuthState | null {
  if (!value) return null;

  const [payload, signature] = value.split(".");
  if (!payload || !signature || signPayload(payload) !== signature) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as WynncraftOAuthState;
  } catch {
    return null;
  }
}

export function buildWynncraftAuthorizeUrl({
  clientId,
  redirectUri,
  state,
  codeChallenge,
}: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}) {
  const url = new URL(WYNNCRAFT_AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", WYNNCRAFT_OAUTH_SCOPE);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge_type", "S256");
  return url;
}

export async function exchangeWynncraftCode({
  code,
  redirectUri,
  codeVerifier,
}: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}) {
  const clientId = process.env.WYNNCRAFT_CLIENT_ID;
  const clientSecret = process.env.WYNNCRAFT_CLIENT_SECRET;
  const isPrivateApplication = process.env.WYNNCRAFT_OAUTH_APPLICATION_TYPE === "private";

  if (!clientId || (isPrivateApplication && !clientSecret)) {
    throw new Error("Wynncraft OAuth client env vars are not configured.");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: codeVerifier,
  });

  if (isPrivateApplication && clientSecret) {
    body.set("client_secret", clientSecret);
  }

  const response = await fetch(WYNNCRAFT_TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
  });

  const payload = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    scope?: unknown;
    error?: unknown;
    error_description?: unknown;
  } | null;

  if (!response.ok || typeof payload?.access_token !== "string") {
    const message =
      typeof payload?.error_description === "string"
        ? payload.error_description
        : typeof payload?.error === "string"
          ? payload.error
          : "Failed to exchange Wynncraft authorization code.";
    throw new Error(message);
  }

  return {
    accessToken: payload.access_token,
    scopes: typeof payload.scope === "string" ? payload.scope.split(/\s+/).filter(Boolean) : [],
  };
}

export async function fetchWynncraftIdentity(accessToken: string) {
  const response = await fetch(WYNNCRAFT_IDENTITY_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("Failed to fetch Wynncraft identity.");
  }

  return (await response.json()) as WynncraftOAuthIdentity;
}

export function getPrimaryWynncraftProfile(
  profiles: Record<string, WynncraftOAuthProfile> | undefined
): WynncraftPrimaryProfile | null {
  const entries = Object.entries(profiles ?? {});
  const primaryEntry =
    entries.find(([, profile]) => profile.primary === true) ??
    entries.reduce<(typeof entries)[number] | null>((lowest, entry) => {
      if (!lowest) return entry;
      return entry[0].localeCompare(lowest[0]) < 0 ? entry : lowest;
    }, null);

  if (!primaryEntry) return null;

  const [uuid, profile] = primaryEntry;
  const username = typeof profile.username === "string" ? profile.username : uuid;

  return { uuid, username, profile };
}
