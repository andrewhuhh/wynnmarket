import { NextRequest, NextResponse } from "next/server";
import { fetchLootpoolData, normalizeLootpoolData, scopeFromQuery } from "@/lib/pool-data";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const weekParam = searchParams.get("week");
    const requestedYear = yearParam ? Number(yearParam) : null;
    const requestedWeek = weekParam ? Number(weekParam) : null;
    const scope = scopeFromQuery(requestedYear, requestedWeek);

    const lootpoolData = normalizeLootpoolData(
      await fetchLootpoolData(
        scope.year === 0 && scope.week === 0
          ? undefined
          : { year: scope.year, week: scope.week }
      )
    );

    if (!lootpoolData) {
      return NextResponse.json({ error: "Failed to fetch lootpool data" }, { status: 500 });
    }

    return NextResponse.json(
      {
        regions: lootpoolData.regions,
        prices: lootpoolData.prices,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Error fetching lootpool:", error);
    return NextResponse.json({ error: "Failed to fetch lootpool data" }, { status: 500 });
  }
}
