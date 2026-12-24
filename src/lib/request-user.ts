import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/auth-dialog-events";
import { readSessionToken } from "@/lib/platform-session";
import { getSupabaseUrl } from "@/lib/supabase-url";

export function getBearerToken(request: NextRequest): string | null {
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

export async function getAuthenticatedUser(request: NextRequest): Promise<{ id: string } | null> {
  const bearerToken = getBearerToken(request);
  if (!bearerToken) return null;
  if (platformSignInEnabled) return readSessionToken(bearerToken);

  const {
    data: { user },
    error,
  } = await createSupabaseAuthClient().auth.getUser(bearerToken);

  return error ? null : user;
}
