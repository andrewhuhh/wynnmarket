import { after, NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { findOldAccounts } from "@/lib/old-accounts";
import { finishSignIn, mayNotAsk, wasCancelled } from "@/lib/platform";
import {
  attemptCookie,
  getReturnUrl,
  notFound,
  PLATFORM_CALLBACK_PATH,
  readAttempt,
  redirectAfterFailure,
  redirectWithOutcome,
  sessionCookie,
} from "@/lib/platform-http";
import { endSession, startSession } from "@/lib/platform-session";
import { getSiteUrl } from "@/lib/site-url";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { fetchWynncraftProfileDetails } from "@/lib/wynncraft-profile";

async function addWynncraftProfile(userId: string, playerUuid: string) {
  try {
    const { error } = await createSupabaseAdminClient()
      .from("wynncraft_connections")
      .update(await fetchWynncraftProfileDetails(playerUuid))
      .eq("user_id", userId);
    if (error) throw error;
  } catch (error) {
    console.warn("Could not add the Wynncraft profile after sign-in:", (error as Error).message);
  }
}

/** Starts again with only what the platform always allows, so nobody is kept out. It asks for the player, in case the person was switching. */
function getSignInWithoutOldLoginsUrl(request: NextRequest, returnTo: string) {
  const params = new URLSearchParams({ return_to: returnTo, choose_player: "1", without_old_logins: "1" });
  return new URL(`/api/platform/sign-in?${params}`, getSiteUrl(request));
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

    after(() => addWynncraftProfile(started.userId, signIn.player.uuid));
    const outcome = attempt.asksForOldLogins ? await findOldAccounts(signIn, attempt.findOldAccount) : null;
    response = outcome ? redirectWithOutcome(returnUrl, outcome) : NextResponse.redirect(returnUrl);
    session.set(response, started.cookie);
  } catch (error) {
    if (wasCancelled(error)) {
      response = attempt?.findOldAccount ? redirectWithOutcome(returnUrl, { outcome: "refused" }) : NextResponse.redirect(returnUrl);
    } else {
      console.error("Platform sign-in failed:", (error as Error).message);
      if (attempt?.findOldAccount) {
        response = redirectWithOutcome(returnUrl, { outcome: "failed" });
      } else if (attempt?.asksForOldLogins && mayNotAsk(error)) {
        response = NextResponse.redirect(getSignInWithoutOldLoginsUrl(request, attempt.returnTo));
      } else {
        response = redirectAfterFailure(returnUrl);
      }
    }
  }
  cookie.clear(response);
  return response;
}
