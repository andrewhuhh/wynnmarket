import { NextRequest, NextResponse } from "next/server";
import { resolveTradeItem } from "@/lib/trade-board";
import { hydrateOfficialItemData } from "@/lib/official-item-data";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) {
    return NextResponse.json({ error: "Query param `name` is required." }, { status: 400 });
  }

  try {
    const resolved = await resolveTradeItem(name);
    if (!resolved.item) {
      return NextResponse.json(
        { error: "Item not found.", suggestions: resolved.suggestions },
        { status: 404 }
      );
    }

    const { displayName, iconUrl } = resolved.item;
    const row = await hydrateOfficialItemData(resolved.item.row);
    const { data: modelRow, error: modelError } = await supabase
      .from("item_price_models")
      .select("*")
      .eq("name", row.name)
      .eq("tier_key", row.tier ?? -1)
      .maybeSingle();
    if (modelError) {
      console.error("Failed to load trade item price model:", modelError);
    }
    return NextResponse.json(
      {
        item: {
          id: row.id,
          name: row.name,
          tier: row.tier,
          rarity: row.rarity,
          type: row.type,
          avg_30d: row.avg_30d,
          official_data: row.official_data,
          price_model: modelRow ?? null,
          display_name: displayName,
          icon_url: iconUrl,
        },
      },
      { headers: { "Cache-Control": "private, max-age=300" } }
    );
  } catch (error) {
    console.error("Failed to resolve trade item:", error);
    return NextResponse.json({ error: "Failed to resolve item." }, { status: 500 });
  }
}
