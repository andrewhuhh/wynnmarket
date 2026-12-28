import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-url";

const supabaseUrl = getSupabaseUrl()!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Database types
export interface Item {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  item_type: string | null;
  category: string | null;
  icon_format: string | null;
  icon_value: string | null;
  first_seen: string;
  listing_count?: number | null;
  last_listed_at?: string | null;
  avg_30d?: number | null;
  unid_min_price?: number | null;
  unid_listing_count?: number | null;
  official_data?: unknown | null;
  official_data_updated_at?: string | null;
  level_min?: number | null;
  level_max?: number | null;
}

export interface PriceSnapshot {
  id: number;
  item_id: number;
  timestamp: string;
  avg_price: number;
  min_price: number;
  max_price: number;
  listing_count: number;
}

export interface ItemStats {
  item_id?: number;
  name: string;
  rarity: string | null;
  type: string | null;
  avg_30d?: number | null;
  avg_price: number;
  average_mid_80_percent_price?: number | null;
  p50_price?: number | null;
  average_p50_ema_price?: number | null;
  unidentified_average_mid_80_percent_price?: number | null;
  unidentified_average_price?: number | null;
  unidentified_p50_price?: number | null;
  unidentified_average_p50_ema_price?: number | null;
  unidentified_count?: number | null;
  volatility: number;
  volatility_percent: number;
  trend: "rising" | "falling" | "stable" | "insufficient_data";
  min_ever: number;
  max_ever: number;
  first_seen: string;
}

/**
 * Database listing record - stores individual listings.
 * This is the database representation, different from the API Listing type.
 */
export interface DbListing {
  id: number;
  item_id: number | null;
  name: string;
  hash_code: number | null;
  amount: number;
  listing_price: number;
  timestamp: string; // Original API timestamp
  tier: number | null;
  mod_version: string | null;
  overall_roll: number | null; // REAL in DB (can be decimal)
  reroll_count: number | null;
  shiny_stat: string | null;
  unidentified: boolean | null;
  stat_rolls: unknown | null; // JSONB - StatRoll[] when parsed
}
