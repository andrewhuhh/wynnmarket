import { errors } from "jose";
import { NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { InvalidLogoutNotice, readLogoutNotice } from "@/lib/platform";
import { notFound } from "@/lib/platform-http";
import { endSessionsOf } from "@/lib/platform-session";

const NO_STORE = { "Cache-Control": "no-store" };

const isInvalid = (error: unknown) =>
  error instanceof InvalidLogoutNotice || (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout));

/** Where the platform says that a player's sign-in to this site has ended. */
export async function POST(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const token = new URLSearchParams(await request.text()).get("logout_token");
  if (!token) return NextResponse.json({ error: "invalid_request" }, { status: 400, headers: NO_STORE });
  try {
    await endSessionsOf(await readLogoutNotice(token));
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error("Logout notice not handled:", (error as Error).message);
    // Anything but a bad notice is our problem, and the platform tries again after a 503.
    return isInvalid(error)
      ? NextResponse.json({ error: "invalid_request" }, { status: 400, headers: NO_STORE })
      : new NextResponse(null, { status: 503, headers: NO_STORE });
  }
}
