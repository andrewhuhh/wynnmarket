import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  filterShadowTierZeroItems,
  formatItemDisplayName,
  normalizeItemNameInput,
  parseItemDisplayName,
} from "@/lib/utils";
import { sanitizePostgrestPattern } from "@/lib/items-page-data";

const SEARCH_LIMIT = 50;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const hasSearch = Boolean(search);
    const parsedSearch = hasSearch ? parseItemDisplayName(search!) : null;
    const searchTerm = parsedSearch?.tier ? parsedSearch.name : search ? normalizeItemNameInput(search) : search;

    let query = supabase
      .from("items")
      .select(`
        id,
        name,
        tier,
        rarity,
        type,
        icon_format,
        icon_value,
        first_seen,
        avg_30d
      `)
      .order("name");

    if (searchTerm) {
      const sanitized = sanitizePostgrestPattern(searchTerm).replace(/[%_]/g, "\\$&");
      if (sanitized) {
        query = query.or(
          `name.ilike.%${sanitized}%,type.ilike.%${sanitized}%,rarity.ilike.%${sanitized}%`
        );
      }
    }

    if (parsedSearch?.tier) {
      query = query.eq("tier", parsedSearch.tier);
    }

    query = query.limit(SEARCH_LIMIT);

    const { data, error } = await query;

    if (error) throw error;

    const normalizedItems = filterShadowTierZeroItems(data || []).map((item) => {
      const displayName = formatItemDisplayName(item.name, item.tier ?? null);
      return {
        ...item,
        tier: item.tier ?? null,
        name: displayName,
        icon_format: item.icon_format ?? null,
        icon_value: item.icon_value ?? null,
      };
    });

    return NextResponse.json(normalizedItems, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("Error fetching items:", error);
    return NextResponse.json(
      { error: "Failed to fetch items" },
      { status: 500 }
    );
  }
}
