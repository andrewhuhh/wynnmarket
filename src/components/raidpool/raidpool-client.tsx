"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PoolPageLayout } from "@/components/pool/pool-page-layout";
import { PoolContentSkeleton } from "@/components/pool/pool-content-skeleton";
import { PoolWeekControls } from "@/components/pool/pool-week-controls";
import { RaidpoolGambits } from "@/components/raidpool/raidpool-gambits";
import { RaidpoolRegionCardView } from "@/components/raidpool/raidpool-region-card";
import { RaidpoolRegionNav } from "@/components/raidpool/raidpool-region-nav";
import { fetchJsonWithCache, prefetchJson, readCachedJson, writeCachedJson } from "@/lib/client-cache";
import { normalizeRaidpoolData, type RaidpoolData } from "@/lib/pool-data";
import {
  getCurrentWeekRefFromRegions,
  isSameWeek,
  type WeekReference,
} from "@/lib/pool-week";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const RAIDPOOL_CACHE_TTL_MS = 5 * 60 * 1000;
const RAIDPOOL_CACHE_KEY = "raidpool:weekly";

interface RaidpoolClientProps {
  initialData?: RaidpoolData | null;
}

interface RaidpoolViewState {
  data: RaidpoolData | null;
  isContentLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  currentWeekRef: WeekReference | null;
}

function resolveInitialState(initialData?: RaidpoolData | null) {
  const normalizedInitial = normalizeRaidpoolData(initialData);
  if (normalizedInitial) {
    return { data: normalizedInitial, hasData: true };
  }

  const cached = readCachedJson<Partial<RaidpoolData>>(RAIDPOOL_CACHE_KEY, RAIDPOOL_CACHE_TTL_MS);
  const normalizedCached = normalizeRaidpoolData(cached);
  if (normalizedCached) {
    return { data: normalizedCached, hasData: true };
  }

  return { data: null, hasData: false };
}

function getRaidpoolCacheKeys(selectedYear: number | null, selectedWeek: number | null) {
  const isCurrentSelection = selectedYear === null || selectedWeek === null;
  const cacheKey = isCurrentSelection
    ? RAIDPOOL_CACHE_KEY
    : `raidpool:${selectedYear}:${selectedWeek}`;
  const requestUrl = isCurrentSelection
    ? "/api/raidpool"
    : `/api/raidpool?year=${selectedYear}&week=${selectedWeek}`;

  return { isCurrentSelection, cacheKey, requestUrl };
}

export function RaidpoolClient({ initialData = null }: RaidpoolClientProps) {
  const initialState = useMemo(() => resolveInitialState(initialData), [initialData]);
  const skipInitialFetchRef = useRef(Boolean(initialData));
  const dataRef = useRef<RaidpoolData | null>(initialState.data);

  const [viewState, setViewState] = useState<RaidpoolViewState>({
    data: initialState.data,
    isContentLoading: !initialState.hasData,
    isRefreshing: false,
    error: null,
    currentWeekRef: getCurrentWeekRefFromRegions(initialState.data?.regions ?? []),
  });
  const { data, isContentLoading, isRefreshing, error, currentWeekRef } = viewState;
  const regions = data?.regions;
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-event-handler -- Initial server data is mirrored into the client cache when the prop changes.
    const normalizedInitial = normalizeRaidpoolData(initialData);
    if (normalizedInitial) {
      writeCachedJson(RAIDPOOL_CACHE_KEY, normalizedInitial);
    }
  }, [initialData]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    let active = true;
    const { isCurrentSelection, cacheKey, requestUrl } = getRaidpoolCacheKeys(
      selectedYear,
      selectedWeek
    );

    if (skipInitialFetchRef.current && isCurrentSelection) {
      skipInitialFetchRef.current = false;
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
        const response = await fetchJsonWithCache<Partial<RaidpoolData>>(requestUrl, {
          cacheKey,
          maxAgeMs: RAIDPOOL_CACHE_TTL_MS,
        });
        if (!active) return;
        const normalized = normalizeRaidpoolData(response);
        if (!normalized) {
          setViewState((current) => ({
            ...current,
            error: "Failed to load raidpool data. Please try again.",
          }));
          return;
        }
        setViewState((current) => ({
          ...current,
          data: normalized,
          currentWeekRef:
            isCurrentSelection && normalized.regions.length > 0
              ? {
                  year: normalized.regions[0].year,
                  week: normalized.regions[0].week,
                }
              : current.currentWeekRef,
        }));
      } catch {
        if (!active) return;
        setViewState((current) => ({
          ...current,
          error: "Failed to load raidpool data. Please try again.",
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
  }, [selectedWeek, selectedYear]);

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

    if (data && data.regions.length > 0) {
      return {
        year: data.regions[0].year,
        week: data.regions[0].week,
      };
    }

    return currentWeekRef;
  }, [currentWeekRef, data, selectedWeekRef]);

  const weekLabel = useMemo(() => {
    if (!displayedWeekRef) return null;
    return `Week ${displayedWeekRef.week}, ${displayedWeekRef.year}`;
  }, [displayedWeekRef]);

  const isCurrentView = isSameWeek(displayedWeekRef, currentWeekRef) || selectedWeekRef === null;

  const regionNavItems = useMemo(() => {
    if (!regions) return [];
    return regions.map((region) => ({
      region: region.region,
      itemCount: (region.groups ?? []).reduce((total, group) => total + group.items.length, 0),
    }));
  }, [regions]);

  function prefetchWeek(reference: WeekReference) {
    if (isSameWeek(reference, currentWeekRef)) {
      prefetchJson("/api/raidpool", { cacheKey: RAIDPOOL_CACHE_KEY, maxAgeMs: RAIDPOOL_CACHE_TTL_MS });
      return;
    }

    prefetchJson(`/api/raidpool?year=${reference.year}&week=${reference.week}`, {
      cacheKey: `raidpool:${reference.year}:${reference.week}`,
      maxAgeMs: RAIDPOOL_CACHE_TTL_MS,
    });
  }

  function goToWeek(reference: WeekReference) {
    trackEvent("pool_week_changed", {
      pool: "raid",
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
        trackEvent("pool_current_week_clicked", { pool: "raid" });
        setSelectedYear(null);
        setSelectedWeek(null);
      }}
      onPrefetchWeek={prefetchWeek}
    />
  );
  const regionNav =
    !isContentLoading && !error && data && data.regions.length > 0 ? (
      <RaidpoolRegionNav regions={regionNavItems} pool="raid" className="xl:hidden" />
    ) : null;

  const gambits =
    !isContentLoading && data?.gambits?.gambits && data.gambits.gambits.length > 0 ? (
      <RaidpoolGambits gambits={data.gambits.gambits} isRefreshing={isRefreshing} />
    ) : null;

  return (
    <PoolPageLayout
      title="Raid Pools"
      subtitle="Current raid loot rotations."
      wideContent
      sidebar={
        <div className="h-fit space-y-5">
          {weekControls}
          {regionNav ? (
            <RaidpoolRegionNav regions={regionNavItems} pool="raid" variant="sidebar" />
          ) : null}
        </div>
      }
    >
      <div className="mb-6 space-y-3">
        <div className="space-y-3 xl:hidden">
          {weekControls}
        </div>
        {gambits}
      </div>
      {isContentLoading ? (
        <PoolContentSkeleton />
      ) : error ? (
        <p className="text-sm text-muted-foreground">{error}</p>
      ) : (
        <div className="space-y-6">
          {!data || data.regions.length === 0 ? (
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
                {data.regions.map((region) => (
                  <RaidpoolRegionCardView
                    key={region.region}
                    region={region}
                    isRefreshing={isRefreshing}
                    compact
                    itemColumns="single"
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </PoolPageLayout>
  );
}
