import { supabase } from "@/lib/supabase";
export {
  FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  FALLBACK_USD_PER_EMERALD,
  usdPerEmeraldFromSharePrice,
} from "@/lib/silverbull-rates";

export interface SilverbullSharePrice {
  id: number;
  emeralds_per_share: number;
  logged_at: string;
  source: string | null;
  notes: string | null;
  created_at: string;
}

export async function getLatestSilverbullSharePrice(): Promise<SilverbullSharePrice | null> {
  const { data, error } = await supabase
    .from("silverbull_share_prices")
    .select("id, emeralds_per_share, logged_at, source, notes, created_at")
    .order("logged_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("Failed to fetch Silverbull share price", error);
    return null;
  }

  return data;
}
