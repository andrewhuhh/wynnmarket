import { NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { startSignIn } from "@/lib/platform";
import {
  attemptCookie,
  getReturnUrl,
  notFound,
  PLATFORM_CALLBACK_PATH,
  redirectAfterFailure,
} from "@/lib/platform-http";
import { getSiteUrl } from "@/lib/site-url";

export async function GET(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const { searchParams } = request.nextUrl;
  const returnUrl = getReturnUrl(request, searchParams.get("return_to"));
  try {
    const { url, attempt } = await startSignIn({
      redirectUri: `${getSiteUrl(request).origin}${PLATFORM_CALLBACK_PATH}`,
      returnTo: `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`,
      choosePlayer: searchParams.has("choose_player"),
    });
    const response = NextResponse.redirect(url);
    attemptCookie(request).set(response, JSON.stringify(attempt));
    return response;
  } catch (error) {
    console.error("Could not start platform sign-in:", (error as Error).message);
    return redirectAfterFailure(returnUrl);
  }
}
