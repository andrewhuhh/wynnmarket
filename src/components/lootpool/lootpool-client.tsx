"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PoolPageLayout } from "@/components/pool/pool-page-layout";
import { PoolContentSkeleton } from "@/components/pool/pool-content-skeleton";
import { PoolRegionNav } from "@/components/pool/pool-region-nav";
import { PoolWeekControls } from "@/components/pool/pool-week-controls";
import { LootpoolRegionCardView } from "@/components/lootpool/lootpool-region-card";
import { fetchJsonWithCache, prefetchJson, readCachedJson, writeCachedJson } from "@/lib/client-cache";
import {
  normalizeLootpoolData,
  type LootpoolData,
  type LootpoolRegionCard,
} from "@/lib/pool-data";
import {
  getCurrentWeekRefFromRegions,
  isSameWeek,
  type WeekReference,
} from "@/lib/pool-week";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const LOOTPOOL_CACHE_TTL_MS = 5 * 60 * 1000;
const LOOTPOOL_CACHE_KEY = "lootpool:weekly";
const LOOTPOOL_PRICES_CACHE_KEY = "lootpool:prices:weekly";

interface RegionCardData extends LootpoolRegionCard {
  avgMythicValue: number | null;
}

interface LootpoolClientProps {
  initialData?: LootpoolData | null;
}

interface LootpoolViewState {
  data: LootpoolData | null;
  isContentLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  currentWeekRef: WeekReference | null;
}

function resolveInitialState(initialData?: LootpoolData | null) {
  const normalizedInitial = normalizeLootpoolData(initialData);
  if (normalizedInitial) {
    return { data: normalizedInitial, hasData: true };
  }

  const cached = readCachedJson<Partial<LootpoolData>>(LOOTPOOL_CACHE_KEY, LOOTPOOL_CACHE_TTL_MS);
  if (cached) {
    const cachedPrices = readCachedJson<LootpoolData["prices"]>(
      LOOTPOOL_PRICES_CACHE_KEY,
      LOOTPOOL_CACHE_TTL_MS
    );
    const normalizedCached = normalizeLootpoolData({
      ...cached,
      prices: cachedPrices ?? cached.prices,
    });
    if (normalizedCached) {
      return { data: normalizedCached, hasData: true };
    }
  }

  return { data: null, hasData: false };
}

function buildRegionData(response: LootpoolData): RegionCardData[] {
  const priceMap = response.prices ?? {};

  return response.regions
    .map((region) => {
      const mythicGroup = (region.groups ?? []).find((group) => group.group === "Mythic");
      const prices = (mythicGroup?.items ?? [])
        .filter((item) => !item.shiny)
        .map((item) => {
          const priceKey = item.priceKey ?? item.name;
          const price = priceMap[priceKey];
          return price?.unidMedian ?? price?.unidAvg ?? null;
        })
        .filter((price): price is number => price !== null);

      const avgMythicValue =
        prices.length > 0
          ? Math.round(prices.reduce((sum, value) => sum + value, 0) / prices.length)
          : null;

      return {
        ...region,
        avgMythicValue,
      };
    })
    .sort((a, b) => {
      const aValue = a.avgMythicValue ?? -1;
      const bValue = b.avgMythicValue ?? -1;
      return bValue - aValue;
    });
}

function getLootpoolCacheKeys(selectedYear: number | null, selectedWeek: number | null) {
  const isCurrentSelection = selectedYear === null || selectedWeek === null;
  const dataCacheKey = isCurrentSelection
    ? LOOTPOOL_CACHE_KEY
    : `lootpool:${selectedYear}:${selectedWeek}`;
  const pricesCacheKey = isCurrentSelection
    ? LOOTPOOL_PRICES_CACHE_KEY
    : `lootpool:prices:${selectedYear}:${selectedWeek}`;
  const dataUrl = isCurrentSelection ? "/api/lootpool" : `/api/lootpool?year=${selectedYear}&week=${selectedWeek}`;
  const pricesUrl = isCurrentSelection
    ? "/api/lootpool/prices"
    : `/api/lootpool/prices?year=${selectedYear}&week=${selectedWeek}`;

  return { isCurrentSelection, dataCacheKey, pricesCacheKey, dataUrl, pricesUrl };
}

export function LootpoolClient({ initialData = null }: LootpoolClientProps) {
  const initialState = useMemo(() => resolveInitialState(initialData), [initialData]);
  const skipInitialFetchRef = useRef(Boolean(initialData));
  const dataRef = useRef<LootpoolData | null>(initialState.data);

  const [viewState, setViewState] = useState<LootpoolViewState>({
    data: initialState.data,
    isContentLoading: !initialState.hasData,
    isRefreshing: false,
    error: null,
    currentWeekRef: getCurrentWeekRefFromRegions(initialState.data?.regions ?? []),
  });
  const { data, isContentLoading, isRefreshing, error, currentWeekRef } = viewState;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-event-handler -- Initial server data is mirrored into the client cache when the prop changes.
    const normalizedInitial = normalizeLootpoolData(initialData);
    if (normalizedInitial) {
      writeCachedJson(LOOTPOOL_CACHE_KEY, { regions: normalizedInitial.regions });
      writeCachedJson(LOOTPOOL_PRICES_CACHE_KEY, normalizedInitial.prices);
    }
  }, [initialData]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    let active = true;
    const { isCurrentSelection, dataCacheKey, pricesCacheKey, dataUrl, pricesUrl } =
      getLootpoolCacheKeys(selectedYear, selectedWeek);

    if (skipInitialFetchRef.current && isCurrentSelection) {
      skipInitialFetchRef.current = false;
      if (Object.keys(initialState.data?.prices ?? {}).length === 0) {
        void fetchJsonWithCache<{ prices: LootpoolData["prices"] }>(pricesUrl, {
          cacheKey: pricesCacheKey,
          maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
        }).then((response) => {
          if (!active) return;
          setViewState((current) => {
            if (!current.data) return current;
            return {
              ...current,
              data: normalizeLootpoolData({ ...current.data, prices: response.prices }),
            };
          });
        });
      }
      return () => {
        active = false;
      };
    }

    const load = async () => {
      const needsSkeleton = !dataRef.current;

      setViewState((current) => ({
        ...current,
        isContentLoading: needsSkeleton,
        isRefreshing: !needsSkeleton,
        error: null,
      }));

      try {
        const [poolResponse, pricesResponse] = await Promise.all([
          fetchJsonWithCache<Partial<LootpoolData>>(dataUrl, {
            cacheKey: dataCacheKey,
            maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
          }),
          fetchJsonWithCache<{ prices?: LootpoolData["prices"] }>(pricesUrl, {
            cacheKey: pricesCacheKey,
            maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
          }),
        ]);

        if (!active) return;

        const merged = normalizeLootpoolData({
          regions: poolResponse.regions,
          prices: pricesResponse.prices ?? poolResponse.prices,
        });
        if (!merged) {
          setViewState((current) => ({
            ...current,
            error: "Failed to load lootpool data. Please try again.",
          }));
          return;
        }

        writeCachedJson(dataCacheKey, { regions: merged.regions });
        writeCachedJson(pricesCacheKey, merged.prices);
        setViewState((current) => ({
          ...current,
          data: merged,
          currentWeekRef:
            isCurrentSelection && merged.regions.length > 0
              ? {
                  year: merged.regions[0].year,
                  week: merged.regions[0].week,
                }
              : current.currentWeekRef,
        }));
      } catch {
        if (!active) return;
        setViewState((current) => ({
          ...current,
          error: "Failed to load lootpool data. Please try again.",
        }));
      } finally {
        if (active) {
          setViewState((current) => ({
            ...current,
            isContentLoading: false,
            isRefreshing: false,
          }));
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [initialState.data?.prices, selectedWeek, selectedYear]);

  const regions = useMemo(() => {
    if (!data) return [];
    return buildRegionData(data);
  }, [data]);

  const regionNavItems = useMemo(() => {
    return regions.map((region) => ({
      region: region.region,
      itemCount: (region.groups ?? []).reduce((total, group) => total + group.items.length, 0),
    }));
  }, [regions]);

  const selectedWeekRef = useMemo<WeekReference | null>(() => {
    if (selectedYear === null || selectedWeek === null) {
      return null;
    }

    return { year: selectedYear, week: selectedWeek };
  }, [selectedWeek, selectedYear]);

  const displayedWeekRef = useMemo<WeekReference | null>(() => {
    if (selectedWeekRef) {
      return selectedWeekRef;
    }

    if (regions.length > 0) {
      return {
        year: regions[0].year,
        week: regions[0].week,
      };
    }

    return currentWeekRef;
  }, [currentWeekRef, regions, selectedWeekRef]);

  const weekLabel = useMemo(() => {
    if (!displayedWeekRef) return null;
    return `Week ${displayedWeekRef.week}, ${displayedWeekRef.year}`;
  }, [displayedWeekRef]);

  const isCurrentView = isSameWeek(displayedWeekRef, currentWeekRef) || selectedWeekRef === null;

  function prefetchWeek(reference: WeekReference) {
    if (isSameWeek(reference, currentWeekRef)) {
      prefetchJson("/api/lootpool", { cacheKey: LOOTPOOL_CACHE_KEY, maxAgeMs: LOOTPOOL_CACHE_TTL_MS });
      prefetchJson("/api/lootpool/prices", {
        cacheKey: LOOTPOOL_PRICES_CACHE_KEY,
        maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
      });
      return;
    }

    prefetchJson(`/api/lootpool?year=${reference.year}&week=${reference.week}`, {
      cacheKey: `lootpool:${reference.year}:${reference.week}`,
      maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
    });
    prefetchJson(`/api/lootpool/prices?year=${reference.year}&week=${reference.week}`, {
      cacheKey: `lootpool:prices:${reference.year}:${reference.week}`,
      maxAgeMs: LOOTPOOL_CACHE_TTL_MS,
    });
  }

  function goToWeek(reference: WeekReference) {
    trackEvent("pool_week_changed", {
      pool: "loot",
      year: reference.year,
      week: reference.week,
      is_current: isSameWeek(reference, currentWeekRef),
    });
    if (isSameWeek(reference, currentWeekRef)) {
      setSelectedYear(null);
      setSelectedWeek(null);
      return;
    }

    setSelectedYear(reference.year);
    setSelectedWeek(reference.week);
  }

  const weekControls = (
    <PoolWeekControls
      weekLabel={weekLabel}
      isRefreshing={isRefreshing}
      displayedWeekRef={displayedWeekRef}
      isCurrentView={isCurrentView}
      selectedWeekRef={selectedWeekRef}
      onGoToWeek={goToWeek}
      onGoToCurrent={() => {
        trackEvent("pool_current_week_clicked", { pool: "loot" });
        setSelectedYear(null);
        setSelectedWeek(null);
      }}
      onPrefetchWeek={prefetchWeek}
    />
  );
  const regionNav =
    !isContentLoading && !error && regions.length > 0 ? (
      <PoolRegionNav
        regions={regionNavItems}
        ariaLabel="Loot run regions"
        pool="loot"
        className="xl:hidden"
      />
    ) : null;

  return (
    <PoolPageLayout
      title="Loot Run Pools"
      subtitle="Current loot run rotations."
      wideContent
      sidebar={
        <div className="h-fit space-y-5">
          {weekControls}
          {regionNav ? (
            <PoolRegionNav
              regions={regionNavItems}
              ariaLabel="Loot run regions"
              pool="loot"
              variant="sidebar"
            />
          ) : null}
        </div>
      }
    >
      <div className="mb-6 xl:hidden">
        <div className="space-y-3">
          {weekControls}
        </div>
      </div>
      {isContentLoading ? (
        <PoolContentSkeleton />
      ) : error ? (
        <p className="text-sm text-muted-foreground">{error}</p>
      ) : regions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data available for this week.</p>
      ) : (
        <>
          {regionNav}
          <div
            className={cn(
              "grid gap-4",
              "grid-cols-1 items-start xl:grid-cols-2 2xl:grid-cols-3"
            )}
          >
            {regions.map((region) => (
              <LootpoolRegionCardView
                key={region.region}
                region={region}
                prices={data?.prices ?? {}}
                avgMythicValue={region.avgMythicValue}
                isRefreshing={isRefreshing}
                compact
                itemColumns="single"
              />
            ))}
          </div>
        </>
      )}
    </PoolPageLayout>
  );
}
