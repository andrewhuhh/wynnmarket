import { NextResponse } from "next/server";
import { formatItemDisplayName, parseItemDisplayName } from "@/lib/utils";
import { fetchBatchPriceStats } from "@/lib/batch-price-stats";

export async function POST(request: Request) {
  try {
    const { itemNames, forceRefresh }: { itemNames: string[]; forceRefresh?: boolean } =
      await request.json();

    if (!Array.isArray(itemNames) || itemNames.length === 0) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const entries = itemNames.map((rawName) => {
      const { name, tier } = parseItemDisplayName(rawName);
      const displayName = formatItemDisplayName(name, tier);
      return {
        name,
        tier,
        displayName,
      };
    });
    const recentStats = await fetchBatchPriceStats(entries, {
      forceRefresh: Boolean(forceRefresh),
    });
    return NextResponse.json(recentStats);
  } catch (error) {
    console.error("Error fetching batch stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch batch stats" },
      { status: 500 }
    );
  }
}
