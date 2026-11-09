import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  filterShadowTierZeroItems,
  formatItemDisplayName,
  getItemImageUrl,
  parseItemDisplayName,
} from "@/lib/utils";

const SAVED_ITEM_LIMIT = 100;

interface SavedItemsRequest {
  names?: unknown;
}

interface SavedItemRow {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  item_type: string | null;
  category: string | null;
  icon_format: string | null;
  icon_value: string | null;
  first_seen: string | null;
  listing_count: number | null;
  last_listed_at: string | null;
  avg_30d: number | null;
  unid_min_price: number | null;
  level_min: number | null;
  level_max: number | null;
}

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as SavedItemsRequest;
    const names = Array.isArray(body.names)
      ? body.names
          .flatMap((name) => {
            if (typeof name !== "string") return [];
            const trimmed = name.trim();
            return trimmed ? [trimmed] : [];
          })
          .slice(0, SAVED_ITEM_LIMIT)
      : [];

    if (names.length === 0) {
      return NextResponse.json({ items: [], missing: [] });
    }

    const requestedNames = Array.from(new Set(names));
    const requestedKeys = new Set(requestedNames.map(normalizeKey));
    const parsedNames = requestedNames.map(parseItemDisplayName);
    const baseNames = Array.from(new Set(parsedNames.map((item) => item.name)));

    const select =
      "id,name,tier,rarity,type,item_type,category,icon_format,icon_value,first_seen,listing_count,last_listed_at,avg_30d,level_min,level_max";
    let { data, error } = await supabase
      .from("items_with_market_stats")
      .select(`${select},unid_min_price`)
      .in("name", baseNames);

    if (error && ["42P01", "PGRST205"].includes(error.code)) {
      console.warn("items_with_market_stats is unavailable; falling back to items");
      const fallback = await supabase.from("items").select(select).in("name", baseNames);
      data = fallback.data?.map((row) => ({ ...row, unid_min_price: null })) ?? null;
      error = fallback.error;
    }

    if (error) throw error;

    const allRows = filterShadowTierZeroItems((data ?? []) as SavedItemRow[]);
    const rows = allRows.filter((row) => {
      return requestedKeys.has(normalizeKey(formatItemDisplayName(row.name, row.tier ?? null)));
    });

    const rowsByDisplayName = new Map(
      rows.map((row) => [normalizeKey(formatItemDisplayName(row.name, row.tier ?? null)), row])
    );

    const items = requestedNames
      .map((name) => {
        const row = rowsByDisplayName.get(normalizeKey(name));
        if (!row) return null;
        const displayName = formatItemDisplayName(row.name, row.tier ?? null);
        const icon =
          row.icon_format && row.icon_value
            ? { format: row.icon_format, value: row.icon_value }
            : null;

        return {
          id: row.id,
          name: displayName,
          tier: row.tier ?? null,
          rarity: row.rarity ?? null,
          type: row.type ?? null,
          item_type: row.item_type ?? null,
          category: row.category ?? null,
          icon_format: row.icon_format ?? null,
          icon_value: row.icon_value ?? null,
          icon_url: getItemImageUrl(icon, displayName),
          first_seen: row.first_seen ?? null,
          listing_count: row.listing_count ?? 0,
          last_listed_at: row.last_listed_at ?? null,
          avg_30d: row.avg_30d ?? null,
          unid_min_price: row.unid_min_price ?? null,
          avg_price: null,
          trend: "insufficient_data",
          volatility: null,
          volatility_percent: null,
          level_min: row.level_min ?? null,
          level_max: row.level_max ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const foundKeys = new Set(items.map((item) => normalizeKey(item.name)));
    const missing = requestedNames.filter((name) => !foundKeys.has(normalizeKey(name)));

    return NextResponse.json(
      { items, missing },
      {
        headers: {
          "Cache-Control": "private, max-age=60",
        },
      }
    );
  } catch (error) {
    console.error("Error fetching saved items:", error);
    return NextResponse.json({ error: "Failed to fetch saved items" }, { status: 500 });
  }
}
