import { after, NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { finishSignIn, wasCancelled, type ProvenPlayer, type SignInAttempt } from "@/lib/platform";
import {
  attemptCookie,
  getReturnUrl,
  notFound,
  PLATFORM_CALLBACK_PATH,
  redirectAfterFailure,
  sessionCookie,
} from "@/lib/platform-http";
import { endSession, SESSION_LASTS_SECONDS, startSession } from "@/lib/platform-session";
import { getSiteUrl } from "@/lib/site-url";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { fetchWynncraftProfileSnapshot } from "@/lib/wynncraft-profile";

function readAttempt(value: string | undefined): SignInAttempt | null {
  try {
    return value ? (JSON.parse(value) as SignInAttempt) : null;
  } catch {
    return null;
  }
}

/** Adds rank, guild and characters. Who the player is stays as the platform proved it, whatever Wynncraft answers. */
async function addWynncraftProfile(userId: string, player: ProvenPlayer) {
  try {
    const snapshot = await fetchWynncraftProfileSnapshot(player.uuid);
    const { error } = await createSupabaseAdminClient()
      .from("wynncraft_connections")
      .update({ ...snapshot, wynncraft_uuid: player.uuid, username: player.name })
      .eq("user_id", userId);
    if (error) throw error;
  } catch (error) {
    console.warn("Could not add the Wynncraft profile after sign-in:", (error as Error).message);
  }
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- OpenID Connect sends the browser back with GET; the state in the cookie protects it.
export async function GET(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const cookie = attemptCookie(request);
  const session = sessionCookie(request);
  const attempt = readAttempt(cookie.value);
  const returnUrl = getReturnUrl(request, attempt?.returnTo);
  let response: NextResponse;
  try {
    if (!attempt) throw new Error("This browser has no sign-in in progress.");
    const callbackUrl = new URL(`${PLATFORM_CALLBACK_PATH}${request.nextUrl.search}`, getSiteUrl(request));
    const signIn = await finishSignIn(callbackUrl, attempt);
    const started = await startSession(signIn);
    if (session.value) await endSession(session.value);

    after(() => addWynncraftProfile(started.userId, signIn.player));
    response = NextResponse.redirect(returnUrl);
    session.set(response, started.cookie, SESSION_LASTS_SECONDS);
  } catch (error) {
    if (wasCancelled(error)) {
      response = NextResponse.redirect(returnUrl);
    } else {
      console.error("Platform sign-in failed:", (error as Error).message);
      response = redirectAfterFailure(returnUrl);
    }
  }
  cookie.clear(response);
  return response;
}
