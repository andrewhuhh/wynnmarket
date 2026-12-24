import { NextResponse, type NextRequest } from "next/server";
import { getSiteUrl } from "@/lib/site-url";

const MAX_RETURN_TO_LENGTH = 1000;

export const PLATFORM_CALLBACK_PATH = "/api/platform/callback";

export const notFound = () => new NextResponse(null, { status: 404 });

/** Browsers accept a __Host- cookie only from this exact site over https, so no subdomain can set one for us. */
function cookieFor(request: NextRequest, name: string) {
  const secure = getSiteUrl(request).protocol === "https:";
  return { name: secure ? `__Host-${name}` : name, options: { httpOnly: true, secure, path: "/" } as const };
}

export function sessionCookie(request: NextRequest) {
  const { name, options } = cookieFor(request, "wm_session");
  return {
    value: request.cookies.get(name)?.value,
    set: (response: NextResponse, value: string, maxAge: number) =>
      response.cookies.set(name, value, { ...options, sameSite: "strict", maxAge }),
    clear: (response: NextResponse) => response.cookies.set(name, "", { ...options, sameSite: "strict", maxAge: 0 }),
  };
}

/** Remembers a sign-in while the browser is at the platform. Lax, because the platform sends the browser back. */
export function attemptCookie(request: NextRequest) {
  const { name, options } = cookieFor(request, "wm_sign_in");
  return {
    value: request.cookies.get(name)?.value,
    set: (response: NextResponse, value: string) =>
      response.cookies.set(name, value, { ...options, sameSite: "lax", maxAge: 60 * 60 }),
    clear: (response: NextResponse) => response.cookies.set(name, "", { ...options, sameSite: "lax", maxAge: 0 }),
  };
}

/** A page on this site, or the home page if the address leads anywhere else. */
export function getReturnUrl(request: NextRequest, returnTo: string | null | undefined) {
  const siteUrl = getSiteUrl(request);
  if (!returnTo?.startsWith("/") || returnTo.length > MAX_RETURN_TO_LENGTH) return siteUrl;
  const url = URL.canParse(returnTo, siteUrl) ? new URL(returnTo, siteUrl) : siteUrl;
  return url.origin === siteUrl.origin ? url : siteUrl;
}

export function redirectAfterFailure(returnUrl: URL) {
  const url = new URL(returnUrl);
  url.searchParams.set("sign_in", "failed");
  return NextResponse.redirect(url);
}
