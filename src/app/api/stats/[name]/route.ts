import { NextResponse } from "next/server";
import { parseItemDisplayName } from "@/lib/utils";
import { computeItemStats } from "@/lib/item-stats";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const decodedName = decodeURIComponent(name);
  const { name: itemName, tier: itemTier } = parseItemDisplayName(decodedName);

  try {
    const stats = await computeItemStats(itemName, itemTier);
    if (!stats) {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    return NextResponse.json(stats, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("Error fetching stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch stats" },
      { status: 500 }
    );
  }
}
