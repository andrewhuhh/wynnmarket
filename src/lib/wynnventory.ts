const API_BASE = process.env.WYNNVENTORY_API_URL || "https://wynnventory.com/api/v2";

function getApiKey() {
  return process.env.WYNNVENTORY_API_KEY || "";
}

interface WynnventoryEnvelope<T> {
  data: T;
  pagination?: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

interface WynnventoryErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
  };
}

class WynnventoryApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string
  ) {
    super(`Failed to fetch Wynnventory API: ${status}${code ? ` (${code})` : ""}`);
  }
}

/**
 * Stat roll information from the API
 * Note: rollPercentage can be a number or "NaN" string
 */
export interface StatRoll {
  apiName: string;
  displayName: string;
  rollPercentage: number | "NaN";
  internalRoll: {
    fixed: boolean;
    high: number;
    low: number;
  };
  stars: number;
  statRange: {
    fixed: boolean;
    high: number;
    low: number;
  };
  statRoll: number;
  unit: string;
}

/**
 * Internal listing view returned by the database-backed listings route.
 * hash_code is the database row ID, not an upstream V2 field.
 */
export interface Listing {
  amount: number;
  hash_code: number;
  icon: {
    format: string;
    value: string;
  } | null;
  item_type: string; // e.g., "MaterialItem", "IngredientItem", "GearItem"
  listing_price: number;
  mod_version: string;
  name: string;
  overall_roll: number | null;
  rarity: string | null;
  reroll_count: number | null;
  shiny_stat: string | null;
  stat_rolls: StatRoll[] | null;
  tier: number | null;
  timestamp: string;
  type: string; // e.g., "RELIK", "[MINING]", "[FISHING]", "[TAILORING, JEWELING]"
  unidentified: boolean | null;
}

type WynnventoryQueryParams = Record<
  string,
  string | number | boolean | null | undefined
>;

function buildQuery(params: WynnventoryQueryParams) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    searchParams.set(key, String(value));
  });
  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

async function fetchWynnventory<T>(
  path: string,
  params: WynnventoryQueryParams = {},
  revalidateSeconds = 60
): Promise<T> {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("Missing WYNNVENTORY_API_KEY");
  }
  const url = `${API_BASE}${path}${buildQuery(params)}`;
  const response = await fetch(url, {
    headers: {
      "User-Agent": "WynnventoryUI/2.0",
      Authorization: `Api-Key ${apiKey}`,
    },
    next: { revalidate: revalidateSeconds },
  });

  const payload = (await response.json().catch(() => null)) as
    | WynnventoryEnvelope<T>
    | WynnventoryErrorEnvelope
    | null;

  if (!response.ok) {
    const apiError = payload && "error" in payload ? payload.error : null;
    const detail = apiError?.code || apiError?.message;
    throw new WynnventoryApiError(response.status, detail);
  }

  if (!payload || !("data" in payload)) {
    throw new Error("Failed to fetch Wynnventory API: invalid v2 response envelope");
  }

  return payload.data;
}

async function fetchWynnventoryPages<T>(
  path: string,
  params: WynnventoryQueryParams = {},
  revalidateSeconds = 60
): Promise<T[]> {
  const apiKey = getApiKey();
  const pageSize = 200;
  const firstUrl = `${API_BASE}${path}${buildQuery({ ...params, page: 1, page_size: pageSize })}`;
  const requestPage = async (page: number) => {
    const url = page === 1
      ? firstUrl
      : `${API_BASE}${path}${buildQuery({ ...params, page, page_size: pageSize })}`;
    const response = await fetch(url, {
      headers: {
        "User-Agent": "WynnventoryUI/2.0",
        Authorization: `Api-Key ${apiKey}`,
      },
      next: { revalidate: revalidateSeconds },
    });
    const payload = (await response.json().catch(() => null)) as
      | WynnventoryEnvelope<T[]>
      | WynnventoryErrorEnvelope
      | null;

    if (!response.ok) {
      const apiError = payload && "error" in payload ? payload.error : null;
      const detail = apiError?.code || apiError?.message;
      throw new WynnventoryApiError(response.status, detail);
    }
    if (!payload || !("data" in payload) || !Array.isArray(payload.data)) {
      throw new Error("Failed to fetch Wynnventory API: invalid v2 paginated response");
    }
    return payload;
  };

  if (!apiKey) {
    throw new Error("Missing WYNNVENTORY_API_KEY");
  }

  const firstPage = await requestPage(1);
  const totalPages = firstPage.pagination?.total_pages ?? 1;
  if (totalPages <= 1) return firstPage.data;

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) => requestPage(index + 2))
  );
  return firstPage.data.concat(...remainingPages.map((page) => page.data));
}

export interface TrademarketPriceInfo {
  name?: string;
  tier?: number | null;
  lowest_price: number | null;
  highest_price: number | null;
  average_price: number | null;
  average_mid_80_percent_price: number | null;
  p50_price: number | null;
  average_p50_ema_price: number | null;
  total_count: number;
  unidentified_lowest_price: number | null;
  unidentified_highest_price: number | null;
  unidentified_average_price: number | null;
  unidentified_p50_price: number | null;
  unidentified_average_p50_ema_price: number | null;
  unidentified_average_mid_80_percent_price: number | null;
  unidentified_count: number;
  icon?: { format: string; value: string } | null;
  item_type?: string | null;
  timestamp?: string;
}

export async function fetchTrademarketItemPrice(
  itemName: string,
  options: { tier?: number | null; shiny?: boolean } = {}
): Promise<TrademarketPriceInfo> {
  const { tier, shiny } = options;
  const encoded = encodeURIComponent(itemName);
  return fetchWynnventory<TrademarketPriceInfo>(
    `/market/items/${encoded}/price`,
    {
      tier: typeof tier === "number" && tier > 0 ? tier : undefined,
      shiny,
    },
    300
  );
}

export async function fetchTrademarketHistory(
  itemName: string,
  options: {
    start_date?: string;
    end_date?: string;
    tier?: number | null;
    shiny?: boolean;
  } = {}
): Promise<unknown[]> {
  const { start_date, end_date, tier, shiny } = options;
  const encoded = encodeURIComponent(itemName);
  return fetchWynnventoryPages<unknown>(
    `/market/items/${encoded}/history`,
    {
      start_date,
      end_date,
      tier: typeof tier === "number" && tier > 0 ? tier : undefined,
      shiny,
    },
    600
  );
}

export interface LootpoolItemIcon {
  format: string;
  value: string;
}

export interface LootpoolItem {
  amount: number;
  icon: LootpoolItemIcon | null;
  itemType: string;
  name: string;
  rarity: string | null;
  shiny: boolean;
  shinyStat: unknown | null;
  type: string;
  tier: number | null;
}

export interface LootpoolGroup {
  group: string;
  loot_items: LootpoolItem[];
}

export interface LootpoolRegion {
  region: string;
  week: number;
  year: number;
  timestamp: string;
  region_items: LootpoolGroup[];
}

export async function fetchLootpoolItems(): Promise<unknown> {
  try {
    return await fetchWynnventory<unknown>("/lootpools/current/items", {}, 300);
  } catch (error) {
    if (error instanceof WynnventoryApiError && error.status === 404) return [];
    throw error;
  }
}

export async function fetchLootpoolByWeek(
  year: number,
  week: number
): Promise<unknown> {
  try {
    return await fetchWynnventory<unknown>(`/lootpools/${year}/${week}`, {}, 300);
  } catch (error) {
    if (error instanceof WynnventoryApiError && error.status === 404) return [];
    throw error;
  }
}

export interface RaidpoolItem {
  amount: number;
  icon: LootpoolItemIcon | null;
  itemType: string;
  name: string;
  rarity: string | null;
  shiny: boolean;
  shinyStat: unknown | null;
  type: string;
  tier: number | null;
}

export interface RaidpoolGroup {
  group: string;
  loot_items: RaidpoolItem[];
}

export interface RaidpoolRegion {
  region: string;
  week: number;
  year: number;
  timestamp: string;
  region_items?: RaidpoolGroup[];
  group_items?: RaidpoolGroup[];
}

export interface RaidpoolGambit {
  color: string;
  description: string[];
  name: string;
  timestamp: string;
}

export interface RaidpoolGambitsResponse {
  day: number;
  month: number;
  year: number;
  timestamp: string;
  gambits: RaidpoolGambit[];
}

export async function fetchRaidpoolItems(): Promise<unknown> {
  try {
    return await fetchWynnventory<unknown>("/raidpools/current/items", {}, 300);
  } catch (error) {
    if (error instanceof WynnventoryApiError && error.status === 404) return [];
    throw error;
  }
}

export async function fetchRaidpoolByWeek(
  year: number,
  week: number
): Promise<unknown> {
  try {
    return await fetchWynnventory<unknown>(`/raidpools/${year}/${week}`, {}, 300);
  } catch (error) {
    if (error instanceof WynnventoryApiError && error.status === 404) return [];
    throw error;
  }
}

export async function fetchRaidpoolGambitsCurrent(): Promise<RaidpoolGambitsResponse> {
  return fetchWynnventory<RaidpoolGambitsResponse>("/gambits/current", {}, 300);
}

/**
 * Fetch item data from Wynnventory's Wynncraft proxy.
 * This endpoint caches upstream Wynncraft v3 item data for 30 minutes.
 * Requires an API key on V2.
 */
export async function fetchWynnventoryItem(
  itemName: string
): Promise<unknown> {
  const encoded = encodeURIComponent(itemName);
  return fetchWynnventory<unknown>(`/items/${encoded}`, {}, 1800);
}
