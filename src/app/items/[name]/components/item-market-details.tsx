"use client";

import { useMemo } from "react";
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- This tooltip-only mini chart shares the existing Recharts chart stack; dynamic chart extraction is tracked with the chart refactor.
import { CartesianGrid, Line, Scatter, ScatterChart, XAxis, YAxis } from "recharts";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { cn } from "@/lib/utils";
import type { ItemStats } from "@/lib/supabase";
import type { Listing } from "@/lib/wynnventory";
import type { RollGradient } from "@/app/api/listings/route";
import type { PriceModel } from "@/lib/price-prediction";
import { InfoTooltip } from "./info-tooltip";

interface ItemMarketDetailsProps {
  stats: ItemStats | null;
  listings: Listing[];
  isRollCategory: boolean;
  rollGradient: RollGradient;
  priceModel: PriceModel | null;
  minPrice: number;
  volatilityIndex: number | null;
  isLoading: boolean;
  rollScatterData: Array<{ key: string; roll: number; price: number; isOutlier: boolean }>;
  rollScatterInliers: Array<{ key: string; roll: number; price: number; isOutlier: boolean }>;
  rollScatterOutliers: Array<{ key: string; roll: number; price: number; isOutlier: boolean }>;
  rollRegressionLine: Array<{ roll: number; price: number }>;
  totalListingCount: number;
  totalListingCount30d: number | null;
}

const getPriceModelConfidence = (priceModel: PriceModel) => {
  const rSquared = priceModel.r_squared ?? 0;
  const sampleSize = priceModel.sample_size ?? 0;

  if (sampleSize < 30) {
    return {
      label: "Limited data",
      className: "text-muted-foreground",
      explanation: "Few matching listings are available, so the estimate may move around as new listings appear.",
    };
  }

  if (rSquared >= 0.55 && sampleSize >= 80) {
    return {
      label: "High confidence",
      className: "text-price-positive",
      explanation: "The model has a strong fit across a healthy number of listings.",
    };
  }

  if (rSquared >= 0.25 && sampleSize >= 40) {
    return {
      label: "Medium confidence",
      className: "text-price-primary",
      explanation: "The model has usable signal, but market noise still matters.",
    };
  }

  return {
    label: "Low confidence",
    className: "text-price-negative",
    explanation: "The model fit is weak or based on a small sample, so treat the estimate cautiously.",
  };
};

export const ItemMarketDetails = ({
  stats,
  isRollCategory,
  rollGradient,
  priceModel,
  minPrice,
  volatilityIndex,
  isLoading,
  rollScatterData,
  rollScatterInliers,
  rollScatterOutliers,
  rollRegressionLine,
  totalListingCount,
  totalListingCount30d,
}: ItemMarketDetailsProps) => {
  const compactPrice = useMemo(
    () =>
      new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    []
  );
  const rollGradientShortExplanation = useMemo(() => {
    if (!rollGradient) {
      return "Shows the strength of the logarithmic price-to-roll relationship.";
    }
    const rFormatted = rollGradient.r >= 0.999 ? rollGradient.r.toFixed(4) : rollGradient.r.toFixed(3);
    const rSquaredFormatted =
      rollGradient.rSquared >= 0.999 ? rollGradient.rSquared.toFixed(4) : rollGradient.rSquared.toFixed(3);
    return `Correlation coefficient for roll vs log(price): R = ${rFormatted} (R² = ${rSquaredFormatted}).`;
  }, [rollGradient]);
  const volatilityClass =
    volatilityIndex === null
      ? undefined
      : volatilityIndex < 25
        ? "text-price-positive"
        : volatilityIndex < 75
          ? "text-price-primary"
          : "text-price-negative";
  const volatilityShortExplanation = useMemo(() => {
    if (volatilityIndex === null) {
      return "Measures recent change in the lowest price. Lower = more stable, higher = more volatile.";
    }
    const interpretation =
      volatilityIndex < 25
        ? "Low: prices are stable."
        : volatilityIndex < 75
          ? "Moderate: some price movement."
          : "High: prices swing widely.";
    return `Index: ${volatilityIndex}/100. ${interpretation}`;
  }, [volatilityIndex]);
  const statsAvg80Base =
    typeof stats?.avg_30d === "number"
      ? stats.avg_30d
      : typeof stats?.average_mid_80_percent_price === "number"
        ? stats.average_mid_80_percent_price
        : null;
  const emaPrice =
    typeof stats?.average_p50_ema_price === "number" &&
    Number.isFinite(stats.average_p50_ema_price) &&
    stats.average_p50_ema_price > 0
      ? stats.average_p50_ema_price
      : null;
  const recentListingsDeltaPercent =
    typeof totalListingCount30d === "number" && totalListingCount30d > 0
      ? ((totalListingCount - totalListingCount30d / 15) / (totalListingCount30d / 15)) * 100
      : null;
  const recentListingsDeltaClass =
    recentListingsDeltaPercent === null
      ? "text-muted-foreground"
      : recentListingsDeltaPercent >= 0
        ? "text-price-positive"
        : "text-price-negative";
  const recentListingsDeltaLabel =
    recentListingsDeltaPercent === null
      ? null
      : `${recentListingsDeltaPercent >= 0 ? "+" : ""}${recentListingsDeltaPercent.toFixed(1)}%`;
  const hasRollModel =
    priceModel?.overall_roll_slope != null && priceModel?.overall_roll_intercept != null;
  const priceModelLabel =
    priceModel?.model_tier === 1
      ? "Stat model"
      : hasRollModel
        ? "Roll model"
        : priceModel
          ? "Price baseline"
          : null;
  const priceModelExplanation =
    priceModel?.model_tier === 1
      ? "Uses this item's stat rolls, rerolls, and shiny status to estimate price."
      : hasRollModel
        ? "Uses this item's historical relationship between overall roll and listing price."
        : "Uses this item's historical baseline price when roll-level signal is not reliable enough.";
  const priceModelConfidence = priceModel ? getPriceModelConfidence(priceModel) : null;

  if (!stats) {
    return null;
  }

  if (isRollCategory) {
    return (
      <div className="grid grid-cols-2 gap-x-6 gap-y-5">
        {minPrice > 0 && (
          <div>
            <p className="text-sm text-muted-foreground">48h Lowest</p>
            <PriceDisplay price={minPrice} className="text-base font-medium text-price-primary" copyable />
          </div>
        )}
        {(typeof stats?.average_mid_80_percent_price === "number" &&
          Number.isFinite(stats.average_mid_80_percent_price) &&
          stats.average_mid_80_percent_price > 0) ||
        (isLoading && stats === null) ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm text-muted-foreground">30d Avg</span>
            <PriceDisplay
              price={stats?.average_mid_80_percent_price ?? null}
              className="text-base font-medium"
              copyable
              isLoading={
                isLoading &&
                (stats === null || typeof stats?.average_mid_80_percent_price !== "number")
              }
            />
          </div>
        ) : null}
        {emaPrice !== null ? (
          <div className="flex flex-col gap-1">
            <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <span>EMA Price</span>
              <InfoTooltip
                label="EMA Price"
                contentClassName="max-w-56 text-pretty"
                content="Rolling 7-day median that smooths out outliers and daily swings to show the true market trend."
              />
            </p>
            <PriceDisplay price={emaPrice} className="text-base font-medium" copyable />
          </div>
        ) : null}
        {!priceModel ? (
          <div>
            <p className="text-sm text-muted-foreground">Roll Correlation</p>
            <div
              className={cn(
                "inline-flex items-center gap-2 text-base font-medium tabular-nums",
                rollGradient ? "text-price-primary" : "text-muted-foreground"
              )}
            >
              {rollGradient ? (
                <>
                  <span>{`R ${rollGradient.r.toFixed(2)}`}</span>
                  <InfoTooltip
                    label="Roll Correlation"
                    contentClassName="max-w-sm text-pretty"
                    content={
                      <div className="space-y-2">
                        <p>{rollGradientShortExplanation}</p>
                        <p className="text-xs text-muted-foreground">
                          Uses identified non-shiny roll listings. Regression fits {rollGradient.trimmedSampleSize} listings
                          after trimming the top 10% prices per roll bucket. Outliers are faded.
                        </p>
                        {rollScatterData.length > 0 && rollRegressionLine.length > 0 && (
                          <div className="rounded-md border bg-background p-2">
                            <ScatterChart width={280} height={170} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" />
                              <XAxis
                                type="number"
                                dataKey="roll"
                                tick={{ fontSize: 10 }}
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={(value) => `${Math.round(value)}%`}
                              />
                              <YAxis
                                type="number"
                                dataKey="price"
                                tick={{ fontSize: 10 }}
                                domain={["dataMin", "dataMax"]}
                                tickFormatter={(value) => compactPrice.format(value as number)}
                              />
                              <Scatter
                                data={rollScatterOutliers}
                                fill="hsl(215 16% 47%)"
                                fillOpacity={0.25}
                                stroke="hsl(215 16% 47%)"
                                strokeOpacity={0.25}
                                isAnimationActive={false}
                              />
                              <Scatter
                                data={rollScatterInliers}
                                fill="hsl(215 16% 47%)"
                                fillOpacity={0.8}
                                isAnimationActive={false}
                              />
                              <Line
                                data={rollRegressionLine}
                                dataKey="price"
                                type="monotone"
                                stroke="hsl(142.1 76.2% 36.3%)"
                                strokeWidth={2}
                                dot={false}
                                isAnimationActive={false}
                              />
                            </ScatterChart>
                          </div>
                        )}
                      </div>
                    }
                  />
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          </div>
        ) : null}
        {priceModel && (
          <div>
            <p className="text-sm text-muted-foreground">Price Model</p>
            <p className="inline-flex items-center gap-2 text-base font-medium">
              <span>{priceModelLabel}</span>
              <InfoTooltip
                label="Price Model"
                contentClassName="max-w-64 text-pretty"
                content={
                  <div className="space-y-2">
                    <p>{priceModelExplanation}</p>
                    {priceModelConfidence ? <p>{priceModelConfidence.explanation}</p> : null}
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {hasRollModel ? <p>Roll model: item-specific</p> : null}
                      <p>Fit R²: {(priceModel.r_squared ?? 0).toFixed(3)}</p>
                      <p>Sample size: {priceModel.sample_size?.toLocaleString() ?? "—"}</p>
                    </div>
                  </div>
                }
              />
            </p>
            {priceModelConfidence ? (
              <p className={cn("text-xs font-medium", priceModelConfidence.className)}>
                {priceModelConfidence.label}
              </p>
            ) : null}
          </div>
        )}
        <div>
          <p className="text-sm text-muted-foreground">Recent Listings</p>
          <div className="tabular-nums">
            <p className="text-base font-medium">
              {totalListingCount.toLocaleString()}
              <span className="ml-1 text-xs font-normal text-muted-foreground">/48hrs</span>
            </p>
            <p className={cn("text-xs", recentListingsDeltaClass)}>
              {recentListingsDeltaLabel ?? "—"} vs 30d avg
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-6">
      {minPrice > 0 && (
        <div>
          <p className="text-sm text-muted-foreground">48h Lowest</p>
          <PriceDisplay price={minPrice} className="text-base font-medium text-price-primary" copyable />
        </div>
      )}
      {(typeof statsAvg80Base === "number" && Number.isFinite(statsAvg80Base) && statsAvg80Base > 0) ||
      (isLoading && stats === null) ? (
        <div>
          <p className="text-sm text-muted-foreground">30d Avg</p>
          <PriceDisplay
            price={statsAvg80Base ?? null}
            className="text-base font-medium"
            copyable
            isLoading={isLoading && (stats === null || typeof statsAvg80Base !== "number")}
          />
        </div>
      ) : null}
      {emaPrice !== null ? (
        <div className="flex flex-col gap-1">
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <span>EMA Price</span>
            <InfoTooltip
              label="EMA Price"
              contentClassName="max-w-56 text-pretty"
              content="7-day smoothed median"
            />
          </p>
          <PriceDisplay price={emaPrice} className="text-base font-medium" copyable />
        </div>
      ) : null}
      <div>
        <p className="text-sm text-muted-foreground">Volatility</p>
        <div className={cn("inline-flex items-center gap-2 text-base font-medium tabular-nums", volatilityClass)}>
          {volatilityIndex !== null ? (
            <>
              <span>{volatilityIndex}</span>
              <InfoTooltip
                label="Volatility"
                contentClassName="max-w-64 text-pretty"
                content={
                  <div className="space-y-2">
                    <p>{volatilityShortExplanation}</p>
                    <Collapsible>
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="text-xs text-muted-foreground underline hover:text-foreground transition-colors"
                        >
                          See more
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 space-y-2 text-xs text-muted-foreground">
                        <p>
                          {
                            "Based on the average day-to-day change in lowest prices in the selected range, after trimming the bottom/top 10% of prices."
                          }
                        </p>
                        <p className="font-mono">index = min(100, (avg |day to day delta| × 100) × 5)</p>
                      </CollapsibleContent>
                    </Collapsible>
                  </div>
                }
              />
            </>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </div>
      </div>
      <div>
        <p className="text-sm text-muted-foreground">Recent Listings</p>
        <div className="tabular-nums">
          <p className="text-base font-medium">
            {totalListingCount.toLocaleString()}
            <span className="ml-1 text-xs font-normal text-muted-foreground">/48hrs</span>
          </p>
          <p className={cn("text-xs", recentListingsDeltaClass)}>
            {recentListingsDeltaLabel ?? "—"} vs 30d avg
          </p>
        </div>
      </div>
    </div>
  );
};
