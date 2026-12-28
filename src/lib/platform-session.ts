import { createHash, randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { renewSignIn, requireSetting, type PlatformSignIn } from "@/lib/platform";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

/**
 * How long a token for the data API works after the platform last confirmed the sign-in.
 * PostgREST accepts it for 30 seconds more, so access ends within 5 minutes of being removed.
 */
const TOKEN_LASTS_MS = 4 * 60_000;
const RENEW_WHEN_LEFT_MS = 60_000;
/** Longer than a renewal can take, so nobody else starts one with the same refresh token. */
const RENEWAL_TAKES_AT_MOST_MS = 20_000;
/** The platform ends a sign-in that hasn't been renewed for this long. */
export const SESSION_LASTS_SECONDS = 30 * 24 * 60 * 60;

const TOKEN_ISSUER = "wynnmarket";
const TOKEN_AUDIENCE = "authenticated";
const TOKEN_ROLE = "authenticated";

interface SessionRow {
  id: string;
  player_uuid: string;
  player_name: string;
  refresh_token: string;
  checked_at: string;
  platform_users: { user_id: string; has_old_account: boolean };
}

export interface PlatformSession {
  access_token: string;
  /** Seconds left, so a computer with the wrong time still knows when to ask again. */
  expires_in: number;
  /** An old account is one from before the platform, whose saved items and trades are with this player now. */
  user: { id: string; name: string; has_old_account: boolean };
}

const SESSION_COLUMNS = "id,player_uuid,player_name,refresh_token,checked_at,platform_users(user_id,has_old_account)";

/** How the database keeps a random value that only the browser may have. */
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const signingKey = () => new TextEncoder().encode(requireSetting("SUPABASE_JWT_SECRET"));
const sessions = () => createSupabaseAdminClient().from("platform_sessions");

/** Starts a session for a player the platform has just proven, and returns the cookie for it. */
export async function startSession({ player, refreshToken, checkedAt }: PlatformSignIn) {
  signingKey();
  const { data: userId, error } = await createSupabaseAdminClient().rpc("sign_in_platform_player", {
    player: player.uuid,
    player_name: player.name,
  });
  if (error) throw error;

  const cookie = randomBytes(32).toString("base64url");
  const { error: insertError } = await sessions().insert({
    cookie_hash: hash(cookie),
    player_uuid: player.uuid,
    player_name: player.name,
    refresh_token: refreshToken,
    checked_at: checkedAt.toISOString(),
  });
  if (insertError) throw insertError;

  await sessions().delete().lt("checked_at", new Date(Date.now() - SESSION_LASTS_SECONDS * 1000).toISOString());
  return { cookie, userId: userId as string };
}

/** The session for this cookie, renewed with the platform if it is due. Null once it has ended. Throws if the platform can't be asked. */
export async function readSession(cookie: string): Promise<PlatformSession | null> {
  const giveUpAt = Date.now() + RENEWAL_TAKES_AT_MOST_MS;

  while (Date.now() < giveUpAt) {
    const { data: row, error } = await sessions()
      .select(SESSION_COLUMNS)
      .eq("cookie_hash", hash(cookie))
      .maybeSingle<SessionRow>();
    if (error) throw error;
    if (!row) return null;
    if (Date.now() < Date.parse(row.checked_at) + TOKEN_LASTS_MS - RENEW_WHEN_LEFT_MS) return toSession(row);

    const renewingUntil = await claimRenewal(row);
    if (renewingUntil) {
      const renewed = await renew(row, renewingUntil);
      return renewed && toSession(renewed);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Another request is taking too long to renew this session.");
}

/** Only one request can win this, because a refresh token works once. It fails if the row was renewed since it was read. */
async function claimRenewal(row: SessionRow) {
  const now = Date.now();
  const renewingUntil = new Date(now + RENEWAL_TAKES_AT_MOST_MS).toISOString();
  const { data, error } = await sessions()
    .update({ renewing_until: renewingUntil })
    .eq("id", row.id)
    .eq("checked_at", row.checked_at)
    .or(`renewing_until.is.null,renewing_until.lt."${new Date(now).toISOString()}"`)
    .select("id");
  if (error) throw error;
  return data.length === 1 ? renewingUntil : null;
}

async function renew(row: SessionRow, renewingUntil: string) {
  let renewed: Awaited<ReturnType<typeof renewSignIn>>;
  try {
    renewed = await renewSignIn(row.refresh_token, row.player_uuid);
  } catch (error) {
    await sessions().update({ renewing_until: null }).eq("id", row.id).eq("renewing_until", renewingUntil);
    throw error;
  }
  if (!renewed) {
    const { error } = await sessions().delete().eq("id", row.id);
    if (error) throw error;
    return null;
  }

  // Finds nothing if the session was ended while the platform was answering.
  const { data, error } = await sessions()
    .update({ refresh_token: renewed.refreshToken, checked_at: renewed.checkedAt.toISOString(), renewing_until: null })
    .eq("id", row.id)
    .eq("renewing_until", renewingUntil)
    .select(SESSION_COLUMNS)
    .maybeSingle<SessionRow>();
  if (error) throw error;
  return data;
}

async function toSession(row: SessionRow): Promise<PlatformSession> {
  const expiresAt = Math.floor((Date.parse(row.checked_at) + TOKEN_LASTS_MS) / 1000);
  const { user_id: userId, has_old_account } = row.platform_users;
  return {
    access_token: await signSessionToken({ userId, sessionId: row.id, expiresAt }),
    expires_in: expiresAt - Math.floor(Date.now() / 1000),
    user: { id: userId, name: row.player_name, has_old_account },
  };
}

/** The data API's own kind of token. Supabase Auth refuses it, because it has no session with this ID. */
export function signSessionToken({ userId, sessionId, expiresAt }: { userId: string; sessionId: string; expiresAt: number }) {
  return new SignJWT({ role: TOKEN_ROLE, session_id: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_AUDIENCE)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(signingKey());
}

/** The user a session token belongs to, or null. A Supabase Auth token doesn't pass, though the same secret signs both. */
export async function readSessionToken(token: string): Promise<{ id: string } | null> {
  const verified = await jwtVerify(token, signingKey(), {
    algorithms: ["HS256"],
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE,
    requiredClaims: ["sub", "exp"],
  }).catch(() => null);
  return verified?.payload.role === TOKEN_ROLE ? { id: verified.payload.sub! } : null;
}

export async function endSession(cookie: string) {
  const { error } = await sessions().delete().eq("cookie_hash", hash(cookie));
  if (error) throw error;
}

/** Ends what the platform's logout notice is about. A repeat finds nothing, and leaves a sign-in made after the notice alone. */
export async function endSessionsOf({ playerUuid, issuedAt }: { playerUuid: string; issuedAt: Date }) {
  const { error } = await sessions()
    .delete()
    .eq("player_uuid", playerUuid)
    // The notice's time is in whole seconds.
    .lt("created_at", new Date(issuedAt.getTime() + 1000).toISOString());
  if (error) throw error;
}
