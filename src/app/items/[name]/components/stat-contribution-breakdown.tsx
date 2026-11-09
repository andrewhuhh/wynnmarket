"use client";

import { useMemo } from "react";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { cn } from "@/lib/utils";
import type { StatContribution } from "@/lib/price-prediction";

interface StatContributionBreakdownProps {
  contributions: StatContribution[];
  totalPrice: number;
  /**
   * Stat-only baseline price: what the model would predict if every contributing
   * stat rolled at the impact baseline (50%), with reroll/shiny adjustments
   * excluded. When provided, an extra "Base Price" row anchors the per-stat
   * amounts so the math reads cleanly as
   * `basePrice + Σ(impact.amountEmeralds) + reroll + shiny = total`.
   */
  baselinePrice?: number | null;
  rerollAdjustment?: number | null;
  shinyAdjustment?: number | null;
  compact?: boolean;
  showBars?: boolean;
  displayNames?: Record<string, string>;
}

const getContributionLabel = (
  contribution: StatContribution,
  overrides?: Record<string, string>
) => overrides?.[contribution.apiName] ?? contribution.displayName;

const getContributionRoll = (contribution: StatContribution) => contribution.rollPercentage;

const getContributionMagnitude = (contribution: StatContribution) =>
  Math.abs(contribution.impact.amountEmeralds);

const getContributionAmount = (contribution: StatContribution) =>
  contribution.impact.amountEmeralds;

export const StatContributionBreakdown = ({
  contributions,
  totalPrice,
  baselinePrice = null,
  rerollAdjustment = null,
  shinyAdjustment = null,
  compact = false,
  showBars = true,
  displayNames,
}: StatContributionBreakdownProps) => {
  const sortedContributions = useMemo(
    () =>
      contributions.toSorted(
        (a, b) =>
          Math.abs(getContributionAmount(b)) - Math.abs(getContributionAmount(a))
      ),
    [contributions]
  );
  const maxMagnitude = useMemo(() => {
    const magnitudes = sortedContributions.map(getContributionMagnitude);
    return Math.max(...magnitudes, 1);
  }, [sortedContributions]);
  const shouldShowBars = !compact && showBars;
  const showBaselineRow = typeof baselinePrice === "number" && baselinePrice > 0;

  return (
    <div className={cn("space-y-3", compact ? "text-xs min-w-56" : "text-sm")}>
      {showBaselineRow && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Base Price (avg roll)</span>
          <PriceDisplay
            price={baselinePrice}
            className={cn("tabular-nums text-muted-foreground", compact ? "text-xs" : "text-sm")}
            copyable
          />
        </div>
      )}
      <div className="space-y-2">
        {sortedContributions.map((contribution) => {
          const amount = getContributionAmount(contribution);
          const rollPercent = getContributionRoll(contribution);
          const magnitude = getContributionMagnitude(contribution);
          const widthPercent = Math.min(100, Math.max(0, (magnitude / maxMagnitude) * 100));
          const direction = contribution.impact.direction;
          const colorClass =
            direction === "positive"
              ? "text-price-positive"
              : direction === "negative"
              ? "text-price-negative"
              : "text-muted-foreground";
          return (
            <div key={`${contribution.apiName}-${amount}`}>
              <div
                className={cn(
                  "flex items-center justify-between gap-2",
                  compact ? "text-xs" : "text-sm"
                )}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{getContributionLabel(contribution, displayNames)}</span>
                  {!compact && (
                    <span className="text-muted-foreground tabular-nums">{rollPercent.toFixed(1)}%</span>
                  )}
                </div>
                <PriceDisplay
                  price={amount}
                  className={cn("tabular-nums", colorClass, compact ? "text-xs" : "text-sm")}
                  copyable
                />
              </div>
              {shouldShowBars && (
                <div className="mt-1 h-1.5 w-full rounded-full bg-muted/50">
                  <div
                    className={cn("h-full rounded-full bg-current", colorClass)}
                    style={{ width: `${widthPercent}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {(rerollAdjustment !== null || shinyAdjustment !== null) && (
        <div className="space-y-1 border-t border-border/70 pt-2">
          {rerollAdjustment !== null && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Reroll Count</span>
              <PriceDisplay
                price={Math.round(rerollAdjustment)}
                className={cn(
                  "tabular-nums",
                  rerollAdjustment >= 0 ? "text-price-positive" : "text-price-negative",
                  compact ? "text-xs" : "text-sm"
                )}
                copyable
              />
            </div>
          )}
          {shinyAdjustment !== null && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Shiny</span>
              <PriceDisplay
                price={Math.round(shinyAdjustment)}
                className={cn(
                  "tabular-nums",
                  shinyAdjustment >= 0 ? "text-price-positive" : "text-price-negative",
                  compact ? "text-xs" : "text-sm"
                )}
                copyable
              />
            </div>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
        <span className={cn("text-muted-foreground", compact ? "text-xs" : "text-sm")}>Total</span>
        <PriceDisplay price={Math.round(totalPrice)} className={cn("tabular-nums", compact ? "text-xs" : "text-sm")} copyable />
      </div>
    </div>
  );
};
