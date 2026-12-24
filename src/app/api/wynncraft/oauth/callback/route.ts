import { NextRequest, NextResponse } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { getSiteUrl } from "@/lib/site-url";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { fetchWynncraftProfileSnapshot } from "@/lib/wynncraft-profile";
import {
  exchangeWynncraftCode,
  fetchWynncraftIdentity,
  getPrimaryWynncraftProfile,
  parseOAuthStateCookieValue,
  WYNNCRAFT_OAUTH_STATE_COOKIE,
} from "@/lib/wynncraft-oauth";

function redirectWithStatus(
  request: NextRequest,
  returnTo: string | null | undefined,
  params: Record<string, string>
) {
  const url = new URL(returnTo || "/", getSiteUrl(request));
  url.searchParams.set("profile", "1");

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  return NextResponse.redirect(url);
}

function normalizeMinecraftUuid(uuid: string) {
  if (/^[0-9a-f]{32}$/i.test(uuid)) {
    return uuid.replace(
      /^(.{8})(.{4})(.{4})(.{4})(.{12})$/,
      "$1-$2-$3-$4-$5"
    );
  }

  return uuid;
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- OAuth callbacks must be GET redirects; the signed state cookie protects the account-link side effect.
export async function GET(request: NextRequest) {
  // Someone who was partway through when platform sign-in was turned on would get a second player.
  if (platformSignInEnabled) return new NextResponse(null, { status: 404 });

  const error = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookieState = parseOAuthStateCookieValue(
    request.cookies.get(WYNNCRAFT_OAUTH_STATE_COOKIE)?.value
  );

  if (error) {
    const response = redirectWithStatus(request, cookieState?.returnTo, {
      wynncraft: "error",
      reason: error,
    });
    response.cookies.delete(WYNNCRAFT_OAUTH_STATE_COOKIE);
    return response;
  }

  if (
    !code ||
    !state ||
    !cookieState ||
    cookieState.state !== state ||
    Date.now() - cookieState.createdAt > 10 * 60 * 1000
  ) {
    const response = redirectWithStatus(
      request,
      cookieState?.returnTo,
      {
        wynncraft: "error",
        reason: "invalid_state",
      }
    );
    response.cookies.delete(WYNNCRAFT_OAUTH_STATE_COOKIE);
    return response;
  }

  try {
    const token = await exchangeWynncraftCode({
      code,
      redirectUri: cookieState.redirectUri,
      codeVerifier: cookieState.verifier,
    });
    const identity = await fetchWynncraftIdentity(token.accessToken);
    const primaryProfile = getPrimaryWynncraftProfile(identity.profiles);

    if (!primaryProfile) {
      throw new Error("No Wynncraft profile returned.");
    }

    const { username, profile } = primaryProfile;
    const uuid = normalizeMinecraftUuid(primaryProfile.uuid);
    const profileSnapshot = await fetchWynncraftProfileSnapshot(uuid).catch((error) => {
      console.warn("Could not enrich Wynncraft OAuth profile from public player API:", error);
      return null;
    });
    const supabase = createSupabaseAdminClient();
    const { error: upsertError } = await supabase.from("wynncraft_connections").upsert(
      {
        user_id: cookieState.userId,
        ...(profileSnapshot ?? {}),
        wynncraft_uuid: profileSnapshot?.wynncraft_uuid ?? uuid,
        username: profileSnapshot?.username ?? username,
        rank: typeof profile.rank === "string" ? profile.rank : profileSnapshot?.rank ?? null,
        support_rank:
          typeof profile.supportRank === "string"
            ? profile.supportRank
            : profileSnapshot?.support_rank ?? null,
        shortened_rank:
          typeof profile.shortenedRank === "string"
            ? profile.shortenedRank
            : profileSnapshot?.shortened_rank ?? null,
        rank_badge:
          typeof profile.rankBadge === "string" ? profile.rankBadge : profileSnapshot?.rank_badge ?? null,
        scopes: token.scopes.length > 0 ? token.scopes : ["identify"],
        updated_at: new Date().toISOString(),
        raw_identity: identity,
      },
      { onConflict: "user_id" }
    );

    if (upsertError) {
      throw upsertError;
    }

    const response = redirectWithStatus(request, cookieState.returnTo, {
      wynncraft: "connected",
    });
    response.cookies.delete(WYNNCRAFT_OAUTH_STATE_COOKIE);
    return response;
  } catch (caughtError) {
    console.error("Failed to link Wynncraft account:", caughtError);
    const response = redirectWithStatus(
      request,
      cookieState.returnTo,
      {
        wynncraft: "error",
        reason: "link_failed",
      }
    );
    response.cookies.delete(WYNNCRAFT_OAUTH_STATE_COOKIE);
    return response;
  }
}
