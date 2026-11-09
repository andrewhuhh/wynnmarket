import { NextResponse } from "next/server";
import { parseItemDisplayName } from "@/lib/utils";
import { computeItemHistory } from "@/lib/item-history";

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
    const history = await computeItemHistory(itemName, itemTier, range);

    return NextResponse.json(history, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("Error fetching history:", error);
    return NextResponse.json(
      { error: "Failed to fetch history" },
      { status: 500 }
    );
  }
}
