import { NextResponse, type NextRequest } from "next/server";
import { addOldAccountOutcome, type OldAccountOutcome } from "@/lib/old-account-outcome";
import type { SignInAttempt } from "@/lib/platform";
import { SESSION_LASTS_SECONDS } from "@/lib/platform-session";
import { getSiteUrl } from "@/lib/site-url";

const MAX_RETURN_TO_LENGTH = 1000;

export const PLATFORM_CALLBACK_PATH = "/api/platform/callback";

export const NO_STORE = { "Cache-Control": "no-store" };

export const notFound = () => new NextResponse(null, { status: 404 });

/**
 * Browsers accept a __Host- cookie only from this exact site over https, so no subdomain can set one for us.
 * Lax, because the browser needs both cookies when the platform sends it back.
 */
function cookieFor(request: NextRequest, name: string, maxAge: number) {
  const secure = getSiteUrl(request).protocol === "https:";
  const fullName = secure ? `__Host-${name}` : name;
  const options = { httpOnly: true, secure, sameSite: "lax", path: "/" } as const;
  return {
    value: request.cookies.get(fullName)?.value,
    set: (response: NextResponse, value: string) => response.cookies.set(fullName, value, { ...options, maxAge }),
    clear: (response: NextResponse) => response.cookies.set(fullName, "", { ...options, maxAge: 0 }),
  };
}

export const sessionCookie = (request: NextRequest) => cookieFor(request, "wm_session", SESSION_LASTS_SECONDS);

/** Remembers a sign-in while the browser is at the platform. */
export const attemptCookie = (request: NextRequest) => cookieFor(request, "wm_sign_in", 60 * 60);

/** What the cookie above remembers. Only this browser could have changed it. */
export function readAttempt(value: string | undefined): SignInAttempt | null {
  try {
    return value ? (JSON.parse(value) as SignInAttempt) : null;
  } catch {
    return null;
  }
}

/** A page on this site, or the home page if the address leads anywhere else. */
export function getReturnUrl(request: NextRequest, returnTo: string | null | undefined) {
  const siteUrl = getSiteUrl(request);
  if (!returnTo?.startsWith("/") || returnTo.length > MAX_RETURN_TO_LENGTH) return siteUrl;
  const url = URL.canParse(returnTo, siteUrl) ? new URL(returnTo, siteUrl) : siteUrl;
  return url.origin === siteUrl.origin ? url : siteUrl;
}

export const redirectWithOutcome = (returnUrl: URL, outcome: OldAccountOutcome) =>
  NextResponse.redirect(addOldAccountOutcome(returnUrl, outcome));

export function redirectAfterFailure(returnUrl: URL) {
  const url = new URL(returnUrl);
  url.searchParams.set("sign_in", "failed");
  return NextResponse.redirect(url);
}
