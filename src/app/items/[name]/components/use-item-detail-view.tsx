"use client";

import { useEffect, useCallback, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { type TimeRange } from "@/components/shared/price/price-chart";
import { TwoColumnPageLayout } from "@/components/layout/two-column-page-layout";
import { getCategoryLabel, getItemCategory, isRollBearingCategory } from "@/lib/item-categories";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import type { ItemStats } from "@/lib/supabase";
import type { Listing } from "@/lib/wynnventory";
import { fetchJsonWithCache, readCachedJson } from "@/lib/client-cache";
import { copyToClipboard } from "@/lib/clipboard";
import {
  getItemCacheKeyFor,
  ITEM_HISTORY_TTL_MS,
  ITEM_STATS_TTL_MS,
} from "@/lib/item-prefetch";
import { getListingsCache, LISTINGS_CACHE_TTL_MS, setListingsCache } from "@/lib/listings-cache";
import { recordRecentItemVisit } from "@/lib/recent-item-visits";
import { trackEvent } from "@/lib/analytics";
import type { RollGradient } from "@/app/api/listings/route";
import { predictPrice, type PriceModel } from "@/lib/price-prediction";
import {
  detectItemType,
  getListingRollPercent,
  type OfficialItemData,
  type PriceDataPoint,
  type WikiItemSummary,
} from "../types";
import type { SortColumn, SortDirection } from "@/components/shared/sortable-header";
import { Badge } from "@/components/ui/badge";
import { ItemIcon } from "@/components/item/item-icon";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { getRarityBorderClass, getRarityTextClass } from "@/lib/utils";

export interface ItemDetailClientProps {
  itemName: string;
  tier: number | null;
  displayName: string;
  rarity: string | null;
  type: string | null;
  iconFormat: string | null;
  iconValue: string | null;
  itemType: string | null;
  imageUrl: string | null;
  headerMetaText: string | null;
  headerMetaRarity: string | null;
  isNewItem: boolean;
  backHref: string;
  officialData: OfficialItemData | null;
  serverHeader: ReactNode;
  serverItemDetails: ReactNode;
  wikiSummary: WikiItemSummary;
  serverAvg30d: number | null;
  serverListingCount: number;
}

export type ListingFilter = "all" | "id" | "unid";

interface ItemDetailState {
  stats: ItemStats | null;
  history: PriceDataPoint[];
  listings: Listing[];
  apiRollGradient: RollGradient;
  priceModel: PriceModel | null;
  loadError: string | null;
  isStatsLoading: boolean;
  isHistoryLoading: boolean;
  isListingsLoading: boolean;
  timeRange: TimeRange;
  serverTotalListings: number;
  serverTotalListings30d: number | null;
  serverTotalQuantity: number;
  serverMinPrice: number | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
  isSortLoading: boolean;
  listingFilter: ListingFilter;
}

type ItemDetailAction =
  | Partial<ItemDetailState>
  | ((state: ItemDetailState) => Partial<ItemDetailState>);

function itemDetailReducer(state: ItemDetailState, action: ItemDetailAction): ItemDetailState {
  const patch = typeof action === "function" ? action(state) : action;
  return { ...state, ...patch };
}

const getPriceSeriesAverage = (
  history: PriceDataPoint[],
  field: keyof PriceDataPoint
) => {
  const values = history
    .map((point) => point[field])
    .filter(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value) && value > 0
    );
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
};

const withTimeout = <T,>(promise: Promise<T>, label: string, timeoutMs = 12000) =>
  new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(`${label} request timed out`));
    }, timeoutMs);

    promise
      .then((value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      });
  });

export function useItemDetailView({
  itemName,
  tier: itemTier,
  displayName,
  rarity,
  type,
  iconFormat,
  iconValue,
  itemType,
  officialData,
  serverHeader,
  serverItemDetails,
  wikiSummary,
  serverListingCount,
}: ItemDetailClientProps) {
  const statsCacheKey = getItemCacheKeyFor("stats", displayName);
  const historyCacheKey = getItemCacheKeyFor("history", displayName, "1M");

  useEffect(() => {
    recordRecentItemVisit({
      name: displayName,
      rarity,
      type,
      icon_format: iconFormat,
      icon_value: iconValue,
    });
  }, [displayName, iconFormat, iconValue, rarity, type]);

  const [state, dispatchItemDetail] = useReducer(itemDetailReducer, null, () => {
    const cachedListingsForItem = getListingsCache(LISTINGS_CACHE_TTL_MS)?.filter(
      (listing) =>
        listing.name === itemName &&
        (itemTier === null || listing.tier === itemTier)
    );

    return {
      stats: null,
      history: [],
      listings: [],
      apiRollGradient: null,
      priceModel: null,
      loadError: null,
      isStatsLoading: readCachedJson<ItemStats>(statsCacheKey, ITEM_STATS_TTL_MS) === null,
      isHistoryLoading: readCachedJson<PriceDataPoint[]>(historyCacheKey, ITEM_HISTORY_TTL_MS) === null,
      isListingsLoading: !cachedListingsForItem || cachedListingsForItem.length === 0,
      timeRange: "1M",
      serverTotalListings: 0,
      serverTotalListings30d: null,
      serverTotalQuantity: 0,
      serverMinPrice: null,
      hasMore: false,
      isLoadingMore: false,
      sortColumn: null,
      sortDirection: null,
      isSortLoading: false,
      listingFilter: "all",
    } satisfies ItemDetailState;
  });
  const {
    stats,
    history,
    listings,
    apiRollGradient,
    priceModel,
    loadError,
    isStatsLoading,
    isHistoryLoading,
    isListingsLoading,
    timeRange,
    serverTotalListings,
    serverTotalListings30d,
    serverTotalQuantity,
    serverMinPrice,
    hasMore,
    isLoadingMore,
    sortColumn,
    sortDirection,
    isSortLoading,
    listingFilter,
  } = state;
  const listingsPageRef = useRef(1);
  const sortStateRef = useRef<{
    column: SortColumn | null;
    direction: SortDirection;
    filter: ListingFilter;
  }>({
    column: null,
    direction: null,
    filter: "all",
  });

  const historyCacheKeyForRange = getItemCacheKeyFor("history", displayName, timeRange);
  const prevDisplayNameRef = useRef<string>(displayName);
  const prevTimeRangeRef = useRef<TimeRange>(timeRange);
  const [initialMarketHistory, setInitialMarketHistory] = useState<PriceDataPoint[] | null>(() =>
    readCachedJson<PriceDataPoint[]>(historyCacheKey, ITEM_HISTORY_TTL_MS)
  );

  const loadStats = useCallback(
    async (display: string, forceRefresh = false) => {
      const encodedName = encodeURIComponent(display);
      const cacheKey = getItemCacheKeyFor("stats", display);
      const data = await fetchJsonWithCache<ItemStats>(
        `/api/stats/${encodedName}`,
        { cacheKey, maxAgeMs: ITEM_STATS_TTL_MS, forceRefresh }
      );
      dispatchItemDetail({ stats: data });
    },
    []
  );

  const loadHistory = useCallback(
    async (display: string, range: TimeRange, forceRefresh = false) => {
      const encodedName = encodeURIComponent(display);
      const cacheKey = getItemCacheKeyFor("history", display, range);
      const data = await fetchJsonWithCache<PriceDataPoint[]>(
        `/api/history/${encodedName}?range=${encodeURIComponent(range)}`,
        { cacheKey, maxAgeMs: ITEM_HISTORY_TTL_MS, forceRefresh }
      );
      const historyData = Array.isArray(data) ? data : [];
      dispatchItemDetail({ history: historyData });
      if (range === "1M") {
        setInitialMarketHistory((current) => current ?? [...historyData]);
      }
    },
    []
  );

  const loadListings = useCallback(
    async (
      name: string,
      tier: number | null,
      sort: SortColumn | null = null,
      sortDir: SortDirection = null,
      filter: ListingFilter = "all",
      forceRefresh = false
    ) => {
      const query = new URLSearchParams({ name });
      if (tier !== null) {
        query.set("tier", String(tier));
      }
      if (sort && sortDir) {
        query.set("sort", sort);
        query.set("sort_dir", sortDir);
      }
      if (filter === "id") {
        query.set("unid", "exclude");
      } else if (filter === "unid") {
        query.set("unid", "only");
      }
      const data = await fetchJsonWithCache<{
        items?: Listing[];
        rollGradient?: RollGradient;
        priceModel?: PriceModel | null;
        total_listings?: number;
        total_listings_30d?: number | null;
        total_quantity?: number;
        min_price?: number | null;
        has_more?: boolean;
      }>(
        `/api/listings?${query.toString()}`,
        { forceRefresh }
      );
      const itemListings = (data.items || []).filter(
        (listing) => listing.name === name && (tier === null || listing.tier === tier)
      );
      dispatchItemDetail({
        listings: itemListings,
        apiRollGradient: data.rollGradient ?? null,
        priceModel: data.priceModel ?? null,
        serverTotalListings: data.total_listings ?? itemListings.length,
        serverTotalListings30d: data.total_listings_30d ?? null,
        serverTotalQuantity: data.total_quantity ?? itemListings.reduce((sum, listing) => sum + listing.amount, 0),
        serverMinPrice: data.min_price ?? null,
        hasMore: data.has_more ?? false,
      });
      listingsPageRef.current = 1;
      if (filter === "all") {
        setListingsCache(data.items || []);
      }
    },
    []
  );

  const loadMoreListings = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    trackEvent("item_listings_load_more_clicked", {
      item_name: displayName,
      shown_count: listings.length,
      total_count: serverTotalListings,
    });
    dispatchItemDetail({ isLoadingMore: true });
    try {
      const nextPage = listingsPageRef.current + 1;
      const query = new URLSearchParams({ name: itemName, page: String(nextPage) });
      if (itemTier !== null) {
        query.set("tier", String(itemTier));
      }
      if (sortColumn && sortDirection) {
        query.set("sort", sortColumn);
        query.set("sort_dir", sortDirection);
      }
      if (listingFilter === "id") {
        query.set("unid", "exclude");
      } else if (listingFilter === "unid") {
        query.set("unid", "only");
      }
      const res = await fetch(`/api/listings?${query.toString()}`);
      if (!res.ok) throw new Error("Failed to load more listings");
      const data = await res.json() as {
        items?: Listing[];
        has_more?: boolean;
      };
      const moreListings = (data.items || []).filter(
        (listing: Listing) => listing.name === itemName && (itemTier === null || listing.tier === itemTier)
      );
      dispatchItemDetail((current) => ({
        listings: [...current.listings, ...moreListings],
        hasMore: data.has_more ?? false,
      }));
      listingsPageRef.current = nextPage;
    } catch (error) {
      console.error("Error loading more listings:", error);
    } finally {
      dispatchItemDetail({ isLoadingMore: false });
    }
  }, [
    isLoadingMore,
    hasMore,
    displayName,
    listings.length,
    serverTotalListings,
    itemName,
    itemTier,
    sortColumn,
    sortDirection,
    listingFilter,
  ]);

  const handleSort = useCallback(
    async (column: SortColumn) => {
      let newColumn: SortColumn | null;
      let newDirection: SortDirection;

      if (sortColumn === column) {
        if (sortDirection === "asc") {
          newColumn = column;
          newDirection = "desc";
        } else {
          newColumn = null;
          newDirection = null;
        }
      } else {
        newColumn = column;
        newDirection = "asc";
      }

      trackEvent("item_listings_sorted", {
        item_name: displayName,
        column: newColumn ?? column,
        direction: newDirection ?? "none",
      });
      sortStateRef.current = { column: newColumn, direction: newDirection, filter: listingFilter };
      dispatchItemDetail({
        sortColumn: newColumn,
        sortDirection: newDirection,
        isSortLoading: true,
        listings: [],
      });
      listingsPageRef.current = 1;

      try {
        await loadListings(itemName, itemTier, newColumn, newDirection, listingFilter, true);
      } catch (error) {
        console.error("Error sorting listings:", error);
      } finally {
        dispatchItemDetail({ isSortLoading: false });
      }
    },
    [sortColumn, sortDirection, listingFilter, loadListings, itemName, itemTier, displayName]
  );

  const handleListingFilterChange = useCallback(
    async (filter: ListingFilter) => {
      if (filter === listingFilter) return;
      trackEvent("item_listings_filter_changed", {
        item_name: displayName,
        filter,
      });
      sortStateRef.current = { ...sortStateRef.current, filter };
      dispatchItemDetail({
        listingFilter: filter,
        isSortLoading: true,
        listings: [],
      });
      listingsPageRef.current = 1;

      try {
        await loadListings(
          itemName,
          itemTier,
          sortStateRef.current.column,
          sortStateRef.current.direction,
          filter,
          true
        );
      } catch (error) {
        console.error("Error filtering listings:", error);
      } finally {
        dispatchItemDetail({ isSortLoading: false });
      }
    },
    [listingFilter, displayName, loadListings, itemName, itemTier]
  );

  const cachedStats = readCachedJson<ItemStats>(statsCacheKey, ITEM_STATS_TTL_MS);
  const cachedHistory = readCachedJson<PriceDataPoint[]>(
    historyCacheKeyForRange,
    ITEM_HISTORY_TTL_MS
  );
  const cachedListings = getListingsCache(LISTINGS_CACHE_TTL_MS)?.filter(
    (listing) =>
      listing.name === itemName &&
      (itemTier === null || listing.tier === itemTier)
  );
  // hasCachedData moved inside useEffect to avoid dependency issues

  const resolvedStats = stats ?? cachedStats ?? null;
  const resolvedHistory =
    history.length > 0 && !isHistoryLoading ? history : cachedHistory || history;
  // Use initial history for market details calculations (preserves state from page load)
  const resolvedMarketDetailsHistory = initialMarketHistory ?? resolvedHistory;
  const resolvedListings = useMemo(
    () => (listings.length > 0 ? listings : listingFilter === "all" ? cachedListings || [] : []),
    [cachedListings, listingFilter, listings]
  );
  const minPrice = useMemo(
    () =>
      serverMinPrice !== null && serverMinPrice > 0
        ? serverMinPrice
        : resolvedListings.length > 0
        ? Math.min(...resolvedListings.map((l) => l.listing_price))
        : 0,
    [serverMinPrice, resolvedListings]
  );
  // Calculate volatility index (0-100 scale)
  // Formula: index = min(100, delta_percent * 5)
  // This scales the percentage to an index where:
  // - 0% change = 0 index (most stable)
  // - 20% change = 100 index (most volatile, capped)
  // Use initial history from page load, not the current filtered history
  const volatilityIndex = useMemo(() => {
    const historyForCalculation = resolvedMarketDetailsHistory;
    const validPoints = historyForCalculation.filter(
      (point): point is PriceDataPoint & { min_price: number } =>
        Number.isFinite(point.min_price) &&
        typeof point.min_price === "number" &&
        point.min_price > 0
    );
    if (validPoints.length < 2) return null;
    const sortedByPrice = validPoints.toSorted((a, b) => a.min_price - b.min_price);
    const trimCount = Math.floor(sortedByPrice.length * 0.1);
    const trimmedByPrice =
      sortedByPrice.length - trimCount * 2 >= 2
        ? sortedByPrice.slice(trimCount, sortedByPrice.length - trimCount)
        : sortedByPrice;
    const trimmedByTime = trimmedByPrice.toSorted(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    if (trimmedByTime.length < 2) return null;
    let totalDeltaPercent = 0;
    let deltaCount = 0;
    for (let i = 1; i < trimmedByTime.length; i += 1) {
      const prev = trimmedByTime[i - 1].min_price;
      const curr = trimmedByTime[i].min_price;
      if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0) continue;
      totalDeltaPercent += Math.abs((curr - prev) / prev) * 100;
      deltaCount += 1;
    }
    if (deltaCount === 0) return null;
    const avgDeltaPercent = totalDeltaPercent / deltaCount;
    return Math.min(100, Math.round(avgDeltaPercent * 5));
  }, [resolvedMarketDetailsHistory]);

  useEffect(() => {
    let isActive = true;
    const prevDisplayName = prevDisplayNameRef.current;
    const prevTimeRange = prevTimeRangeRef.current;
    const isSameItem = prevDisplayName === displayName;
    const isRangeChangeOnly = isSameItem && prevTimeRange !== timeRange;

    const cachedStatsNow = readCachedJson<ItemStats>(statsCacheKey, ITEM_STATS_TTL_MS);
    const cachedHistoryNow = readCachedJson<PriceDataPoint[]>(
      historyCacheKeyForRange,
      ITEM_HISTORY_TTL_MS
    );
    const cachedListingsNow = getListingsCache(LISTINGS_CACHE_TTL_MS)?.filter(
      (listing) =>
        listing.name === itemName &&
        (itemTier === null || listing.tier === itemTier)
    );

    if (!isSameItem) {
      dispatchItemDetail({
        isStatsLoading: cachedStatsNow === null,
        isHistoryLoading: cachedHistoryNow === null,
        isListingsLoading: !cachedListingsNow || cachedListingsNow.length === 0,
      });
    } else if (isRangeChangeOnly) {
      dispatchItemDetail({ isHistoryLoading: cachedHistoryNow === null });
    }

    const timeoutId = window.setTimeout(() => {
      const run = async () => {
        if (!isActive) return;

        const errors: string[] = [];

        if (isRangeChangeOnly) {
          try {
            await withTimeout(loadHistory(displayName, timeRange), "History");
          } catch (error) {
            console.error("Error loading history:", error);
            errors.push("history");
          } finally {
            if (isActive) dispatchItemDetail({ isHistoryLoading: false });
          }
        } else {
          const statsPromise = withTimeout(loadStats(displayName), "Stats")
            .catch((error) => {
              console.error("Error loading stats:", error);
              errors.push("stats");
            })
            .finally(() => {
              if (isActive) dispatchItemDetail({ isStatsLoading: false });
            });

          const historyPromise = withTimeout(loadHistory(displayName, timeRange), "History")
            .catch((error) => {
              console.error("Error loading history:", error);
              errors.push("history");
            })
            .finally(() => {
              if (isActive) dispatchItemDetail({ isHistoryLoading: false });
            });

          const listingsPromise = withTimeout(
            loadListings(
              itemName,
              itemTier,
              sortStateRef.current.column,
              sortStateRef.current.direction,
              sortStateRef.current.filter
            ),
            "Listings"
          )
            .catch((error) => {
              console.error("Error loading listings:", error);
              errors.push("listings");
            })
            .finally(() => {
              if (isActive) dispatchItemDetail({ isListingsLoading: false });
            });

          await Promise.allSettled([statsPromise, historyPromise, listingsPromise]);
        }

        if (!isActive) return;
        if (errors.length > 0) {
          dispatchItemDetail({ loadError: "Some item data could not be loaded." });
        }
      };
      void run();
    }, 0);

    prevDisplayNameRef.current = displayName;
    prevTimeRangeRef.current = timeRange;
    return () => {
      isActive = false;
      window.clearTimeout(timeoutId);
    };
  }, [
    displayName,
    historyCacheKeyForRange,
    itemName,
    itemTier,
    loadHistory,
    loadListings,
    loadStats,
    statsCacheKey,
    timeRange,
  ]);

  const detectedItemType = useMemo(
    () => detectItemType(officialData, resolvedListings[0] ?? { item_type: itemType, name: itemName }),
    [itemName, itemType, officialData, resolvedListings]
  );
  const listingCategory = resolvedListings[0] ? getItemCategory(resolvedListings[0]) : undefined;
  const statsCategory = useMemo(() => {
    if (!resolvedStats?.type && !detectedItemType) return null;
    const itemType =
      detectedItemType === "gear"
        ? "GearItem"
        : detectedItemType === "crafting-material"
          ? "MaterialItem"
          : detectedItemType === "crafting-ingredient"
            ? "IngredientItem"
            : null;
    return getItemCategory({
      name: itemName,
      type: resolvedStats?.type ?? "",
      item_type: itemType,
    });
  }, [detectedItemType, itemName, resolvedStats?.type]);
  const resolvedCategory = useMemo(() => {
    if (listingCategory && listingCategory !== "other") {
      return listingCategory;
    }

    if (statsCategory && statsCategory !== "other") {
      return statsCategory;
    }

    if (detectedItemType === "gear") {
      const officialType = officialData?.type?.toLowerCase();
      if (officialType === "armour") return "equipment-armor";
      if (officialType === "accessory") return "equipment-accessory";
      if (officialType === "weapon") return "equipment-weapon";
    }

    switch (detectedItemType) {
      case "crafting-material":
        return "crafting-material";
      case "crafting-ingredient":
        return "crafting-ingredient";
      case "gathering-tool":
        return "gathering-tool";
      case "ward":
        return "ward";
      case "charm":
        return "charm";
      case "mount":
        return "mount";
      case "emerald-pouch":
        return "emerald-pouch";
      case "currency":
        return "currency";
      case "tome":
        return "tome";
      case "enhancer":
        return "enhancer";
      case "key":
        return "key";
      default:
        return listingCategory ?? null;
    }
  }, [detectedItemType, listingCategory, officialData?.type, statsCategory]);
  const isRollCategory = Boolean(resolvedCategory && isRollBearingCategory(resolvedCategory));
  // Use pre-computed rollGradient from API (calculated server-side from all historical data)
  const rollGradient = isRollCategory ? apiRollGradient : null;
  const getSuggestedListingPrice = useCallback(
    (listing: Listing) => {
      if (priceModel) {
        const prediction = predictPrice(priceModel, listing);
        if (prediction) return prediction.predictedPrice;
      }
      if (listing.unidentified === true) return null;
      if (listing.shiny_stat) return null;
      if (!rollGradient) return null;
      const roll = getListingRollPercent(listing);
      if (roll === null) return null;
      const predicted = Math.exp(rollGradient.intercept + rollGradient.slope * roll);
      if (!Number.isFinite(predicted) || predicted <= 0) return null;
      return Math.round(predicted);
    },
    [priceModel, rollGradient]
  );
  const getListingContributions = useCallback(
    (listing: Listing) => {
      if (!priceModel) return null;
      const prediction = predictPrice(priceModel, listing);
      return prediction?.contributions ?? null;
    },
    [priceModel]
  );
  const getListingBaselinePrice = useCallback(
    (listing: Listing) => {
      if (!priceModel) return null;
      const prediction = predictPrice(priceModel, listing);
      return prediction?.baselinePrice ?? null;
    },
    [priceModel]
  );
  const getListingRerollAdjustment = useCallback(
    (listing: Listing) => {
      if (!priceModel) return null;
      const prediction = predictPrice(priceModel, listing);
      return prediction?.rerollAdjustment ?? null;
    },
    [priceModel]
  );
  const getListingShinyAdjustment = useCallback(
    (listing: Listing) => {
      if (!priceModel) return null;
      const prediction = predictPrice(priceModel, listing);
      return prediction?.shinyAdjustment ?? null;
    },
    [priceModel]
  );

  // Use scatter sample from server (same data the regression line was fit on)
  const rollScatterData = useMemo(() => {
    if (!isRollCategory) return [];
    return rollGradient?.scatter ?? [];
  }, [isRollCategory, rollGradient]);
  const rollScatterInliers = useMemo(
    () => rollScatterData.filter((row) => !row.isOutlier),
    [rollScatterData]
  );
  const rollScatterOutliers = useMemo(
    () => rollScatterData.filter((row) => row.isOutlier),
    [rollScatterData]
  );
  const rollRegressionLine = useMemo(() => {
    if (!rollGradient || rollScatterData.length === 0) return [];
    const minRoll = Math.min(...rollScatterData.map((row) => row.roll));
    const maxRoll = Math.max(...rollScatterData.map((row) => row.roll));
    if (!Number.isFinite(minRoll) || !Number.isFinite(maxRoll)) return [];
    const points: Array<{ roll: number; price: number }> = [];
    const steps = 24;
    for (let i = 0; i <= steps; i += 1) {
      const roll = minRoll + (maxRoll - minRoll) * (i / steps);
      const price = Math.exp(rollGradient.intercept + rollGradient.slope * roll);
      if (Number.isFinite(price) && price > 0) {
        points.push({ roll, price });
      }
    }
    return points;
  }, [rollGradient, rollScatterData]);
  const chartSeriesKeys = useMemo(
    (): Array<
      | "min_price"
      | "max_price"
      | "average_mid_80_percent_price"
      | "average_p50_ema_price"
      | "unidentified_average_mid_80_percent_price"
      | "unidentified_average_p50_ema_price"
    > => {
      const baseSeries = [
        "min_price",
        "max_price",
        "average_mid_80_percent_price",
        "average_p50_ema_price",
      ] as const;
      if (!isRollCategory) {
        return [...baseSeries];
      }
      return [
        ...baseSeries,
        "unidentified_average_mid_80_percent_price",
        "unidentified_average_p50_ema_price",
      ];
    },
    [isRollCategory]
  );

  const totalQuantity = serverTotalQuantity > 0
    ? serverTotalQuantity
    : resolvedListings.reduce((sum, listing) => sum + listing.amount, 0);
  const totalListingCount = serverTotalListings > 0
    ? serverTotalListings
    : resolvedListings.length;
  const totalListingCount30d = serverTotalListings30d;

  const statsRangeLabel = "30d";
  const latestAvg80 = useMemo(() => {
    if (resolvedMarketDetailsHistory.length === 0) return null;
    const latestPoint = resolvedMarketDetailsHistory.find(
      (point) => typeof point.average_mid_80_percent_price === "number"
    );
    return typeof latestPoint?.average_mid_80_percent_price === "number"
      ? latestPoint.average_mid_80_percent_price
      : null;
  }, [resolvedMarketDetailsHistory]);
  const latestUnidAvg = useMemo(() => {
    if (resolvedMarketDetailsHistory.length === 0) return null;
    const latestPoint = resolvedMarketDetailsHistory.find(
      (point) => typeof point.unidentified_average_mid_80_percent_price === "number"
    );
    return typeof latestPoint?.unidentified_average_mid_80_percent_price === "number"
      ? latestPoint.unidentified_average_mid_80_percent_price
      : null;
  }, [resolvedMarketDetailsHistory]);
  const latestMedian = useMemo(() => {
    if (resolvedMarketDetailsHistory.length === 0) return null;
    const latestPoint = resolvedMarketDetailsHistory.find(
      (point) =>
        typeof point.p50_price === "number" ||
        typeof point.average_p50_ema_price === "number"
    );
    if (typeof latestPoint?.p50_price === "number") {
      return latestPoint.p50_price;
    }
    return typeof latestPoint?.average_p50_ema_price === "number"
      ? latestPoint.average_p50_ema_price
      : null;
  }, [resolvedMarketDetailsHistory]);
  const avg80ThirtyDayBase = useMemo(
    () => getPriceSeriesAverage(resolvedMarketDetailsHistory, "average_mid_80_percent_price"),
    [resolvedMarketDetailsHistory]
  );
  const unidAvgThirtyDayBase = useMemo(
    () => getPriceSeriesAverage(resolvedMarketDetailsHistory, "unidentified_average_mid_80_percent_price"),
    [resolvedMarketDetailsHistory]
  );
  const medianThirtyDayBase = useMemo(
    () => getPriceSeriesAverage(resolvedMarketDetailsHistory, "p50_price"),
    [resolvedMarketDetailsHistory]
  );
  const avg80DiffPercent =
    typeof avg80ThirtyDayBase === "number" &&
    avg80ThirtyDayBase > 0 &&
    typeof latestAvg80 === "number" &&
    latestAvg80 > 0
      ? ((latestAvg80 - avg80ThirtyDayBase) / avg80ThirtyDayBase) * 100
      : null;
  const unidAvgDiffPercent =
    typeof unidAvgThirtyDayBase === "number" &&
    unidAvgThirtyDayBase > 0 &&
    typeof latestUnidAvg === "number" &&
    latestUnidAvg > 0
      ? ((latestUnidAvg - unidAvgThirtyDayBase) / unidAvgThirtyDayBase) * 100
      : null;
  const medianDiffPercent =
    typeof medianThirtyDayBase === "number" &&
    medianThirtyDayBase > 0 &&
    typeof latestMedian === "number" &&
    latestMedian > 0
      ? ((latestMedian - medianThirtyDayBase) / medianThirtyDayBase) * 100
      : null;
  const secondaryPriceLabel = isRollCategory ? "Unid Avg" : "Median";
  const latestSecondaryPrice = isRollCategory ? latestUnidAvg : latestMedian;
  const secondaryDiffPercent = isRollCategory ? unidAvgDiffPercent : medianDiffPercent;
  return {
    loadError,
    resolvedListings,
    latestAvg80,
    latestUnidAvg,
    latestSecondaryPrice,
    avg80DiffPercent,
    unidAvgDiffPercent,
    secondaryPriceLabel,
    secondaryDiffPercent,
    minPrice,
    statsRangeLabel,
    isHistoryLoading,
    isListingsLoading,
    resolvedHistory,
    timeRange,
    setTimeRange: (nextTimeRange: TimeRange) => {
      trackEvent("item_chart_range_changed", {
        item_name: displayName,
        range: nextTimeRange,
      });
      dispatchItemDetail({ timeRange: nextTimeRange, loadError: null });
    },
    chartSeriesKeys,
    serverHeader,
    serverItemDetails,
    wikiSummary,
    resolvedCategory,
    isRollCategory,
    isStatsLoading,
    resolvedStats,
    rollGradient,
    priceModel,
    volatilityIndex,
    rollScatterData,
    rollScatterInliers,
    rollScatterOutliers,
    rollRegressionLine,
    totalListingCount,
    totalListingCount30d,
    officialData,
    hasMore,
    isLoadingMore,
    isSortLoading,
    getSuggestedListingPrice,
    getListingContributions,
    getListingBaselinePrice,
    getListingRerollAdjustment,
    getListingShinyAdjustment,
    totalQuantity,
    loadMoreListings,
    sortColumn,
    sortDirection,
    handleSort,
    listingFilter,
    handleListingFilterChange,
    serverListingCount,
  };
}
