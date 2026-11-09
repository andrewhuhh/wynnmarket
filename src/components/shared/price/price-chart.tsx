"use client";

import { useMemo, useState } from "react";
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- PriceChart is the chart boundary; moving Recharts behind next/dynamic requires a dedicated chart module split.
import {
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  ComposedChart,
  ReferenceLine,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrency } from "@/lib/currency";
import { formatPriceWithCurrency } from "@/lib/currency-utils";
import { cn } from "@/lib/utils";
import { UnidIcon } from "@/components/shared/unid-icon";

interface PriceDataPoint {
  timestamp: string;
  avg_price?: number;
  average_mid_80_percent_price?: number;
  average_p50_ema_price?: number;
  min_price?: number;
  max_price?: number;
  listing_count?: number;
  p50_price?: number;
  unidentified_average_mid_80_percent_price?: number;
  unidentified_average_p50_ema_price?: number;
  unidentified_average_price?: number;
  unidentified_p50_price?: number;
  [key: string]: string | number | undefined;
}

interface PriceChartProps {
  data: PriceDataPoint[];
  timeRange?: TimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
  isLoading?: boolean;
  avg80Label?: string;
  avg80ShortLabel?: string;
  seriesKeys?: string[];
  persistentSeriesKeys?: string[];
  pairedSeriesKeys?: Record<string, string[]>;
  defaultVisibleSeries?: string[];
  referenceValues?: ReferenceValue[];
  showAxisLabels?: boolean;
}

interface ReferenceValue {
  key: string;
  value: number;
  label: string;
  color: string;
}

export type TimeRange = "1D" | "1W" | "1M" | "3M";

const TIME_RANGES: TimeRange[] = ["1D", "1W", "1M", "3M"];

const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  "1D": "Day",
  "1W": "Week",
  "1M": "30d",
  "3M": "3mo",
};

function filterDataByRange(data: PriceDataPoint[], range: TimeRange): PriceDataPoint[] {
  if (data.length === 0) return data;

  const now = new Date();
  const cutoff = new Date();

  switch (range) {
    case "1D":
      cutoff.setDate(now.getDate() - 1);
      break;
    case "1W":
      cutoff.setDate(now.getDate() - 7);
      break;
    case "1M":
      cutoff.setMonth(now.getMonth() - 1);
      break;
    case "3M":
      cutoff.setMonth(now.getMonth() - 3);
      break;
  }

  return data.filter((d) => new Date(d.timestamp) >= cutoff);
}

function formatChartTime(timestamp: string, range: TimeRange): string {
  const date = new Date(timestamp);
  if (range === "1D") {
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  if (range === "1W") {
    return date.toLocaleString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

// Compact axis label derived from the pre-formatted `time` string
// (e.g. "Jul 6, 3:00 PM" → "3:00 PM" on 1D, "Jul 6" otherwise)
function formatAxisTick(value: string, range: TimeRange): string {
  const [datePart, timePart] = value.split(", ");
  if (range === "1D") return timePart ?? datePart;
  return datePart;
}

type SeriesKey = string;
const VOLUME_SERIES_KEY = "listing_count";
const VOLUME_MAX_HEIGHT_RATIO = 0.5;
const DEFAULT_VISIBLE_SERIES_PRIORITY = [
  "average_mid_80_percent_price",
  "avg_price",
  "average_price",
];
const DEFAULT_HIDDEN_SERIES = new Set([
  "average_p50_ema_price",
  "highest_price",
  "lowest_price",
  "max_price",
  "min_price",
  "p50_price",
  "unidentified_average_mid_80_percent_price",
  "unidentified_average_p50_ema_price",
  "unidentified_average_price",
  "unidentified_p50_price",
]);

// Fields to exclude from being treated as chartable series
const EXCLUDED_FIELDS = new Set([
  "timestamp",
  "time",
  "listing_count",
  "date",
  "day",
  "bucket_start",
  "bucket_start_date",
]);

// Generate a label from a field name
function formatFieldLabel(fieldName: string): string {
  // Handle known fields with specific labels
  const knownLabels: Record<string, string> = {
    avg_price: "Avg",
    min_price: "Low",
    max_price: "High",
    average_mid_80_percent_price: "Avg",
    average_price: "Avg",
    lowest_price: "Low",
    highest_price: "High",
    p50_price: "Median",
    average_p50_ema_price: "7d Median",
    unidentified_average_price: "Unid Raw Avg",
    unidentified_average_mid_80_percent_price: "Unid Avg",
    unidentified_p50_price: "Unid Median",
    unidentified_average_p50_ema_price: "Unid 7d Median",
  };

  if (knownLabels[fieldName]) {
    return knownLabels[fieldName];
  }

  // Format unknown fields: convert snake_case to Title Case
  return fieldName
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

// Generate a color for a series based on its field name
function getSeriesColor(fieldName: string, index: number): string {
  const knownColors: Record<string, string> = {
    avg_price: "hsl(142.1 76.2% 36.3%)",
    average_mid_80_percent_price: "hsl(142.1 76.2% 36.3%)",
    average_price: "hsl(142.1 76.2% 36.3%)",
    min_price: "hsl(28 80% 52%)",
    lowest_price: "hsl(28 80% 52%)",
    max_price: "hsl(0 72% 51%)",
    highest_price: "hsl(0 72% 51%)",
    p50_price: "hsl(204 94% 46%)",
    average_p50_ema_price: "hsl(142.1 76.2% 36.3%)",
    unidentified_average_mid_80_percent_price: "hsl(280 70% 50%)",
    unidentified_p50_price: "hsl(210 80% 62%)",
    unidentified_average_p50_ema_price: "hsl(280 70% 50%)",
  };
  if (fieldName in knownColors) {
    return knownColors[fieldName];
  }
  const colors = [
    "hsl(142.1 76.2% 36.3%)", // green
    "hsl(215 16% 47%)", // blue-gray
    "hsl(28 80% 52%)", // orange
    "hsl(46 93% 47%)", // yellow
    "hsl(280 70% 50%)", // purple
    "hsl(0 72% 51%)", // red
    "hsl(200 90% 50%)", // cyan
    "hsl(330 81% 60%)", // pink
  ];
  return colors[index % colors.length];
}

function getSeriesStrokeWidth(fieldName: string): number {
  if (
    fieldName === "average_p50_ema_price" ||
    fieldName === "unidentified_average_p50_ema_price"
  ) {
    return 3;
  }
  if (fieldName === "p50_price" || fieldName === "unidentified_p50_price") {
    return 2.5;
  }
  return 2;
}

function getSeriesStrokeDasharray(fieldName: string): string | undefined {
  if (
    fieldName === "average_p50_ema_price" ||
    fieldName === "unidentified_average_p50_ema_price"
  ) {
    return "6 4";
  }
  if (fieldName === "p50_price" || fieldName === "unidentified_p50_price") {
    return "2 4";
  }
  return undefined;
}

function getSeriesFill(fieldName: string): string {
  if (
    fieldName === "average_p50_ema_price" ||
    fieldName === "unidentified_average_p50_ema_price" ||
    fieldName === "p50_price" ||
    fieldName === "unidentified_p50_price"
  ) {
    return "none";
  }
  return `url(#priceGradient-${fieldName})`;
}

// Detect all numeric fields from the data
function detectNumericFields(data: PriceDataPoint[]): string[] {
  if (data.length === 0) return [];

  const fieldCounts = new Map<string, number>();
  for (const point of data) {
    for (const key in point) {
      if (EXCLUDED_FIELDS.has(key)) continue;
      if (typeof point[key] === "number" && Number.isFinite(point[key] as number)) {
        fieldCounts.set(key, (fieldCounts.get(key) ?? 0) + 1);
      }
    }
  }
  const threshold = Math.max(1, Math.floor(data.length * 0.3));
  const verifiedFields = [...fieldCounts.entries()].flatMap(([field, count]) =>
    count >= threshold ? [field] : []
  );

  // Sort fields with common ones first
  const priorityOrder = [
    "avg_price",
    "average_price",
    "p50_price",
    "average_p50_ema_price",
    "min_price",
    "lowest_price",
    "max_price",
    "highest_price",
    "average_mid_80_percent_price",
    "unidentified_average_price",
    "unidentified_average_mid_80_percent_price",
    "unidentified_p50_price",
    "unidentified_average_p50_ema_price",
  ];

  const filteredFields = (() => {
    if (verifiedFields.includes("average_mid_80_percent_price")) {
      return verifiedFields.filter(
        (field) => field !== "avg_price" && field !== "average_price"
      );
    }
    return verifiedFields;
  })();

  const sanitizedFields = (() => {
    if (filteredFields.includes("unidentified_average_mid_80_percent_price")) {
      return filteredFields.filter((field) => field !== "unidentified_average_price");
    }
    return filteredFields;
  })();

  return sanitizedFields.sort((a, b) => {
    const aIndex = priorityOrder.indexOf(a);
    const bIndex = priorityOrder.indexOf(b);
    if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
    if (aIndex !== -1) return -1;
    if (bIndex !== -1) return 1;
    return a.localeCompare(b);
  });
}

export function PriceChart({
  data,
  timeRange: controlledTimeRange,
  onTimeRangeChange,
  isLoading = false,
  avg80Label,
  avg80ShortLabel,
  defaultVisibleSeries,
  pairedSeriesKeys,
  persistentSeriesKeys,
  seriesKeys,
  referenceValues,
  showAxisLabels = false,
}: PriceChartProps) {
  const { currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare } = useCurrency();
  const [internalTimeRange, setInternalTimeRange] = useState<TimeRange>("1M");
  const [hiddenReferences, setHiddenReferences] = useState<string[]>([]);
  const visibleReferences = useMemo(
    () =>
      (referenceValues ?? []).flatMap((ref) =>
        hiddenReferences.includes(ref.key) ? [] : [ref.key]
      ),
    [hiddenReferences, referenceValues]
  );
  const visibleReferenceSet = useMemo(
    () => new Set(visibleReferences),
    [visibleReferences]
  );

  // Detect all numeric fields from the data
  const detectedFields = useMemo(() => detectNumericFields(data), [data]);
  const availableFieldSet = useMemo(
    () =>
      new Set(
        detectedFields.length > 0
          ? detectedFields
          : [
              ...(seriesKeys ?? []),
              ...(persistentSeriesKeys ?? []),
              ...Object.values(pairedSeriesKeys ?? {}).flat(),
            ]
      ),
    [detectedFields, pairedSeriesKeys, persistentSeriesKeys, seriesKeys]
  );
  const resolvedPersistentSeriesKeys = useMemo<SeriesKey[]>(
    () =>
      (persistentSeriesKeys ?? []).filter(
        (key) => availableFieldSet.has(key)
      ),
    [availableFieldSet, persistentSeriesKeys]
  );
  const persistentSeriesSet = useMemo(
    () => new Set(resolvedPersistentSeriesKeys),
    [resolvedPersistentSeriesKeys]
  );
  const resolvedPairedSeriesKeys = useMemo<Record<string, SeriesKey[]>>(() => {
    return Object.fromEntries(
      Object.entries(pairedSeriesKeys ?? {}).flatMap(([triggerKey, dependentKeys]) => {
        const resolvedDependents = dependentKeys.filter((key) => availableFieldSet.has(key));
        return resolvedDependents.length > 0 ? [[triggerKey, resolvedDependents]] : [];
      })
    );
  }, [availableFieldSet, pairedSeriesKeys]);
  const pairedSeriesSet = useMemo(
    () => new Set(Object.values(resolvedPairedSeriesKeys).flat()),
    [resolvedPairedSeriesKeys]
  );

  const resolvedSeriesKeys = useMemo<SeriesKey[]>(() => {
    if (seriesKeys && seriesKeys.length > 0) {
      return seriesKeys.filter(
        (key) =>
          availableFieldSet.has(key) &&
          !persistentSeriesSet.has(key) &&
          !pairedSeriesSet.has(key)
      );
    }
    if (detectedFields.length > 0) {
      return detectedFields.filter(
        (key) => !persistentSeriesSet.has(key) && !pairedSeriesSet.has(key)
      );
    }
    // Fallback to common fields if no data yet
    return ["avg_price", "min_price", "max_price"];
  }, [availableFieldSet, detectedFields, pairedSeriesSet, persistentSeriesSet, seriesKeys]);

  // Determine default visible series
  // If defaultVisibleSeries prop is provided, use it (filtered to available keys)
  // Otherwise use smart defaults
  const getDefaultVisibleSeries = useMemo(() => {
    // If defaultVisibleSeries prop was provided, use it (filtered to available keys)
    if (defaultVisibleSeries && defaultVisibleSeries.length > 0) {
      const filtered = defaultVisibleSeries.filter((key) => resolvedSeriesKeys.includes(key));
      // Only return if we have at least one valid series, otherwise fall through to smart defaults
      if (filtered.length > 0) return filtered;
    }
    const preferredDefault = DEFAULT_VISIBLE_SERIES_PRIORITY.find((key) =>
      resolvedSeriesKeys.includes(key)
    );
    if (preferredDefault) {
      return [preferredDefault];
    }

    const firstNonHiddenSeries = resolvedSeriesKeys.find(
      (key) => !DEFAULT_HIDDEN_SERIES.has(key)
    );
    if (firstNonHiddenSeries) {
      return [firstNonHiddenSeries];
    }

    return resolvedSeriesKeys.slice(0, 1);
  }, [defaultVisibleSeries, resolvedSeriesKeys]);
  const [visibleSeries, setVisibleSeries] = useState<SeriesKey[] | null>(null);

  const resolvedVisibleSeries = useMemo(() => {
    const selectedSeries = visibleSeries ?? getDefaultVisibleSeries;
    return selectedSeries.filter((key) => resolvedSeriesKeys.includes(key));
  }, [getDefaultVisibleSeries, resolvedSeriesKeys, visibleSeries]);
  const resolvedVisiblePairedSeries = useMemo(
    () =>
      resolvedVisibleSeries.flatMap(
        (seriesKey) => resolvedPairedSeriesKeys[seriesKey] ?? []
      ),
    [resolvedPairedSeriesKeys, resolvedVisibleSeries]
  );

  const resolvedAvg80Label = avg80Label ?? "Avg";
  const resolvedAvg80ShortLabel = avg80ShortLabel ?? "Avg";

  // Dynamically generate chart config for all series
  const chartConfig = useMemo(() => {
    const config: ChartConfig = {};
    [
      ...resolvedSeriesKeys,
      ...resolvedPersistentSeriesKeys,
      ...Object.values(resolvedPairedSeriesKeys).flat(),
    ].forEach((key, index) => {
      let label = formatFieldLabel(key);
      // Apply custom labels for avg80 fields
      if (key === "average_mid_80_percent_price") {
        label = resolvedAvg80Label;
      }
      config[key] = {
        label,
        color: getSeriesColor(key, index),
        ...(key.startsWith("unidentified_") ? { icon: UnidIcon } : {}),
      };
    });
    for (const ref of referenceValues ?? []) {
      config[ref.key] = { label: ref.label, color: ref.color };
    }
    config[VOLUME_SERIES_KEY] = {
      label: "Volume",
      color: "var(--border)",
    };
    return config;
  }, [
    resolvedPairedSeriesKeys,
    resolvedPersistentSeriesKeys,
    resolvedSeriesKeys,
    resolvedAvg80Label,
    referenceValues,
  ]);

  // Generate series toggle labels
  const seriesToggles = useMemo(
    () =>
      resolvedSeriesKeys.map((key) => {
        let label = formatFieldLabel(key);
        // Apply custom short labels for avg80 fields
        if (key === "average_mid_80_percent_price") {
          label = resolvedAvg80ShortLabel;
        } else if (key === "unidentified_average_p50_ema_price") {
          label = "Unid Avg";
        }
        return { key, label };
      }),
    [resolvedSeriesKeys, resolvedAvg80ShortLabel]
  );

  const timeRange = controlledTimeRange ?? internalTimeRange;
  const setTimeRange = onTimeRangeChange ?? setInternalTimeRange;
  const isRemoteRange = Boolean(onTimeRangeChange);

  const formatChartPrice = (value: number) =>
    formatPriceWithCurrency(value, currency, emeraldUnit, {
      usdPerEmerald,
      emeraldsPerSilverbullShare,
    });

  const filteredData = useMemo(
    () => (isRemoteRange ? data : filterDataByRange(data, timeRange)),
    [data, isRemoteRange, timeRange]
  );

  const chartData = useMemo<Array<PriceDataPoint & { time: string }>>(() => {
    const orderedData = [...filteredData].reverse();
    const visibleReferenceKeys = new Set(visibleReferences);
    const lineSeriesKeys = [
      ...resolvedSeriesKeys,
      ...resolvedPersistentSeriesKeys,
      ...Object.values(resolvedPairedSeriesKeys).flat(),
    ];
    const lastSeenValues = new Map<string, number>();
    return orderedData.map((d) => {
      const point: PriceDataPoint & { time: string } = {
        ...d,
        listing_count: typeof d.listing_count === "number" ? d.listing_count : 0,
        time: formatChartTime(d.timestamp, timeRange),
      };
      for (const key of lineSeriesKeys) {
        const value = d[key];
        if (typeof value === "number" && Number.isFinite(value)) {
          lastSeenValues.set(key, value);
        } else {
          const lastSeenValue = lastSeenValues.get(key);
          if (lastSeenValue !== undefined) {
            point[key] = lastSeenValue;
          }
        }
      }
      for (const ref of referenceValues ?? []) {
        if (visibleReferenceKeys.has(ref.key)) {
          point[ref.key] = ref.value;
        }
      }
      return point;
    });
  }, [
    filteredData,
    referenceValues,
    resolvedPairedSeriesKeys,
    resolvedPersistentSeriesKeys,
    resolvedSeriesKeys,
    timeRange,
    visibleReferences,
  ]);

  const seriesAverages = useMemo(() => {
    const base = resolvedSeriesKeys.reduce(
      (acc, key) => ({ ...acc, [key]: 0 }),
      {} as Record<string, number>
    );
    if (chartData.length === 0) return base;
    return resolvedSeriesKeys.reduce((acc, key) => {
      const total = chartData.reduce((sum, d) => {
        const value = d[key];
        return sum + (typeof value === "number" && Number.isFinite(value) ? value : 0);
      }, 0);
      return { ...acc, [key]: total / chartData.length };
    }, base);
  }, [chartData, resolvedSeriesKeys]);

  const volumeDomainMax = useMemo(() => {
    if (chartData.length === 0) return 1;
    const maxVolume = chartData.reduce((max, point) => {
      const value =
        typeof point.listing_count === "number" && Number.isFinite(point.listing_count)
          ? point.listing_count
          : 0;
      return Math.max(max, value);
    }, 0);
    if (maxVolume <= 0) return 1;
    return Math.ceil(maxVolume / VOLUME_MAX_HEIGHT_RATIO);
  }, [chartData]);

  const showEmptyState = data.length === 0 && !isLoading;
  const showNoSeriesSelected =
    !isLoading &&
    data.length > 0 &&
    resolvedVisibleSeries.length === 0 &&
    resolvedPersistentSeriesKeys.length === 0;
  const displayState: PriceChartDisplayState = showEmptyState
    ? "empty"
    : showNoSeriesSelected
      ? "no-series"
      : isLoading
        ? "loading"
        : "chart";
  const handleToggleSeries = (seriesKey: SeriesKey) => {
    setVisibleSeries((current) => {
      const selectedSeries = current ?? getDefaultVisibleSeries;
      const base = selectedSeries.length > 0 ? selectedSeries : [];
      return base.includes(seriesKey)
        ? base.filter((key) => key !== seriesKey)
        : [...base, seriesKey];
    });
  };
  const handleToggleReference = (referenceKey: string) => {
    setHiddenReferences((current) =>
      current.includes(referenceKey)
        ? current.filter((key) => key !== referenceKey)
        : [...current, referenceKey]
    );
  };

  return (
    <div>
      <PriceChartSeriesControls
        chartConfig={chartConfig}
        hiddenReferences={hiddenReferences}
        isLoading={isLoading}
        referenceValues={referenceValues}
        resolvedVisibleSeries={resolvedVisibleSeries}
        seriesToggles={seriesToggles}
        onToggleReference={handleToggleReference}
        onToggleSeries={handleToggleSeries}
      />
      <PriceChartDisplay
        chartConfig={chartConfig}
        chartData={chartData}
        displayState={displayState}
        formatChartPrice={formatChartPrice}
        timeRange={timeRange}
        showAxisLabels={showAxisLabels}
        referenceValues={referenceValues}
        resolvedPairedSeriesKeys={resolvedVisiblePairedSeries}
        resolvedPersistentSeriesKeys={resolvedPersistentSeriesKeys}
        resolvedVisibleSeries={resolvedVisibleSeries}
        seriesAverages={seriesAverages}
        seriesToggles={seriesToggles}
        visibleReferenceSet={visibleReferenceSet}
        volumeDomainMax={volumeDomainMax}
      />
      <PriceChartTimeRangeSelector
        isLoading={isLoading}
        timeRange={timeRange}
        onTimeRangeChange={setTimeRange}
      />
    </div>
  );
}

type SeriesToggle = { key: SeriesKey; label: string };
type ChartPoint = PriceDataPoint & { time: string };
type PriceChartDisplayState = "empty" | "no-series" | "loading" | "chart";

type PriceChartSeriesControlsProps = {
  chartConfig: ChartConfig;
  hiddenReferences: string[];
  isLoading: boolean;
  referenceValues?: ReferenceValue[];
  resolvedVisibleSeries: SeriesKey[];
  seriesToggles: SeriesToggle[];
  onToggleReference: (key: string) => void;
  onToggleSeries: (key: SeriesKey) => void;
};

function PriceChartSeriesControls({
  chartConfig,
  hiddenReferences,
  isLoading,
  referenceValues,
  resolvedVisibleSeries,
  seriesToggles,
  onToggleReference,
  onToggleSeries,
}: PriceChartSeriesControlsProps) {
  return (
    <div className="mb-3 flex items-center gap-2 sm:justify-between sm:gap-3">
      <p className="shrink-0 text-sm text-muted-foreground">
        <span className="hidden sm:inline">Price series</span>
        <span className="sm:hidden">Series</span>
      </p>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:gap-2">
        {seriesToggles.map((series) => {
          const seriesColor = chartConfig[series.key]?.color;
          const isActive = resolvedVisibleSeries.includes(series.key);
          return (
            <button
              key={series.key}
              type="button"
              disabled={isLoading}
              onClick={() => onToggleSeries(series.key)}
              className={cn(
                "min-w-fit whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium leading-4 transition-colors sm:px-3",
                isLoading && "opacity-60",
                !isActive && "text-muted-foreground hover:text-foreground"
              )}
              style={
                isActive && seriesColor
                  ? { backgroundColor: seriesColor, color: "hsl(0 0% 100%)" }
                  : undefined
              }
            >
              {series.label}
            </button>
          );
        })}
        {(referenceValues ?? []).map((ref) => {
          const isActive = !hiddenReferences.includes(ref.key);
          return (
            <button
              key={ref.key}
              type="button"
              disabled={isLoading}
              onClick={() => onToggleReference(ref.key)}
              className={cn(
                "min-w-fit whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium leading-4 transition-colors sm:px-3",
                isLoading && "opacity-60",
                !isActive && "text-muted-foreground hover:text-foreground"
              )}
              style={
                isActive ? { backgroundColor: ref.color, color: "hsl(0 0% 100%)" } : undefined
              }
            >
              {ref.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type PriceChartDisplayProps = {
  chartConfig: ChartConfig;
  chartData: ChartPoint[];
  displayState: PriceChartDisplayState;
  formatChartPrice: (value: number) => string;
  timeRange: TimeRange;
  showAxisLabels: boolean;
  referenceValues?: ReferenceValue[];
  resolvedPairedSeriesKeys: SeriesKey[];
  resolvedPersistentSeriesKeys: SeriesKey[];
  resolvedVisibleSeries: SeriesKey[];
  seriesAverages: Record<string, number>;
  seriesToggles: SeriesToggle[];
  visibleReferenceSet: Set<string>;
  volumeDomainMax: number;
};

function PriceChartDisplay({
  chartConfig,
  chartData,
  displayState,
  formatChartPrice,
  timeRange,
  showAxisLabels,
  referenceValues,
  resolvedPairedSeriesKeys,
  resolvedPersistentSeriesKeys,
  resolvedVisibleSeries,
  seriesAverages,
  seriesToggles,
  visibleReferenceSet,
  volumeDomainMax,
}: PriceChartDisplayProps) {
  if (displayState === "empty") {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-pretty text-muted-foreground">
        No listing price history available
      </div>
    );
  }

  if (displayState === "no-series") {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-pretty text-xs text-muted-foreground">
        Select a value to see its trend
      </div>
    );
  }

  if (displayState === "loading") {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed">
        <Skeleton className="h-32 w-11/12" />
      </div>
    );
  }

  return (
    <div className="relative h-56 w-full">
      <ChartContainer config={chartConfig} className="h-full w-full">
        <ComposedChart
          data={chartData}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
          barCategoryGap={0}
          barGap={0}
        >
          <PriceChartGradients seriesToggles={seriesToggles} />
          <XAxis
            dataKey="time"
            hide={!showAxisLabels}
            padding={{ left: 0, right: 0 }}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={32}
            tickFormatter={(value: string) => formatAxisTick(value, timeRange)}
          />
          <YAxis
            yAxisId="price"
            hide={!showAxisLabels}
            domain={["dataMin - 5%", "dataMax + 5%"]}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={64}
            fontSize={10}
            tickFormatter={(value: number) => formatChartPrice(value)}
          />
          <YAxis hide yAxisId="volume" domain={[0, volumeDomainMax]} />
          {resolvedVisibleSeries.map((seriesKey) => {
            const average = seriesAverages[seriesKey];
            if (average === undefined || average === 0) return null;
            return (
              <ReferenceLine
                key={`ref-${seriesKey}`}
                y={average}
                yAxisId="price"
                stroke={`var(--color-${seriesKey})`}
                strokeDasharray="4 4"
                strokeOpacity={0.3}
              />
            );
          })}
          {(referenceValues ?? []).flatMap((ref) =>
            visibleReferenceSet.has(ref.key)
              ? [
                  <ReferenceLine
                    key={`modelref-axis-${ref.key}`}
                    y={ref.value}
                    yAxisId="price"
                    stroke="transparent"
                    ifOverflow="extendDomain"
                  />,
                ]
              : []
          )}
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, name) => {
                  const key = String(name);
                  const label = chartConfig[key]?.label ?? formatFieldLabel(key);
                  const formattedValue =
                    key === VOLUME_SERIES_KEY
                      ? Number(value).toLocaleString()
                      : formatChartPrice(value as number);
                  return (
                    <div className="flex w-full items-center gap-2">
                      <div className="flex-1 leading-none">
                        <div className="text-muted-foreground">{label}</div>
                        <div className="mt-0.5 font-mono font-medium tabular-nums text-foreground">
                          {formattedValue}
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
            }
          />
          <Bar
            dataKey={VOLUME_SERIES_KEY}
            yAxisId="volume"
            fill="var(--border)"
            stroke="var(--border)"
            strokeWidth={1}
            fillOpacity={0.5}
            radius={[1, 1, 0, 0]}
          />
          {seriesToggles.flatMap((series) =>
            resolvedVisibleSeries.includes(series.key)
              ? [
                  <Area
                    key={series.key}
                    type="monotone"
                    dataKey={series.key}
                    yAxisId="price"
                    stroke={`var(--color-${series.key})`}
                    strokeWidth={getSeriesStrokeWidth(series.key)}
                    strokeDasharray={getSeriesStrokeDasharray(series.key)}
                    fill={getSeriesFill(series.key)}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    connectNulls
                  />,
                ]
              : []
          )}
          {resolvedPersistentSeriesKeys.map((seriesKey) => (
            <Line
              key={`persistent-${seriesKey}`}
              type="monotone"
              dataKey={seriesKey}
              yAxisId="price"
              stroke={`var(--color-${seriesKey})`}
              strokeWidth={getSeriesStrokeWidth(seriesKey)}
              strokeDasharray={getSeriesStrokeDasharray(seriesKey)}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls
            />
          ))}
          {resolvedPairedSeriesKeys.map((seriesKey) => (
            <Line
              key={`paired-${seriesKey}`}
              type="monotone"
              dataKey={seriesKey}
              yAxisId="price"
              stroke={`var(--color-${seriesKey})`}
              strokeWidth={getSeriesStrokeWidth(seriesKey)}
              strokeDasharray={getSeriesStrokeDasharray(seriesKey)}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls
            />
          ))}
          {(referenceValues ?? []).flatMap((ref) =>
            visibleReferenceSet.has(ref.key)
              ? [
                  <Line
                    key={`modelref-${ref.key}`}
                    type="linear"
                    dataKey={ref.key}
                    yAxisId="price"
                    stroke={ref.color}
                    strokeWidth={1.5}
                    strokeDasharray="6 3"
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                    connectNulls
                  />,
                ]
              : []
          )}
        </ComposedChart>
      </ChartContainer>
    </div>
  );
}

function PriceChartGradients({ seriesToggles }: { seriesToggles: SeriesToggle[] }) {
  return (
    <defs>
      {seriesToggles.map((series) => (
        <linearGradient
          key={series.key}
          id={`priceGradient-${series.key}`}
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop offset="0%" stopColor={`var(--color-${series.key})`} stopOpacity={0.3} />
          <stop offset="100%" stopColor={`var(--color-${series.key})`} stopOpacity={0.02} />
        </linearGradient>
      ))}
    </defs>
  );
}

type PriceChartTimeRangeSelectorProps = {
  isLoading: boolean;
  timeRange: TimeRange;
  onTimeRangeChange: (range: TimeRange) => void;
};

function PriceChartTimeRangeSelector({
  isLoading,
  timeRange,
  onTimeRangeChange,
}: PriceChartTimeRangeSelectorProps) {
  return (
    <div className="mt-4 flex items-center justify-center gap-1">
      {TIME_RANGES.map((range) => (
        <button
          type="button"
          key={range}
          onClick={() => onTimeRangeChange(range)}
          className={cn(
            "rounded-full px-3 py-1 text-sm font-medium transition-colors",
            isLoading && "opacity-60",
            timeRange === range
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
          disabled={isLoading}
        >
          {TIME_RANGE_LABELS[range]}
        </button>
      ))}
    </div>
  );
}
