import type { OfficialItemData } from "@/app/items/[name]/types";
import { hydrateOfficialItemDataBatch } from "@/lib/official-item-data";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { supabase } from "@/lib/supabase";
import {
  mapTradeListingRow,
  recalculateTradeListingRolls,
  TRADE_LISTING_SELECT,
  TRADE_PAGE_SIZE_DEFAULT,
  TRADE_PAGE_SIZES,
  TRADE_SIDES,
  TRADE_SORTS,
  type TradeListing,
  type TradeListingRow,
  type TradeSide,
  type TradeSort,
} from "@/lib/trade-board";
import { attachTradeSuggestedPrices } from "@/lib/trade-suggested-price-server";

export interface TradeListingsQuery {
  side: TradeSide | null;
  search: string;
  rarities: string[];
  sort: TradeSort;
  page: number;
  pageSize: number;
  lister: string | null;
  minPrice: number | null;
  maxPrice: number | null;
}

export interface TradeListingsResult {
  listings: TradeListing[];
  total: number;
  /** True when the query failed (e.g. table missing) and we degraded to an empty result. */
  degraded: boolean;
}

export async function hydrateTradeListingRows(
  rows: TradeListingRow[]
): Promise<TradeListingRow[]> {
  const hydratedItems = await hydrateOfficialItemDataBatch(
    rows.flatMap((row) => (row.item ? [row.item] : []))
  );
  const hydratedById = new Map(hydratedItems.map((item) => [item.id, item]));

  const refreshedRows = rows.map((row) => ({
    ...row,
    item: row.item ? hydratedById.get(row.item.id) ?? row.item : null,
  }));

  const recalculatedRows = refreshedRows.map((row) => {
    const recalculated = recalculateTradeListingRolls(
      row.stat_rolls,
      row.item?.official_data ?? null
    );
    return recalculated
      ? { ...row, stat_rolls: recalculated.statRolls, overall_roll: recalculated.overallRoll }
      : row;
  });

  const changedRows = recalculatedRows.filter((row, index) => {
    const original = rows[index];
    const originalRolls = original.stat_rolls ?? [];
    const recalculatedRolls = row.stat_rolls ?? [];
    if (originalRolls.length !== recalculatedRolls.length) return true;
    if (
      original.overall_roll !== row.overall_roll &&
      (original.overall_roll === null ||
        row.overall_roll === null ||
        Math.abs(original.overall_roll - row.overall_roll) > 0.001)
    ) {
      return true;
    }
    return recalculatedRolls.some((roll, rollIndex) => {
      const originalPercent = originalRolls[rollIndex]?.rollPercent;
      return (
        originalPercent !== roll.rollPercent &&
        (originalPercent === null ||
          roll.rollPercent === null ||
          Math.abs(originalPercent - roll.rollPercent) > 0.001)
      );
    });
  });

  if (changedRows.length > 0) {
    try {
      const admin = createSupabaseAdminClient();
      await Promise.all(
        changedRows.map(async (row) => {
          const { error } = await admin
            .from("market_listings")
            .update({ stat_rolls: row.stat_rolls, overall_roll: row.overall_roll })
            .eq("id", row.id);
          if (error) throw error;
        })
      );
    } catch (error) {
      console.warn("Failed to persist refreshed trade listing rolls:", error);
    }
  }

  return recalculatedRows;
}

export function parseTradeSide(value: string | null | undefined): TradeSide | null {
  return value && (TRADE_SIDES as readonly string[]).includes(value) ? (value as TradeSide) : null;
}

export function parseTradeSort(value: string | null | undefined): TradeSort {
  return value && (TRADE_SORTS as readonly string[]).includes(value)
    ? (value as TradeSort)
    : "newest";
}

export function parseTradePageSize(value: string | null | undefined): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return (TRADE_PAGE_SIZES as readonly number[]).includes(parsed)
    ? parsed
    : TRADE_PAGE_SIZE_DEFAULT;
}

type SortableQuery = {
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): SortableQuery;
};

function applyTradeSort<T extends SortableQuery>(query: T, sort: TradeSort): T {
  switch (sort) {
    case "price_asc":
      return query
        .order("price", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "price_desc":
      return query
        .order("price", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "roll_desc":
      return query
        .order("overall_roll", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "expiring":
      return query.order("expires_at", { ascending: true }) as T;
    case "newest":
    default:
      return query
        .order("bumped_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
  }
}

export async function fetchTradeListingsServer(
  input: Partial<TradeListingsQuery>
): Promise<TradeListingsResult> {
  const side = input.side ?? null;
  const search = input.search?.trim() ?? "";
  const rarities = (input.rarities ?? []).slice(0, 10);
  const sort = input.sort ?? "newest";
  const page = Math.max(1, input.page ?? 1);
  const pageSize = input.pageSize ?? TRADE_PAGE_SIZE_DEFAULT;
  const lister = input.lister?.trim() || null;

  try {
    const selectWithJoin = rarities.length
      ? "*, item:items!inner(id,name,tier,rarity,type,icon_format,icon_value,avg_30d)"
      : TRADE_LISTING_SELECT;

    let query = supabase
      .from("market_listings")
      .select(selectWithJoin, { count: "exact" })
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString());

    if (side) {
      query = query.eq("side", side);
    }

    if (search) {
      const sanitized = search.replace(/[%_]/g, "\\$&");
      query = query.ilike("item_name", `%${sanitized}%`);
    }

    if (lister) {
      query = query.eq("lister_uuid", lister);
    }

    if (input.minPrice !== null && input.minPrice !== undefined) {
      query = query.gte("price", input.minPrice);
    }

    if (input.maxPrice !== null && input.maxPrice !== undefined) {
      query = query.lte("price", input.maxPrice);
    }

    if (rarities.length) {
      query = query.in("item.rarity", rarities);
    }

    const from = (page - 1) * pageSize;
    const { data, error, count } = await applyTradeSort(query, sort).range(
      from,
      from + pageSize - 1
    );

    if (error) {
      throw error;
    }

    const rows = await hydrateTradeListingRows(
      (data ?? []) as unknown as TradeListingRow[]
    );
    const listings = await attachTradeSuggestedPrices(
      rows.map(mapTradeListingRow)
    );
    return { listings, total: count ?? listings.length, degraded: false };
  } catch (error) {
    console.error("Failed to load trade listings (server):", error);
    return { listings: [], total: 0, degraded: true };
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TradeListingDetail {
  listing: TradeListing;
  officialData: OfficialItemData | null;
}

export async function fetchTradeListingServer(id: string): Promise<TradeListingDetail | null> {
  if (!UUID_PATTERN.test(id)) {
    return null;
  }

  try {
    const { data, error } = await supabase
      .from("market_listings")
      .select(TRADE_LISTING_SELECT)
      .eq("id", id)
      .eq("status", "active")
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data) {
      return null;
    }

    const [row] = await hydrateTradeListingRows([data as unknown as TradeListingRow]);
    const officialData: OfficialItemData | null = row.item?.official_data ?? null;
    const [listing] = await attachTradeSuggestedPrices([
      mapTradeListingRow(row),
    ]);

    return { listing, officialData };
  } catch (error) {
    console.error("Failed to load trade listing (server):", error);
    return null;
  }
}
