import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-url";

export function getSupabaseAdminKey() {
  return process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export function createSupabaseAdminClient() {
  const supabaseUrl = getSupabaseUrl();
  const secretKey = getSupabaseAdminKey();

  if (!supabaseUrl || !secretKey) {
    throw new Error("Supabase admin client is not configured.");
  }

  return createClient(supabaseUrl, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
