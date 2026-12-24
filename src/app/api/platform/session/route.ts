import { NextResponse, type NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { notFound, sessionCookie } from "@/lib/platform-http";
import { endSession, readSession, SESSION_LASTS_SECONDS } from "@/lib/platform-session";

const NO_STORE = { "Cache-Control": "no-store" };

/** Who is signed in, with a token for the data API that lasts a few minutes. The platform's own tokens stay on the server. */
export async function GET(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const cookie = sessionCookie(request);
  if (!cookie.value) return NextResponse.json({ session: null }, { headers: NO_STORE });
  try {
    const session = await readSession(cookie.value);
    const response = NextResponse.json({ session }, { headers: NO_STORE });
    if (session) cookie.set(response, cookie.value, SESSION_LASTS_SECONDS);
    else cookie.clear(response);
    return response;
  } catch (error) {
    console.error("Could not check a session:", (error as Error).message);
    return NextResponse.json({ error: "Could not check your sign-in." }, { status: 503, headers: NO_STORE });
  }
}

export async function DELETE(request: NextRequest) {
  if (!platformSignInEnabled) return notFound();

  const cookie = sessionCookie(request);
  try {
    if (cookie.value) await endSession(cookie.value);
  } catch (error) {
    console.error("Could not end a session:", (error as Error).message);
    return NextResponse.json({ error: "Could not sign you out. Try again." }, { status: 503, headers: NO_STORE });
  }
  const response = new NextResponse(null, { status: 204, headers: NO_STORE });
  cookie.clear(response);
  return response;
}
