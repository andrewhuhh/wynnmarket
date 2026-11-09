import { NextResponse } from "next/server";
import { fetchItemsPageData } from "@/lib/items-page-data";
import { withRetry } from "@/lib/retry";
import { parsePriceFilterTarget } from "@/lib/price-filter-targets";
import { parseMaterialQualityTier } from "@/lib/material-quality";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

function parsePositiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function parseNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function parseCsv(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parsePositiveInt(searchParams.get("page"), 1));
    const requestedPageSize = parsePositiveInt(searchParams.get("page_size"), DEFAULT_PAGE_SIZE);
    const pageSize = Math.min(requestedPageSize, MAX_PAGE_SIZE);
    const directionParam = searchParams.get("direction");
    const direction = directionParam === "desc" || directionParam === "asc" ? directionParam : null;

    const { items, total } = await withRetry(() =>
      fetchItemsPageData({
        page,
        pageSize,
        tab: searchParams.get("tab") ?? "popular",
        category: searchParams.get("category") ?? "all",
        qualityTier: searchParams.get("category") === "crafting-material"
          ? parseMaterialQualityTier(searchParams.get("quality"))
          : null,
        rarity: parseCsv(searchParams.get("rarity")),
        type: parseCsv(searchParams.get("type")),
        classFilters: parseCsv(searchParams.get("class")),
        minPrice: parseNumber(searchParams.get("min_price")),
        maxPrice: parseNumber(searchParams.get("max_price")),
        minLevel: parseNumber(searchParams.get("min_level")),
        maxLevel: parseNumber(searchParams.get("max_level")),
        search: searchParams.get("search")?.trim(),
        sort: searchParams.get("sort"),
        direction,
        priceTarget: parsePriceFilterTarget(searchParams.get("price_target")),
      })
    );

    return NextResponse.json(
      {
        items,
        page,
        page_size: pageSize,
        total,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Error fetching paged items:", error);
    return NextResponse.json(
      { error: "Failed to fetch items" },
      { status: 500 }
    );
  }
}
