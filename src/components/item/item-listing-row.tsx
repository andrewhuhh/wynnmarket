"use client";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { getRollClass, cn, timeAgo } from "@/lib/utils";
import type { Listing } from "@/lib/wynnventory";
import type { StatContribution } from "@/lib/price-prediction";
import { formatShinyStat } from "@/lib/shiny-stat";
import { Lock } from "lucide-react";
import { InfoTooltip } from "@/app/items/[name]/components/info-tooltip";
import { UnidIcon } from "@/components/shared/unid-icon";
import { StatContributionBreakdown } from "@/app/items/[name]/components/stat-contribution-breakdown";

interface ListingRowProps {
  listing: Listing;
  isEquipment?: boolean;
  suggestedPrice?: number | null;
  variancePercent?: number | null;
  statContributions?: StatContribution[] | null;
  baselinePrice?: number | null;
  rerollAdjustment?: number | null;
  shinyAdjustment?: number | null;
  copyablePrices?: boolean;
}

export function ListingRow({
  listing,
  isEquipment = false,
  suggestedPrice = null,
  variancePercent = null,
  statContributions = null,
  baselinePrice = null,
  rerollAdjustment = null,
  shinyAdjustment = null,
  copyablePrices = false,
}: ListingRowProps) {
  // Get all stat rolls sorted by percentage (highest first)
  const topStats = (listing.stat_rolls || [])
    .filter((s) => {
      if (s.rollPercentage === "NaN") return false;
      if (typeof s.rollPercentage === "number") {
        return !isNaN(s.rollPercentage);
      }
      return false;
    })
    .sort((a, b) => {
      const aVal = typeof a.rollPercentage === "number" ? a.rollPercentage : 0;
      const bVal = typeof b.rollPercentage === "number" ? b.rollPercentage : 0;
      return bVal - aVal;
    });

  const rollClass = getRollClass(listing.overall_roll || 0);
  const hasHighRoll = listing.overall_roll !== null && listing.overall_roll >= 80;
  const shinyStatLabel = formatShinyStat(listing.shiny_stat);
  const varianceClass =
    variancePercent === null
      ? "text-foreground"
      : variancePercent <= -5
        ? "text-price-positive"
        : variancePercent >= 5
          ? "text-price-negative"
          : "text-foreground";

  // Grid layout: conditional columns based on isEquipment
  const gridCols = isEquipment
    ? "grid-cols-[1fr_minmax(100px,auto)_minmax(100px,auto)_minmax(80px,auto)_minmax(80px,auto)]"
    : "grid-cols-[minmax(100px,120px)_minmax(80px,100px)_minmax(80px,auto)]";
  const minWidth = isEquipment ? "min-w-[720px]" : "min-w-[300px]";

  return (
    <div className={cn("grid items-center gap-4 border-b border-border/50 px-4 py-3 text-sm last:border-b-0 hover:bg-muted/25", gridCols, minWidth)}>
      {/* Stats - only show for equipment */}
      {isEquipment && (
        <div className="flex flex-wrap gap-1.5 text-left">
          {listing.shiny_stat ? (
            <Badge className="bg-amber-500/15 text-xs font-semibold text-amber-600 dark:text-amber-300">
              Shiny{shinyStatLabel ? `: ${shinyStatLabel}` : ""}
            </Badge>
          ) : null}
          {listing.unidentified === true ? (
            <Badge variant="secondary" className="text-xs">
              <UnidIcon className="size-2.5" />
              Unidentified
            </Badge>
          ) : null}
          {listing.unidentified !== true && topStats.length > 0 ? (
            topStats.map((stat) => {
              const pct =
                typeof stat.rollPercentage === "number"
                  ? Math.round(stat.rollPercentage)
                  : 0;
              const statClass =
                pct >= 80
                  ? "bg-[var(--trend-rising)] text-[var(--trend-rising-foreground)]"
                  : pct <= 30
                    ? "bg-[var(--trend-falling)] text-[var(--trend-falling-foreground)]"
                    : "bg-secondary";
              
              // Format unit indicator (only show for TIER, PERCENT already implied by stat name)
              const unitIndicator = stat.unit === "TIER" ? "T" : "";
              
              // Stars indicator (only show if > 0)
              const starsIndicator = stat.stars > 0 ? `★${stat.stars}` : "";
              
              // Fixed stat indicator
              const isFixed = stat.statRange?.fixed || stat.internalRoll?.fixed;
              
              const tooltipLabel = `${stat.displayName} (${stat.unit}${stat.stars > 0 ? `, ${stat.stars}★` : ""}${isFixed ? ", Fixed" : ""})`;

              return (
                <Tooltip key={`${stat.displayName}-${stat.apiName}`}>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="secondary"
                      className={cn("text-xs flex items-center gap-1", statClass)}
                    >
                      {isFixed && <Lock className="size-2.5" />}
                      <span>
                        {stat.displayName}: {pct}%
                        {unitIndicator && <span className="opacity-70 ml-0.5">{unitIndicator}</span>}
                        {starsIndicator && <span className="opacity-70 ml-0.5">{starsIndicator}</span>}
                      </span>
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>{tooltipLabel}</TooltipContent>
                </Tooltip>
              );
            })
          ) : listing.unidentified !== true && !listing.shiny_stat ? (
            <Badge variant="secondary" className="text-xs">
              -
            </Badge>
          ) : null}
        </div>
      )}

      {/* Roll % with Reroll Count - only show for equipment */}
      {isEquipment && (
        <span className={cn("font-semibold tabular-nums text-left", rollClass, hasHighRoll && "font-bold")}>
          {listing.overall_roll ? `${listing.overall_roll.toFixed(1)}%` : "-"}
          {listing.reroll_count !== null && listing.reroll_count !== undefined && listing.reroll_count > 0 && (
            <span className="ml-1.5 text-xs text-muted-foreground tabular-nums font-normal">
              ×{listing.reroll_count}
            </span>
          )}
        </span>
      )}

      {/* Price */}
      <div className="text-right">
        <PriceDisplay
          price={listing.listing_price}
          className={cn("font-semibold", varianceClass)}
          copyable={copyablePrices}
        />
        {isEquipment && suggestedPrice !== null && (
          <div className="mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground">
            <span>Rec.</span>
            <PriceDisplay price={suggestedPrice} className="text-xs text-muted-foreground" iconSize={12} copyable={copyablePrices} />
            {statContributions && statContributions.length > 0 && (
              <InfoTooltip
                label="Price Breakdown"
                content={
                  <StatContributionBreakdown
                    contributions={statContributions}
                    totalPrice={suggestedPrice}
                    baselinePrice={baselinePrice}
                    rerollAdjustment={rerollAdjustment}
                    shinyAdjustment={shinyAdjustment}
                    compact
                    showBars={false}
                  />
                }
              />
            )}
          </div>
        )}
      </div>

      {/* Quantity */}
      <span className="text-right font-semibold tabular-nums">
        {listing.amount.toLocaleString()}
      </span>

      {/* Time since listing */}
      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {listing.timestamp ? timeAgo(listing.timestamp) : "-"}
      </span>
    </div>
  );
}
