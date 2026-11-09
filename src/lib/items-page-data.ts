import { supabase } from "@/lib/supabase";
import type { MaterialQualityTier } from "@/lib/material-quality";
import {
  filterShadowTierZeroItems,
  formatItemDisplayName,
  normalizeItemNameInput,
  parseItemDisplayName,
} from "@/lib/utils";
import type { Item } from "@/lib/supabase";
import {
  DEFAULT_PRICE_FILTER_TARGET,
  type PriceFilterTarget,
} from "@/lib/price-filter-targets";

export interface ListingSummary {
  minPrice: number | null;
  maxPrice: number | null;
  latestListingPrice?: number | null;
  latestOverallRoll?: number | null;
  latestShinyStat?: string | null;
  quantity: number;
  listingCount: number;
  lastListedAt: string | null;
  icon: { format: string; value: string } | null;
  itemType: string | null;
}

export interface ItemPageEntry extends Item {
  listingSummary: ListingSummary | null;
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const NEWLY_LISTED_MAX_PAGES = 5;
const NEWLY_LISTED_WINDOW_MS = 10 * 60 * 60 * 1000;
const LISTING_CHUNK_SIZE = 200;
const LISTINGS_NAME_CHUNK_SIZE = 200;
const LISTINGS_QUERY_LIMIT = 5000;
const LISTINGS_PER_ITEM_LIMIT = 200;
const LISTINGS_FRESH_WINDOW_MS = 10 * 60 * 60 * 1000;
const PAGED_ITEMS_COUNT_MODE = "planned" as const;
const VALID_RARITIES = new Set(["Common", "Unique", "Rare", "Legendary", "Fabled", "Mythic", "Set"]);
const VALID_CLASSES = new Set(["mage", "warrior", "archer", "assassin", "shaman"]);

export function getListingKey(name: string, tier: number | null) {
  return `${name}::${tier ?? "null"}`;
}

function chunkArray<T>(values: T[], size: number): T[][] {
  if (values.length <= size) return [values];
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) {
    chunks.push(values.slice(i, i + size));
  }
  return chunks;
}

export type RecentStats = {
  unidAvg: number | null;
  avg80: number | null;
};

function buildRecentStats(entries: { name: string; tier: number | null }[]) {
  const recentStats: Record<string, RecentStats> = {};
  entries.forEach((entry) => {
    recentStats[formatItemDisplayName(entry.name, entry.tier ?? null)] = { unidAvg: null, avg80: null };
  });
  return recentStats;
}

type ListingSummaryRow = {
  name: string;
  tier: number | null;
  min_price: number | null;
  max_price: number | null;
  quantity: number | string | null;
  listing_count: number | string | null;
  last_listed_at: string | null;
  latest_listing_price?: number | null;
  latest_overall_roll?: number | null;
  latest_shiny_stat?: string | null;
  latest_timestamp?: string | null;
  icon_format: string | null;
  icon_value: string | null;
  item_type: string | null;
};

export function sanitizePostgrestPattern(value: string) {
  return value.replace(/[%,_(){}"[\]\\:]/g, " ").replace(/\s+/g, " ").trim();
}

function sanitizeFilterValue(value: string) {
  return value.replace(/[(),{}"[\]\\:]/g, "").trim();
}

function sanitizeRarityFilters(values: string[] | undefined) {
  return (values ?? []).map(sanitizeFilterValue).filter((value) => VALID_RARITIES.has(value));
}

function sanitizeClassFilters(values: string[] | undefined) {
  return (values ?? [])
    .map((value) => sanitizeFilterValue(value).toLowerCase())
    .filter((value) => VALID_CLASSES.has(value));
}

function sanitizeGenericFilters(values: string[] | undefined) {
  return (values ?? []).map(sanitizeFilterValue).filter(Boolean);
}

type LatestListingRow = {
  amount: number | null;
  hash_code: number;
  listing_price: number | null;
  timestamp: string | null;
  name: string | null;
  tier: number | null;
  overall_roll: number | null;
  shiny_stat: string | null;
  items:
    | Array<{
        id: number;
        name: string;
        tier: number | null;
        rarity: string | null;
        type: string | null;
        item_type: string | null;
        category: string | null;
        icon_format: string | null;
        icon_value: string | null;
        first_seen: string | null;
        avg_30d: number | null;
        level_min: number | null;
        level_max: number | null;
      }>
    | null;
};

function matchesLatestListingFilters(
  row: LatestListingRow,
  filters: {
    category?: string;
    rarityFilters?: string[];
    typeFilters?: string[];
    minPrice?: number | null;
    maxPrice?: number | null;
    minLevel?: number | null;
    maxLevel?: number | null;
    searchTerm?: string | null;
    searchTier?: number | null;
    qualityTier?: MaterialQualityTier | null;
  }
) {
  const item = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : null;
  const name = row.name ?? item?.name ?? "";
  const type = item?.type ?? "";
  const rarity = item?.rarity ?? "";

  if (filters.category && filters.category !== "all" && item?.category !== filters.category) {
    return false;
  }
  if (filters.rarityFilters && filters.rarityFilters.length > 0) {
    const normalizedRarity = rarity || "Common";
    if (!filters.rarityFilters.includes(normalizedRarity)) return false;
  }
  if (filters.typeFilters && filters.typeFilters.length > 0 && !filters.typeFilters.includes(type)) {
    return false;
  }
  if (filters.searchTerm) {
    const search = filters.searchTerm.toLowerCase();
    if (
      !name.toLowerCase().includes(search) &&
      !type.toLowerCase().includes(search) &&
      !rarity.toLowerCase().includes(search)
    ) {
      return false;
    }
  }
  if (filters.searchTier !== null && filters.searchTier !== undefined && row.tier !== filters.searchTier) {
    return false;
  }
  if (filters.qualityTier !== null && filters.qualityTier !== undefined && row.tier !== filters.qualityTier) {
    return false;
  }
  const listingPrice = row.listing_price ?? null;
  if (filters.minPrice !== null && filters.minPrice !== undefined && (listingPrice === null || listingPrice < filters.minPrice)) {
    return false;
  }
  if (filters.maxPrice !== null && filters.maxPrice !== undefined && (listingPrice === null || listingPrice > filters.maxPrice)) {
    return false;
  }
  if (
    filters.minLevel !== null &&
    filters.minLevel !== undefined &&
    (item?.level_max === null || item?.level_max === undefined || item.level_max < filters.minLevel)
  ) {
    return false;
  }
  if (
    filters.maxLevel !== null &&
    filters.maxLevel !== undefined &&
    (item?.level_min === null || item?.level_min === undefined || item.level_min > filters.maxLevel)
  ) {
    return false;
  }
  return true;
}

async function fetchNewlyListedPage(filters: {
  category?: string;
  qualityTier?: MaterialQualityTier | null;
  rarityFilters?: string[];
  typeFilters?: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  minLevel?: number | null;
  maxLevel?: number | null;
  searchTerm?: string | null;
  searchTier?: number | null;
  page: number;
  pageSize: number;
}): Promise<{ items: ItemPageEntry[]; total: number }> {
  const maxRows = Math.min(filters.pageSize * NEWLY_LISTED_MAX_PAGES, MAX_PAGE_SIZE * NEWLY_LISTED_MAX_PAGES);
  const fetchLimit = maxRows;
  const cutoff = new Date(Date.now() - NEWLY_LISTED_WINDOW_MS).toISOString();

  const { data, error } = await supabase
    .from("listings")
    .select("amount,hash_code:id,listing_price,timestamp,name,tier,overall_roll,shiny_stat")
    .gte("timestamp", cutoff)
    .order("timestamp", { ascending: false })
    .limit(fetchLimit);

  if (error) throw error;

  const listingRows = (data ?? []) as Array<Omit<LatestListingRow, "items">>;
  const listingNames = Array.from(
    new Set(listingRows.map((row) => row.name).filter((name): name is string => Boolean(name)))
  );
  const { data: itemRows, error: itemError } =
    listingNames.length > 0
      ? await supabase
          .from("items")
          .select("id,name,tier,rarity,type,item_type,category,icon_format,icon_value,first_seen,avg_30d,level_min,level_max")
          .in("name", listingNames)
      : { data: [], error: null };

  if (itemError) throw itemError;

  const itemByKey = new Map(
    ((itemRows ?? []) as NonNullable<LatestListingRow["items"]>).map((item) => [
      getListingKey(item.name, item.tier ?? null),
      item,
    ])
  );
  const rows: LatestListingRow[] = listingRows.map((row) => {
    const item = row.name ? itemByKey.get(getListingKey(row.name, row.tier ?? null)) ?? null : null;
    return { ...row, items: item ? [item] : null };
  });

  const filteredRows = rows
    .filter((row) => matchesLatestListingFilters(row, filters))
    .slice(0, maxRows);
  const pageRows = filteredRows.slice((filters.page - 1) * filters.pageSize, filters.page * filters.pageSize);

  const items = pageRows.map((row) => {
    const item = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : null;
    const name = item?.name ?? row.name ?? "";
    const tier = item?.tier ?? row.tier ?? null;
    return {
      id: row.hash_code,
      name: formatItemDisplayName(name, tier),
      tier,
      rarity: item?.rarity ?? null,
      type: item?.type ?? null,
      item_type: item?.item_type ?? null,
      category: item?.category ?? null,
      icon_format: item?.icon_format ?? null,
      icon_value: item?.icon_value ?? null,
      first_seen: item?.first_seen ?? row.timestamp ?? new Date().toISOString(),
      listing_count: 1,
      last_listed_at: row.timestamp ?? null,
      avg_30d: item?.avg_30d ?? null,
      official_data: null,
      official_data_updated_at: null,
      level_min: item?.level_min ?? null,
      level_max: item?.level_max ?? null,
      listingSummary: {
        minPrice: row.listing_price ?? null,
        maxPrice: row.listing_price ?? null,
        latestListingPrice: row.listing_price ?? null,
        latestOverallRoll: row.overall_roll ?? null,
        latestShinyStat: row.shiny_stat ?? null,
        quantity: row.amount ?? 0,
        listingCount: 1,
        lastListedAt: row.timestamp ?? null,
        icon: null,
        itemType: item?.item_type ?? null,
      },
    } satisfies ItemPageEntry;
  });

  return { items, total: filteredRows.length };
}

export async function buildListingSummaries(
  entries: Array<{ name: string; tier: number | null }>
): Promise<Map<string, ListingSummary>> {
  const summaries = new Map<string, ListingSummary>();
  if (entries.length === 0) return summaries;

  const freshCutoff = new Date(Date.now() - LISTINGS_FRESH_WINDOW_MS).toISOString();
  const uniqueEntries = Array.from(
    entries.reduce((map, entry) => {
      map.set(getListingKey(entry.name, entry.tier ?? null), entry);
      return map;
    }, new Map<string, { name: string; tier: number | null }>())
      .values()
  );
  const chunks = chunkArray(uniqueEntries, LISTING_CHUNK_SIZE);
  const listingChunkResults = await Promise.all(chunks.map(async (chunk) => {
    const { data: listingRows, error: listingsError } = await supabase.rpc(
      "get_listing_summaries_for_items",
      { entries: chunk, fresh_cutoff: freshCutoff }
    );

    if (listingsError) throw listingsError;
    return listingRows || [];
  }));

  listingChunkResults.flat().forEach((row: ListingSummaryRow) => {
      const listing = row;
      const key = getListingKey(listing.name, listing.tier ?? null);
      const icon =
        listing.icon_format && listing.icon_value
          ? { format: listing.icon_format, value: listing.icon_value }
          : null;
      summaries.set(key, {
        minPrice: listing.min_price ?? null,
        maxPrice: listing.max_price ?? null,
        latestListingPrice: listing.latest_listing_price ?? null,
        latestOverallRoll: listing.latest_overall_roll ?? null,
        latestShinyStat: listing.latest_shiny_stat ?? null,
        quantity: Number(listing.quantity ?? 0),
        listingCount: Number(listing.listing_count ?? 0),
        lastListedAt: listing.latest_timestamp ?? listing.last_listed_at ?? null,
        icon,
        itemType: listing.item_type ?? null,
      });
    });

  const missingEntries = uniqueEntries.filter(
    (entry) => !summaries.has(getListingKey(entry.name, entry.tier ?? null))
  );

  if (missingEntries.length > 0) {
    const missingNames = Array.from(new Set(missingEntries.map((entry) => entry.name)));
    const missingByKey = new Map(
      missingEntries.map((entry) => [getListingKey(entry.name, entry.tier ?? null), entry])
    );
    const fallbackChunks = chunkArray(missingNames, LISTINGS_NAME_CHUNK_SIZE);

    const fallbackResults = await Promise.all(fallbackChunks.map(async (chunk) => {
      const { data: listings, error: fallbackError } = await supabase
        .from("listings")
        .select("name, tier, listing_price, amount, overall_roll, shiny_stat, timestamp")
        .in("name", chunk)
        .gte("timestamp", freshCutoff)
        .order("timestamp", { ascending: false })
        .limit(LISTINGS_QUERY_LIMIT);

      if (fallbackError) {
        console.warn("Fallback listing query failed:", fallbackError);
        return null;
      }
      return listings as Array<{
        name: string;
        tier: number | null;
        listing_price: number | null;
        amount: number | null;
        overall_roll: number | null;
        shiny_stat: string | null;
        timestamp: string | null;
      }> | null;
    }));

      const groups = new Map<
        string,
        {
          prices: number[];
          totalAmount: number;
          count: number;
          latestTimestamp: string | null;
          latestOverallRoll: number | null;
          latestShinyStat: string | null;
        }
      >();

      for (const listings of fallbackResults) {
        if (!listings) continue;
        for (const row of listings) {
        const key = getListingKey(row.name, row.tier ?? null);
        if (!missingByKey.has(key)) continue;
        const group = groups.get(key) ?? {
          prices: [],
          totalAmount: 0,
          count: 0,
          latestTimestamp: null,
          latestOverallRoll: null,
          latestShinyStat: null,
        };
        if (group.count >= LISTINGS_PER_ITEM_LIMIT) continue;
        const price = row.listing_price;
        if (typeof price === "number") {
          group.prices.push(price);
        }
        const amount = typeof row.amount === "number" && row.amount > 0 ? row.amount : 1;
        group.totalAmount += amount;
        group.count += 1;
        const isLatestRowForGroup = !group.latestTimestamp && Boolean(row.timestamp);
        if (isLatestRowForGroup) {
          group.latestTimestamp = row.timestamp;
        }
        if (group.latestOverallRoll === null && typeof row.overall_roll === "number") {
          group.latestOverallRoll = row.overall_roll;
        }
        if (isLatestRowForGroup) {
          group.latestShinyStat = row.shiny_stat ?? null;
        }
        groups.set(key, group);
        }
      }

      groups.forEach((group, key) => {
        if (group.prices.length === 0) return;
        summaries.set(key, {
          minPrice: Math.min(...group.prices),
          maxPrice: Math.max(...group.prices),
          latestListingPrice: group.prices[0] ?? null,
          latestOverallRoll: group.latestOverallRoll,
          latestShinyStat: group.latestShinyStat,
          quantity: group.totalAmount,
          listingCount: group.count,
          lastListedAt: group.latestTimestamp,
          icon: null,
          itemType: null,
        });
      });
  }

  const stillMissing = uniqueEntries.filter(
    (entry) => !summaries.has(getListingKey(entry.name, entry.tier ?? null))
  );

  if (stillMissing.length > 0) {
    try {
      const { data: statsRows, error: statsError } = await supabase.rpc(
        "get_listing_stats_for_items",
        { entries: stillMissing }
      );

      if (!statsError && statsRows) {
        (statsRows as Array<{
          name: string;
          tier: number | null;
          min_price: number | null;
          max_price: number | null;
          quantity: number;
          listing_count: number;
          last_listed_at: string | null;
        }>).forEach((row) => {
          const key = getListingKey(row.name, row.tier ?? null);
          summaries.set(key, {
            minPrice: row.min_price ?? null,
            maxPrice: row.max_price ?? null,
            latestListingPrice: null,
            latestOverallRoll: null,
            quantity: Number(row.quantity ?? 0),
            listingCount: Number(row.listing_count ?? 0),
            lastListedAt: row.last_listed_at ?? null,
            icon: null,
            itemType: null,
          });
        });
      }
    } catch (err) {
      console.warn("get_listing_stats_for_items fallback failed:", err);
    }
  }

  const needsLatestEntries = uniqueEntries.filter((entry) => {
    const summary = summaries.get(getListingKey(entry.name, entry.tier ?? null));
    return summary && (
      summary.latestListingPrice === null ||
      summary.latestListingPrice === undefined ||
      summary.latestOverallRoll === null ||
      summary.latestOverallRoll === undefined ||
      summary.latestShinyStat === undefined ||
      !summary.lastListedAt
    );
  });
  const latestNames = Array.from(new Set(needsLatestEntries.map((entry) => entry.name)));
  const latestByKey = new Set(needsLatestEntries.map((entry) => getListingKey(entry.name, entry.tier ?? null)));
  if (latestNames.length === 0) return summaries;
  const latestChunks = chunkArray(latestNames, LISTINGS_NAME_CHUNK_SIZE);
  const latestResults = await Promise.all(latestChunks.map(async (chunk) => {
    const { data: latestRows, error: latestError } = await supabase
      .from("listings")
      .select("name,tier,listing_price,overall_roll,shiny_stat,timestamp")
      .in("name", chunk)
      .gte("timestamp", freshCutoff)
      .order("timestamp", { ascending: false })
      .limit(Math.min(LISTINGS_QUERY_LIMIT, chunk.length * LISTINGS_PER_ITEM_LIMIT));

    if (latestError) {
      console.warn("Latest listing price query failed:", latestError);
      return null;
    }

    return latestRows as Array<{
      name: string;
      tier: number | null;
      listing_price: number | null;
      overall_roll: number | null;
      shiny_stat: string | null;
      timestamp: string | null;
    }> | null;
  }));

  for (const latestRows of latestResults) {
    if (!latestRows) continue;
    for (const row of latestRows) {
      const key = getListingKey(row.name, row.tier ?? null);
      if (!latestByKey.has(key)) continue;
      const summary = summaries.get(key);
      if (!summary) continue;
      if (summary.latestListingPrice === null) {
        summary.latestListingPrice =
          typeof row.listing_price === "number" ? row.listing_price : null;
      }
      if (summary.latestOverallRoll === null) {
        summary.latestOverallRoll =
          typeof row.overall_roll === "number" ? row.overall_roll : null;
      }
      if (summary.latestShinyStat === undefined) {
        summary.latestShinyStat = row.shiny_stat ?? null;
      }
      if (!summary.lastListedAt && row.timestamp) summary.lastListedAt = row.timestamp;
    }
  }

  return summaries;
}

async function fetchItemsPage(filters: {
  category?: string;
  qualityTier?: MaterialQualityTier | null;
  rarityFilters?: string[];
  typeFilters?: string[];
  classFilters?: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  minLevel?: number | null;
  maxLevel?: number | null;
  searchTerm?: string | null;
  searchTier?: number | null;
  sort?: string | null;
  direction?: "asc" | "desc" | null;
  tab?: string;
  page: number;
  pageSize: number;
  priceTarget?: PriceFilterTarget;
}): Promise<{ items: Item[]; total: number }> {
  const offset = (filters.page - 1) * filters.pageSize;
  const isSortAsc = filters.direction === "asc";
  const usesFreeTextSearch = Boolean(filters.searchTerm);
  const rarityFilters = sanitizeRarityFilters(filters.rarityFilters);
  const typeFilters = sanitizeGenericFilters(filters.typeFilters);
  const classFilters = sanitizeClassFilters(filters.classFilters);
  const searchTerm = filters.searchTerm ? sanitizePostgrestPattern(filters.searchTerm) : null;

  const priceTarget = filters.priceTarget ?? DEFAULT_PRICE_FILTER_TARGET;

  const executeQuery = async (withMarketStats: boolean) => {
  const selectedColumns: string =
    `id,name,tier,rarity,type,item_type,category,icon_format,icon_value,first_seen,listing_count,last_listed_at,avg_30d,level_min,level_max${withMarketStats ? ",unid_min_price,unid_listing_count" : ""}`;
  let query = supabase
    .from(withMarketStats ? "items_with_market_stats" : "items")
    .select(
      selectedColumns,
      // Exact/estimated counts over the triple-ilike search query hit the DB
      // statement timeout, so free-text search skips counting and reports a
      // hasMore-style total (offset + fetched + 1 when another page exists).
      usesFreeTextSearch
        ? undefined
        : { count: priceTarget === "unid_min" && withMarketStats ? "exact" : PAGED_ITEMS_COUNT_MODE }
    );

  if (filters.category && filters.category !== "all") {
    query = query.eq("category", filters.category);
  }

  if (rarityFilters.length > 0) {
    const wantsCommon = rarityFilters.includes("Common");
    const required = rarityFilters.filter((r) => r !== "Common");

    if (wantsCommon && required.length > 0) {
      query = query.or(
        `rarity.is.null,rarity.eq.,rarity.eq.Common,rarity.in.(${required.join(",")})`
      );
    } else if (wantsCommon) {
      query = query.or("rarity.is.null,rarity.eq.,rarity.eq.Common");
    } else if (required.length > 0) {
      query = query.in("rarity", required);
    }
  }

  if (typeFilters.length > 0) {
    query = query.in("type", typeFilters);
  }

  if (classFilters.length > 0) {
    const normalized = Array.from(new Set(classFilters));
    if (normalized.length > 0) {
      const classClauses = normalized.map(
        (value) => `official_data->requirements->>class_requirement.eq.${value}`
      );
      query = query.or(
        [
          "official_data->requirements->>class_requirement.is.null",
          ...classClauses,
        ].join(",")
      );
    }
  }

  if (searchTerm) {
    const sanitized = searchTerm.replace(/[%_]/g, "\\$&");
    query = query.or(
      `name.ilike.%${sanitized}%,type.ilike.%${sanitized}%,rarity.ilike.%${sanitized}%`
    );
  }

  if (filters.searchTier !== null && filters.searchTier !== undefined) {
    query = query.eq("tier", filters.searchTier);
  }
  if (filters.qualityTier !== null && filters.qualityTier !== undefined) {
    query = query.eq("tier", filters.qualityTier);
  }

  if (
    filters.minPrice !== null &&
    filters.minPrice !== undefined &&
    (priceTarget !== "unid_min" || withMarketStats)
  ) {
    query = query.gte(
      priceTarget === "unid_min" && withMarketStats ? "unid_min_price" : "avg_30d",
      filters.minPrice
    );
  }

  if (
    filters.maxPrice !== null &&
    filters.maxPrice !== undefined &&
    (priceTarget !== "unid_min" || withMarketStats)
  ) {
    query = query.lte(
      priceTarget === "unid_min" && withMarketStats ? "unid_min_price" : "avg_30d",
      filters.maxPrice
    );
  }

  if (filters.minLevel !== null && filters.minLevel !== undefined) {
    query = query.gte("level_max", filters.minLevel);
  }

  if (filters.maxLevel !== null && filters.maxLevel !== undefined) {
    query = query.lte("level_min", filters.maxLevel);
  }

  if (filters.sort && filters.direction) {
    switch (filters.sort) {
      case "name":
        query = query.order("name", { ascending: isSortAsc });
        break;
      case "avgPrice":
      case "price":
        query = query
          .order("avg_30d", { ascending: isSortAsc, nullsFirst: false })
          .order("name", { ascending: true });
        break;
      case "unidMin":
        query =
          withMarketStats
            ? query
                .order("unid_min_price", { ascending: isSortAsc, nullsFirst: false })
                .order("name", { ascending: true })
            : query.order("name", { ascending: true });
        break;
      case "quantity":
        query = query
          .order("listing_count", { ascending: isSortAsc, nullsFirst: false })
          .order("name", { ascending: true });
        break;
      default:
        query = query.order("name", { ascending: true });
        break;
    }
  } else if (filters.tab === "popular") {
    query = query
      .order("listing_count", { ascending: false, nullsFirst: false })
      .order("name", { ascending: true });
  } else if (filters.tab === "newly-listed") {
    query = query
      .order("last_listed_at", { ascending: false, nullsFirst: false })
      .order("name", { ascending: true });
  } else {
    query = query.order("name", { ascending: true });
  }

  const rangeEnd = offset + filters.pageSize - 1 + (usesFreeTextSearch ? 1 : 0);
  return query.range(offset, rangeEnd);
  };

  let { data, error, count } = await executeQuery(true);
  if (error && ["42P01", "PGRST205"].includes(error.code)) {
    console.warn("items_with_market_stats is unavailable; falling back to items");
    ({ data, error, count } = await executeQuery(false));
  }

  if (error) throw error;
  const filteredItems = filterShadowTierZeroItems((data || []) as unknown as Item[]);
  const hasMore = usesFreeTextSearch && filteredItems.length > filters.pageSize;
  const items = usesFreeTextSearch ? filteredItems.slice(0, filters.pageSize) : filteredItems;

  return {
    items,
    total: usesFreeTextSearch ? offset + items.length + (hasMore ? 1 : 0) : count ?? 0,
  };
}

export interface FetchItemsPageParams {
  page?: number;
  pageSize?: number;
  tab?: string;
  category?: string;
  qualityTier?: MaterialQualityTier | null;
  rarity?: string[];
  type?: string[];
  classFilters?: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  minLevel?: number | null;
  maxLevel?: number | null;
  search?: string | null;
  sort?: string | null;
  direction?: "asc" | "desc" | null;
  priceTarget?: PriceFilterTarget;
}

export async function fetchItemsPageData(
  params: FetchItemsPageParams = {}
): Promise<{
  items: ItemPageEntry[];
  total: number;
  page: number;
  pageSize: number;
  recentStats: Record<string, RecentStats>;
}> {
  const page = Math.max(1, params.page ?? 1);
  const requestedPageSize = params.pageSize ?? DEFAULT_PAGE_SIZE;
  const pageSize = Math.min(requestedPageSize, MAX_PAGE_SIZE);
  const category = params.category ?? "all";
  const qualityTier = category === "crafting-material" ? params.qualityTier ?? null : null;
  const rarityFilters = params.rarity ?? [];
  const typeFilters = params.type ?? [];
  const classFilters = params.classFilters ?? [];
  const minPrice = params.minPrice ?? null;
  const maxPrice = params.maxPrice ?? null;
  const minLevel = params.minLevel ?? null;
  const maxLevel = params.maxLevel ?? null;
  const search = params.search?.trim() ?? null;
  const parsedSearch = search ? parseItemDisplayName(search) : null;
  const searchTerm = parsedSearch?.tier ? parsedSearch.name : search ? normalizeItemNameInput(search) : search;
  const searchTier = parsedSearch?.tier ?? null;
  const sort = params.sort ?? null;
  const direction = params.direction ?? null;
  const tab = params.tab ?? "popular";
  const priceTarget = params.priceTarget ?? DEFAULT_PRICE_FILTER_TARGET;

  if (tab === "newly-listed") {
    const { items, total } = await fetchNewlyListedPage({
      category,
      qualityTier,
      rarityFilters,
      typeFilters,
      minPrice,
      maxPrice,
      minLevel,
      maxLevel,
      searchTerm,
      searchTier,
      page,
      pageSize,
    });

    return {
      items,
      total,
      page,
      pageSize,
      recentStats: buildRecentStats([]),
    };
  }

  const { items: pagedItems, total } = await fetchItemsPage({
    category,
    qualityTier,
    rarityFilters,
    typeFilters,
    classFilters,
    minPrice,
    maxPrice,
    minLevel,
    maxLevel,
    searchTerm,
    searchTier,
    sort,
    direction,
    tab,
    page,
    pageSize,
    priceTarget,
  });

  const entries = pagedItems.map((item) => ({ name: item.name, tier: item.tier ?? null }));
  const listingSummaries = await buildListingSummaries(entries);

  const responseItems: ItemPageEntry[] = pagedItems.map((item) => {
    const displayName = formatItemDisplayName(item.name, item.tier ?? null);
    const key = getListingKey(item.name, item.tier ?? null);
    const listingSummary = listingSummaries.get(key) ?? null;
    return {
      ...item,
      name: displayName,
      tier: item.tier ?? null,
      icon_format: item.icon_format ?? null,
      icon_value: item.icon_value ?? null,
      listingSummary,
    };
  });

  const recentStats = buildRecentStats(
    pagedItems.map((item) => ({ name: item.name, tier: item.tier ?? null }))
  );

  return {
    items: responseItems,
    total,
    page,
    pageSize,
    recentStats,
  };
}
