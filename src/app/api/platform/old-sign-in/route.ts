import { NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { isOldSignInProvider, startOldSignIn } from "@/lib/old-sign-in";
import { getReturnUrl, NO_STORE, notFound, OLD_SIGN_IN_CALLBACK_PATH, oldAttemptCookie } from "@/lib/platform-http";
import { getSiteUrl } from "@/lib/site-url";

/** Starts connecting an account from before the platform: first the old sign-in, then the platform's. */
export async function POST(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const { origin } = getSiteUrl(request);
  // Another site could otherwise start this in someone's browser, and hope they click through the rest.
  if (request.headers.get("origin") !== origin) {
    return NextResponse.json({ error: "Start this from WynnMarket." }, { status: 403, headers: NO_STORE });
  }
  const body = (await request.json().catch(() => null)) as { provider?: unknown; returnTo?: unknown } | null;
  if (!isOldSignInProvider(body?.provider)) {
    return NextResponse.json({ error: "Choose Google or Discord." }, { status: 400, headers: NO_STORE });
  }

  const returnUrl = getReturnUrl(request, typeof body.returnTo === "string" ? body.returnTo : null);
  try {
    const { url, attempt } = await startOldSignIn({
      provider: body.provider,
      redirectUri: `${origin}${OLD_SIGN_IN_CALLBACK_PATH}`,
      returnTo: `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`,
    });
    const response = NextResponse.json({ url }, { headers: NO_STORE });
    oldAttemptCookie(request).set(response, JSON.stringify(attempt));
    return response;
  } catch (error) {
    console.error("Could not start an old sign-in:", (error as Error).message);
    return NextResponse.json({ error: "You can't connect an old account right now. Continue with Minecraft for now. Your old saved items and trades are kept." }, { status: 503, headers: NO_STORE });
  }
}
