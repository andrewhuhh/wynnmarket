import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminKey } from "@/lib/supabase-admin";
import {
  buildWynncraftAuthorizeUrl,
  createCodeChallenge,
  createCodeVerifier,
  createOAuthStateCookieValue,
  WYNNCRAFT_OAUTH_STATE_COOKIE,
} from "@/lib/wynncraft-oauth";

function getBearerToken(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function createSupabaseAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Supabase auth client is not configured.");
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getSafeReturnTo(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }

  return value;
}

function getProductionSiteUrl() {
  if (process.env.VERCEL_ENV !== "production" || !process.env.NEXT_PUBLIC_SITE_URL) {
    return null;
  }

  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL);
  } catch {
    return null;
  }
}

function isSameSiteHost(requestHost: string, siteHost: string) {
  return requestHost === siteHost || requestHost.endsWith(`.${siteHost}`);
}

function getRedirectOrigin(request: NextRequest) {
  const siteUrl = getProductionSiteUrl();
  const requestHost = request.nextUrl.hostname;

  if (siteUrl && isSameSiteHost(requestHost, siteUrl.hostname)) {
    return siteUrl.origin;
  }

  return request.nextUrl.origin;
}

function getOAuthCookieDomain(request: NextRequest) {
  const siteUrl = getProductionSiteUrl();
  const requestHost = request.nextUrl.hostname;

  if (!siteUrl || !isSameSiteHost(requestHost, siteUrl.hostname)) {
    return undefined;
  }

  return `.${siteUrl.hostname}`;
}

export async function POST(request: NextRequest) {
  const clientId = process.env.WYNNCRAFT_CLIENT_ID;
  const bearerToken = getBearerToken(request);

  if (!bearerToken) {
    return NextResponse.json({ error: "Sign in before linking Wynncraft." }, { status: 401 });
  }

  if (!clientId || !getSupabaseAdminKey()) {
    console.error("Wynncraft linking is missing required server configuration.");
    return NextResponse.json(
      {
        error: "Wynncraft linking is temporarily unavailable.",
        code: "server_configuration",
      },
      { status: 503 }
    );
  }

  if (
    process.env.WYNNCRAFT_OAUTH_APPLICATION_TYPE === "private" &&
    !process.env.WYNNCRAFT_CLIENT_SECRET
  ) {
    console.error("Private Wynncraft OAuth application is missing its client secret.");
    return NextResponse.json(
      {
        error: "Wynncraft linking is temporarily unavailable.",
        code: "server_configuration",
      },
      { status: 503 }
    );
  }

  const supabase = createSupabaseAuthClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(bearerToken);

  if (error || !user) {
    return NextResponse.json({ error: "Invalid Supabase session." }, { status: 401 });
  }

  const verifier = createCodeVerifier();
  const state = crypto.randomUUID();
  const redirectUri = `${getRedirectOrigin(request)}/api/wynncraft/oauth/callback`;
  const body = (await request.json().catch(() => null)) as { returnTo?: unknown } | null;
  const returnTo = getSafeReturnTo(body?.returnTo);
  const authorizeUrl = buildWynncraftAuthorizeUrl({
    clientId,
    redirectUri,
    state,
    codeChallenge: createCodeChallenge(verifier),
  });

  const response = NextResponse.json({ url: authorizeUrl.toString() });
  response.cookies.set(
    WYNNCRAFT_OAUTH_STATE_COOKIE,
    createOAuthStateCookieValue({
      state,
      verifier,
      userId: user.id,
      redirectUri,
      returnTo,
      createdAt: Date.now(),
    }),
    {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      domain: getOAuthCookieDomain(request),
      maxAge: 10 * 60,
    }
  );

  return response;
}
