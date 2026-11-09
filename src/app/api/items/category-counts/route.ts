import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getTradeMarketCategories, type ItemCategory } from "@/lib/item-categories";

export async function GET() {
  try {
    const categories = getTradeMarketCategories();
    const counts: Record<ItemCategory, number> = {} as Record<ItemCategory, number>;
    categories.forEach((cat) => {
      counts[cat] = 0;
    });

    const { data, error } = await supabase
      .from("items")
      .select("category")
      .limit(10000);

    if (error) {
      throw error;
    }

    (data || []).forEach((row) => {
      const category = row.category as ItemCategory | null;
      if (category && category in counts) {
        counts[category] += 1;
        return;
      }
      counts.other += 1;
    });

    return NextResponse.json(
      counts,
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Error fetching category counts:", error);
    return NextResponse.json(
      { error: "Failed to fetch category counts" },
      { status: 500 }
    );
  }
}
