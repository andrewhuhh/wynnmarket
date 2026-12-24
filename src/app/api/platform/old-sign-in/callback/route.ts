import { NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { addOldAccountOutcome } from "@/lib/old-account-outcome";
import { finishOldSignIn, rememberOldSignIn, type OldSignInAttempt } from "@/lib/old-sign-in";
import { startSignIn } from "@/lib/platform";
import {
  attemptCookie,
  getReturnUrl,
  notFound,
  oldAttemptCookie,
  PLATFORM_CALLBACK_PATH,
  readAttempt,
} from "@/lib/platform-http";
import { getSiteUrl } from "@/lib/site-url";

/** Supabase Auth sends the browser here after the old sign-in. The platform's sign-in comes next. */
// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- Supabase Auth sends the browser back with GET; the verifier in the cookie protects it.
export async function GET(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const { searchParams } = request.nextUrl;
  const oldCookie = oldAttemptCookie(request);
  const oldAttempt = readAttempt<OldSignInAttempt>(oldCookie.value);
  const returnUrl = getReturnUrl(request, oldAttempt?.returnTo);
  let response: NextResponse;
  try {
    if (!oldAttempt) throw new Error("This browser has no old sign-in in progress.");
    const code = searchParams.get("code");
    if (code) {
      const oldSignIn = await rememberOldSignIn(await finishOldSignIn(code, oldAttempt));
      const { url, attempt } = await startSignIn({
        redirectUri: `${getSiteUrl(request).origin}${PLATFORM_CALLBACK_PATH}`,
        returnTo: oldAttempt.returnTo,
        // Always, so nobody's things go to the player they happened to use last.
        choosePlayer: true,
      });
      response = NextResponse.redirect(url);
      attemptCookie(request).set(response, JSON.stringify({ ...attempt, oldSignIn }));
    } else if (searchParams.get("error_code") === "signup_disabled") {
      response = NextResponse.redirect(addOldAccountOutcome(returnUrl, { outcome: "not_found" }));
    } else if (searchParams.get("error") === "access_denied") {
      response = NextResponse.redirect(returnUrl);
    } else {
      throw new Error(`Supabase Auth sent no code: ${searchParams.get("error_code")}`);
    }
  } catch (error) {
    console.error("Old sign-in failed:", (error as Error).message);
    response = NextResponse.redirect(addOldAccountOutcome(returnUrl, { outcome: "failed" }));
  }
  oldCookie.clear(response);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
