import { after, NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import type { OldAccountOutcome } from "@/lib/old-account-outcome";
import { connectOldAccount } from "@/lib/old-sign-in";
import { finishSignIn, wasCancelled, type SignInAttempt } from "@/lib/platform";
import {
  addOldAccountOutcome,
  attemptCookie,
  getReturnUrl,
  notFound,
  PLATFORM_CALLBACK_PATH,
  readAttempt,
  redirectAfterFailure,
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

/** The person is signed in either way. If this fails, both accounts are as they were. */
async function connect(oldSignIn: string, playerUuid: string): Promise<OldAccountOutcome> {
  try {
    return await connectOldAccount(oldSignIn, playerUuid);
  } catch (error) {
    console.error("Could not connect an old account:", (error as Error).message);
    return { outcome: "failed" };
  }
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- OpenID Connect sends the browser back with GET; the state in the cookie protects it.
export async function GET(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const cookie = attemptCookie(request);
  const session = sessionCookie(request);
  const attempt = readAttempt<SignInAttempt>(cookie.value);
  const returnUrl = getReturnUrl(request, attempt?.returnTo);
  let response: NextResponse;
  try {
    if (!attempt) throw new Error("This browser has no sign-in in progress.");
    const callbackUrl = new URL(`${PLATFORM_CALLBACK_PATH}${request.nextUrl.search}`, getSiteUrl(request));
    const signIn = await finishSignIn(callbackUrl, attempt);
    const started = await startSession(signIn);
    if (session.value) await endSession(session.value);

    after(() => addWynncraftProfile(started.userId, signIn.player.uuid));
    response = NextResponse.redirect(
      attempt.oldSignIn ? addOldAccountOutcome(returnUrl, await connect(attempt.oldSignIn, signIn.player.uuid)) : returnUrl
    );
    session.set(response, started.cookie);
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
