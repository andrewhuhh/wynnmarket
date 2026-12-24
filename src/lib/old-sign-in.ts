import { createHash, randomBytes } from "node:crypto";
import * as oidc from "openid-client";
import type { OldAccountOutcome } from "@/lib/old-account-outcome";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { getSupabaseUrl } from "@/lib/supabase-url";

/** Old accounts signed in with these through Supabase Auth, before the platform. */
const PROVIDERS = ["google", "discord"] as const;
export type OldSignInProvider = (typeof PROVIDERS)[number];
export const isOldSignInProvider = (value: unknown): value is OldSignInProvider => PROVIDERS.some((provider) => provider === value);

export interface OldSignInAttempt {
  /** Only the browser that started can finish: Supabase Auth's code is worth nothing without this. */
  verifier: string;
  returnTo: string;
}

const TIMEOUT_MS = 10_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const oldSignIns = () => createSupabaseAdminClient().from("platform_old_sign_ins");

function askSupabaseAuth(path: string, options: RequestInit = {}) {
  return fetch(`${getSupabaseUrl()}/auth/v1${path}`, {
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...options,
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, "Content-Type": "application/json", ...options.headers },
  });
}

/** Returns the address where the person signs in with Google or Discord. */
export async function startOldSignIn({ provider, redirectUri, returnTo }: { provider: OldSignInProvider; redirectUri: string; returnTo: string }) {
  const attempt: OldSignInAttempt = { verifier: oidc.randomPKCECodeVerifier(), returnTo };
  const params = new URLSearchParams({
    provider,
    redirect_to: redirectUri,
    code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier),
    code_challenge_method: "s256",
    // Google otherwise goes ahead with whoever is signed in there, which may not be who had the account. Discord always asks.
    ...(provider === "google" && { prompt: "select_account" }),
  });
  const response = await askSupabaseAuth(`/authorize?${params}`);
  const url = response.headers.get("location");
  if (!url) throw new Error(`Supabase Auth can't start a ${provider} sign-in: ${response.status}`);
  return { url, attempt };
}

/** Swaps the code for the user it belongs to, and ends that sign-in at once: all it was for is knowing who this is. */
export async function finishOldSignIn(code: string, attempt: OldSignInAttempt): Promise<string> {
  const response = await askSupabaseAuth("/token?grant_type=pkce", {
    method: "POST",
    body: JSON.stringify({ auth_code: code, code_verifier: attempt.verifier }),
  });
  if (!response.ok) throw new Error(`Supabase Auth refused the code: ${response.status}`);
  const { access_token: token, user } = (await response.json()) as { access_token: string; user: { id: string } };
  const ended = await askSupabaseAuth("/logout?scope=local", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  if (!ended.ok) throw new Error(`Supabase Auth didn't end the sign-in: ${ended.status}`);
  return user.id;
}

/** Remembers for a few minutes that this browser just signed in to an old account. Returns what the browser must show for it. */
export async function rememberOldSignIn(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const { error } = await oldSignIns().insert({ token_hash: hash(token), user_id: userId });
  if (error) throw error;
  return token;
}

/** Moves the old account's saved items and trades to the player's user, all or nothing. */
export async function connectOldAccount(token: string, playerUuid: string): Promise<OldAccountOutcome> {
  const { data, error } = await createSupabaseAdminClient().rpc("connect_old_user", { sign_in_hash: hash(token), player: playerUuid });
  if (error) throw error;
  return data;
}
