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
import { getSiteUrl } from "@/lib/site-url";
import { getSupabaseUrl } from "@/lib/supabase-url";

function getBearerToken(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function createSupabaseAuthClient() {
  const supabaseUrl = getSupabaseUrl();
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
  const siteUrl = getSiteUrl(request);
  const redirectUri = `${siteUrl.origin}/api/wynncraft/oauth/callback`;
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
      secure: siteUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      domain: siteUrl.protocol === "https:" ? `.${siteUrl.hostname}` : undefined,
      maxAge: 10 * 60,
    }
  );

  return response;
}
