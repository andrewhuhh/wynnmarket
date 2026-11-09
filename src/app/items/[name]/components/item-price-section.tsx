"use client";

import { PriceDisplay } from "@/components/shared/price/price-display";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyToClipboard } from "@/lib/clipboard";
import { formatPriceShorthand } from "@/lib/currency-utils";
import type { Listing } from "@/lib/wynnventory";
import { UnidIcon } from "@/components/shared/unid-icon";

interface ItemPriceSectionProps {
  listings: Listing[];
  latestAvg80: number | null;
  latestSecondaryPrice: number | null;
  secondaryPriceLabel: string;
  avg80DiffPercent: number | null;
  secondaryDiffPercent: number | null;
  minPrice: number;
  statsRangeLabel: string;
  isHistoryLoading: boolean;
  isListingsLoading: boolean;
}

export const ItemPriceSection = ({
  listings,
  latestAvg80,
  latestSecondaryPrice,
  secondaryPriceLabel,
  avg80DiffPercent,
  secondaryDiffPercent,
  minPrice,
  statsRangeLabel,
  isHistoryLoading,
  isListingsLoading,
}: ItemPriceSectionProps) => {
  const showEmpty =
    !isListingsLoading &&
    !isHistoryLoading &&
    listings.length === 0 &&
    latestAvg80 === null &&
    latestSecondaryPrice === null &&
    minPrice <= 0;

  return (
    <section className="mb-8">
      {showEmpty ? (
        <p className="text-2xl text-muted-foreground">No listings</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-6">
          <div className="min-w-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="min-w-0 cursor-pointer text-left transition-opacity hover:opacity-70"
                  onClick={() =>
                    latestAvg80 !== null && copyToClipboard(formatPriceShorthand(latestAvg80))
                  }
                >
                  <div className="flex min-w-0 flex-col gap-1.5 sm:gap-2">
                    <span className="text-xs text-muted-foreground sm:text-sm">Daily Avg</span>
                    <PriceDisplay
                      price={latestAvg80 ?? 0}
                      className="text-[1.45rem] font-semibold tracking-tight sm:text-4xl [&_img]:size-5 sm:[&_img]:size-7"
                      iconSize={28}
                      isLoading={isHistoryLoading && latestAvg80 === null}
                    />
                  </div>
                </button>
              </TooltipTrigger>
              <TooltipContent>Click to copy price</TooltipContent>
            </Tooltip>
            {avg80DiffPercent !== null && (
              <p
                className={`mt-1 text-xs font-medium sm:text-sm ${
                  avg80DiffPercent < -5
                    ? "text-price-negative"
                    : avg80DiffPercent > 5
                      ? "text-price-positive"
                      : "text-muted-foreground"
                }`}
              >
                {avg80DiffPercent === 0 ? (
                  <>
                    <span className="sm:hidden">0.00%</span>
                    <span className="hidden sm:inline">Equal to {statsRangeLabel} avg</span>
                  </>
                ) : (
                  <>
                    <span>{`${avg80DiffPercent > 0 ? "+" : ""}${avg80DiffPercent.toFixed(2)}%`}</span>
                    <span className="hidden sm:inline"> past {statsRangeLabel} avg</span>
                  </>
                )}
              </p>
            )}
          </div>
          <div className="min-w-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="min-w-0 cursor-pointer text-left transition-opacity hover:opacity-70"
                  onClick={() =>
                    latestSecondaryPrice !== null &&
                    copyToClipboard(formatPriceShorthand(latestSecondaryPrice))
                  }
                >
                  <div className="flex min-w-0 flex-col gap-1.5 sm:gap-2">
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground sm:text-sm">
                      {secondaryPriceLabel === "Unid Avg" ? <UnidIcon /> : null}
                      {secondaryPriceLabel}
                    </span>
                    <PriceDisplay
                      price={latestSecondaryPrice ?? 0}
                      className="text-[1.45rem] font-semibold tracking-tight text-price-primary sm:text-4xl [&_img]:size-5 sm:[&_img]:size-7"
                      iconSize={28}
                      isLoading={(isHistoryLoading || isListingsLoading) && latestSecondaryPrice === null}
                    />
                  </div>
                </button>
              </TooltipTrigger>
              <TooltipContent>Click to copy price</TooltipContent>
            </Tooltip>
            {secondaryDiffPercent !== null && (
              <p
                className={`mt-1 text-xs font-medium sm:text-sm ${
                  secondaryDiffPercent < -5
                    ? "text-price-negative"
                    : secondaryDiffPercent > 5
                      ? "text-price-positive"
                      : "text-muted-foreground"
                }`}
              >
                {secondaryDiffPercent === 0 ? (
                  <>
                    <span className="sm:hidden">0.00%</span>
                    <span className="hidden sm:inline">Equal to {statsRangeLabel} avg</span>
                  </>
                ) : (
                  <>
                    <span>{`${secondaryDiffPercent > 0 ? "+" : ""}${secondaryDiffPercent.toFixed(2)}%`}</span>
                    <span className="hidden sm:inline"> past {statsRangeLabel} avg</span>
                  </>
                )}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
