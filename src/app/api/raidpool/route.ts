import { NextRequest, NextResponse } from "next/server";
import { fetchRaidpoolData, normalizeRaidpoolData, scopeFromQuery } from "@/lib/pool-data";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get("year");
    const weekParam = searchParams.get("week");
    const requestedYear = yearParam ? Number(yearParam) : null;
    const requestedWeek = weekParam ? Number(weekParam) : null;
    const scope = scopeFromQuery(requestedYear, requestedWeek);

    const raidpoolData = normalizeRaidpoolData(
      await fetchRaidpoolData(
        scope.year === 0 && scope.week === 0
          ? undefined
          : { year: scope.year, week: scope.week }
      )
    );

    if (!raidpoolData) {
      return NextResponse.json({ error: "Failed to fetch raidpool data" }, { status: 500 });
    }

    return NextResponse.json(
      {
        regions: raidpoolData.regions,
        gambits: raidpoolData.gambits,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Error fetching raidpool:", error);
    return NextResponse.json({ error: "Failed to fetch raidpool data" }, { status: 500 });
  }
}
