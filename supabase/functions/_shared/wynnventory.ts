const API_BASE = "https://wynnventory.com/api/v2";

export interface V2Listing {
  name: string;
  amount: number;
  listing_price: number;
  timestamp: string;
  item_type: string | null;
  subtype: string | null;
  rarity: string | null;
  tier: number | null;
  overall_roll: number | null;
  reroll_count: number | null;
  shiny: boolean;
  shiny_stat: Record<string, unknown> | null;
  unidentified: boolean;
  stat_rolls: unknown;
  icon: { format: string; value: string } | null;
}

export interface SyncListing extends Omit<V2Listing, "subtype" | "shiny_stat"> {
  type: string | null;
  shiny_stat: string | null;
}

export class WynnventoryApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(`Wynnventory API: ${status}${code ? ` (${code})` : ""}`);
  }
}

export async function fetchWynnventory<T>(
  path: string,
  apiKey: string,
  params: Record<string, string | number> = {}
): Promise<{ data: T; pagination?: { total_items: number; total_pages: number } }> {
  if (!apiKey) throw new Error("Missing WYNNVENTORY_API_KEY");
  const query = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)])
  );
  const response = await fetch(`${API_BASE}${path}${query.size ? `?${query}` : ""}`, {
    headers: {
      "User-Agent": "WynnventoryUI/2.0",
      Authorization: `Api-Key ${apiKey}`,
    },
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new WynnventoryApiError(response.status, payload?.error?.code);
  }
  if (!payload || typeof payload !== "object" || !("data" in payload)) {
    throw new Error("Invalid Wynnventory v2 response envelope");
  }
  return payload;
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, entry]) => [key, canonicalJson(entry)]));
  }
  return value;
}

export function listingKey(listing: V2Listing | SyncListing): string {
  const shinyStat = typeof listing.shiny_stat === "string" && listing.shiny_stat.startsWith("{")
    ? JSON.parse(listing.shiny_stat)
    : listing.shiny_stat;
  return JSON.stringify(canonicalJson([
    listing.name,
    listing.tier,
    listing.listing_price,
    listing.amount,
    new Date(listing.timestamp).toISOString(),
    listing.overall_roll,
    listing.reroll_count,
    listing.unidentified,
    shinyStat,
    listing.stat_rolls,
  ]));
}

export function normalizeListing(listing: V2Listing): SyncListing {
  if (!listing.name || !Number.isInteger(listing.amount) ||
      !Number.isInteger(listing.listing_price) || !Number.isFinite(Date.parse(listing.timestamp))) {
    throw new Error("Invalid Wynnventory v2 listing");
  }
  const { subtype, ...rest } = listing;
  const itemType = listing.item_type;
  const compoundSubtype = subtype?.match(/^(water|fire|thunder|air|earth)(powder)$/)
    ?? subtype?.match(/^(uth|az|nii|tol)(rune)$/);
  return {
    ...rest,
    timestamp: new Date(listing.timestamp).toISOString(),
    rarity: listing.rarity
      ? listing.rarity.charAt(0).toUpperCase() + listing.rarity.slice(1)
      : null,
    item_type: itemType
      ? itemType.split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("") +
        (["weapon", "armour", "accessory"].includes(itemType) ? "" : "Item")
      : null,
    type: compoundSubtype
      ? compoundSubtype.slice(1).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")
      : subtype?.toUpperCase() ?? null,
    shiny_stat: listing.shiny_stat != null
      ? JSON.stringify(listing.shiny_stat)
      : listing.shiny ? "Shiny" : null,
  };
}

export async function fetchListingsPage(
  apiKey: string,
  params: { page: number; page_size: number; item_name?: string; tier?: number }
) {
  const query: Record<string, string | number> = {
    page: params.page,
    page_size: params.page_size,
    sort: "timestamp_desc",
  };
  if (params.item_name !== undefined) query.item_name = params.item_name;
  if (params.tier !== undefined && params.tier > 0) query.tier = params.tier;
  const payload = await fetchWynnventory<V2Listing[]>("/market/listings", apiKey, query);
  if (!Array.isArray(payload.data) || !Number.isInteger(payload.pagination?.total_items) ||
      payload.pagination!.total_items < 0) {
    throw new Error("Invalid Wynnventory v2 listings response");
  }
  return {
    items: payload.data.map(normalizeListing),
    total: payload.pagination!.total_items,
  };
}

export async function fetchAveragePrice(apiKey: string, item: { name: string; tier: number | null }) {
  try {
    const { data } = await fetchWynnventory<{ average_mid_80_percent_price?: number | null }>(
      `/market/items/${encodeURIComponent(item.name)}/price`,
      apiKey,
      item.tier !== null && item.tier > 0 ? { tier: item.tier } : {}
    );
    const average = data?.average_mid_80_percent_price;
    return typeof average === "number" && Number.isFinite(average) && average > 0
      ? Math.round(average)
      : null;
  } catch (error) {
    if (error instanceof WynnventoryApiError && error.status === 404 && error.code === "not_found") {
      return null;
    }
    throw error;
  }
}

export async function fetchItemListings(
  apiKey: string,
  item: { name: string; tier: number | null },
  options: { minTimestamp: number | null; maxPages: number; pageSize: number }
): Promise<SyncListing[]> {
  const listings: SyncListing[] = [];
  for (let page = 1; page <= options.maxPages; page += 1) {
    const { items, total } = await fetchListingsPage(apiKey, {
      page,
      page_size: options.pageSize,
      item_name: item.name,
      tier: item.tier ?? undefined,
    });
    const freshItems = options.minTimestamp === null
      ? items
      : items.filter((listing) => Date.parse(listing.timestamp) >= options.minTimestamp!);
    listings.push(...freshItems.filter((listing) => listing.name === item.name && listing.tier === item.tier));
    if (!items.length || freshItems.length < items.length || page * options.pageSize >= total) break;
  }
  return listings;
}
