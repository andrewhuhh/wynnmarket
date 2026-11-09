import { NextResponse } from "next/server";
import { computeItemHistory } from "@/lib/item-history";
import { computeItemStats } from "@/lib/item-stats";
import { parseItemDisplayName } from "@/lib/utils";

type BundleResponse = {
  stats: unknown | null;
  history: unknown[];
  activity: null;
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const decodedName = decodeURIComponent(name);
  const { name: itemName, tier: itemTier } = parseItemDisplayName(decodedName);
  const url = new URL(request.url);
  const range = url.searchParams.get("range") ?? "1W";

  try {
    const [stats, history] = await Promise.all([
      computeItemStats(itemName, itemTier).catch(() => null),
      computeItemHistory(itemName, itemTier, range).catch(() => []),
    ]);

    const response: BundleResponse = {
      stats,
      history: Array.isArray(history) ? history : [],
      activity: null,
    };

    return NextResponse.json(response, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("Error fetching item bundle:", error);
    return NextResponse.json(
      { error: "Failed to fetch item bundle" },
      { status: 500 }
    );
  }
}
