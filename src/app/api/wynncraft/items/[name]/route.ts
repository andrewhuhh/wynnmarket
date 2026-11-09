import { NextResponse } from "next/server";
import { fetchWynnventoryItem } from "@/lib/wynnventory";
import { fetchOfficialItemData } from "@/lib/official-item-data";
import { normalizeOfficialItemData } from "@/lib/normalize-official-item-data";
import { formatItemDisplayName, parseItemDisplayName } from "@/lib/utils";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=1800, stale-while-revalidate=3600",
};

function parseWynncraftItemName(rawName: string): { name: string; tier: number | null } {
  const parsed = parseItemDisplayName(rawName);
  if (parsed.tier !== null) {
    return parsed;
  }
  const numericMatch = rawName.match(/^(.*)\s+(\d+)$/);
  if (!numericMatch) {
    return parsed;
  }
  const [, name, tierValue] = numericMatch;
  const tier = Number(tierValue);
  if (!Number.isFinite(tier)) {
    return parsed;
  }
  return { name, tier };
}

async function fetchDirectWynncraftItem(itemName: string): Promise<unknown | null> {
  const response = await fetch(
    `https://api.wynncraft.com/v3/item/search/${encodeURIComponent(itemName)}`,
    {
      headers: {
        "User-Agent": "WynnventoryUI/2.0",
      },
      next: { revalidate: 1800 },
    }
  );

  if (!response.ok) {
    return null;
  }

  return response.json();
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const decodedName = decodeURIComponent(name);
  const parsedName = parseWynncraftItemName(decodedName);
  const normalizedName = formatItemDisplayName(parsedName.name, parsedName.tier);

  if (!normalizedName.trim()) {
    return NextResponse.json({ error: "Missing item name" }, { status: 400 });
  }

  try {
    const proxyResult = normalizeOfficialItemData(await fetchWynnventoryItem(normalizedName));
    if (proxyResult.length > 0) {
      return NextResponse.json(proxyResult, {
        headers: CACHE_HEADERS,
      });
    }
  } catch {
    // Proxy failed, fall through to direct API.
  }

  try {
    const directResult = normalizeOfficialItemData(await fetchDirectWynncraftItem(normalizedName));
    if (directResult.length > 0) {
      return NextResponse.json(directResult, {
        headers: CACHE_HEADERS,
      });
    }
  } catch (error) {
    console.warn("Failed to fetch official item data from Wynncraft:", error);
  }

  // Ascended ("Masterwork") items 404 on direct name search because their
  // official displayName is the base item's name; resolve via base-name search.
  try {
    const resolved = await fetchOfficialItemData(normalizedName);
    if (resolved) {
      return NextResponse.json([resolved], {
        headers: CACHE_HEADERS,
      });
    }
  } catch (error) {
    console.warn("Failed to resolve official item data:", error);
  }

  return NextResponse.json(
    { error: "Official item data not found" },
    { status: 404 }
  );
}
