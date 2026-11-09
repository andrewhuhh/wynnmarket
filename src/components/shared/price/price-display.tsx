"use client";

import { WynnIcon, type EmeraldUnit } from "@/components/layout/wynn-icon";
import { copyToClipboard } from "@/lib/clipboard";
import { useCurrency } from "@/lib/currency";
import {
  emeraldsToUSDWithRate,
  formatPriceShorthand,
  formatPriceWithCurrency,
  getCompositeEmeraldBreakdown,
  getRoundedCompositeEmeraldDisplay,
} from "@/lib/currency-utils";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { KeyboardEvent } from "react";

interface PriceDisplayProps {
  /** Price in base emeralds */
  price: number | null | undefined;
  /** Additional CSS classes */
  className?: string;
  /** Icon size in pixels (default: 19) */
  iconSize?: number;
  /** Show icon (default: true) */
  showIcon?: boolean;
  /** Show loading skeleton (default: false) */
  isLoading?: boolean;
  /** Copy the emerald shorthand value when clicked. */
  copyable?: boolean;
  /** Round composite emerald display down to the two most relevant units. */
  roundedComposite?: boolean;
}

/**
 * Format price value based on currency and unit
 */
function formatValue(
  price: number,
  currency: "usd" | "emeralds",
  emeraldUnit: EmeraldUnit,
  usdPerEmerald: number,
  emeraldsPerSilverbullShare: number
): string {
  if (currency === "usd") {
    const usd = emeraldsToUSDWithRate(price, usdPerEmerald);
    const rounded = Math.round(usd * 100) / 100;
    if (rounded < 0.01) return "< $0.01";
    return `$${rounded.toFixed(2)}`;
  }

  // Emerald formatting based on unit
  switch (emeraldUnit) {
    case "STK":
      return (price / 262_144).toFixed(2);
    case "LE":
      return (price / 4_096).toFixed(2);
    case "SBS":
      return (price / emeraldsPerSilverbullShare).toFixed(2);
    case "EB":
      return (price / 64).toFixed(1);
    case "COMP":
      // For composite, use the full formatted string (includes units)
      return formatPriceWithCurrency(price, currency, emeraldUnit, {
        usdPerEmerald,
        emeraldsPerSilverbullShare,
      });
    case "E":
    default:
      return Math.round(price).toLocaleString("en-US");
  }
}

export function PriceDisplay({
  price,
  className,
  iconSize = 19,
  showIcon = true,
  isLoading = false,
  copyable = false,
  roundedComposite = true,
}: PriceDisplayProps) {
  const { currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare } = useCurrency();
  const copyPrice = () => void copyToClipboard(formatPriceShorthand(price ?? 0));
  const handleCopyKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    copyPrice();
  };

  if (isLoading) {
    const skeletonHeight = iconSize <= 14 ? "h-3.5" : "h-4";
    const skeletonWidth = iconSize <= 14 ? "w-10" : "w-12";
    return (
      <span className={cn("inline-flex items-center gap-1", className)}>
        <Skeleton className={cn(skeletonHeight, skeletonWidth)} />
        {showIcon && currency === "emeralds" && emeraldUnit !== "COMP" && (
          <Skeleton className={cn("rounded-sm", iconSize <= 14 ? "size-3.5" : "size-4")} />
        )}
      </span>
    );
  }

  if (price === null || price === undefined) {
    return <span className={cn("text-muted-foreground", className)}>-</span>;
  }

  const copyProps = copyable
    ? {
        className:
          "cursor-pointer rounded-sm outline-none transition-[opacity,transform] hover:scale-[0.96] hover:opacity-70 focus-visible:ring-ring/50 focus-visible:ring-[3px]",
        onClick: copyPrice,
        onKeyDown: handleCopyKeyDown,
        role: "button",
        tabIndex: 0,
      }
    : null;

  // Handle composite format with icons
  if (currency === "emeralds" && emeraldUnit === "COMP") {
    const { parts: breakdown } = roundedComposite
      ? getRoundedCompositeEmeraldDisplay(price)
      : { parts: getCompositeEmeraldBreakdown(price) };
    const PriceElement = copyable ? "button" : "span";
    const priceContent = (
      <PriceElement
        type={copyable ? "button" : undefined}
        className={cn("inline-flex w-fit items-center gap-1 tabular-nums", copyProps?.className, className)}
        onClick={copyProps?.onClick}
      >
        {breakdown.map(({ value, unit }) => (
          <span key={unit} className="inline-flex items-center gap-0.5">
            <span>{value.toLocaleString("en-US")}</span>
            {showIcon && <WynnIcon unit={unit} size={iconSize} />}
          </span>
        ))}
      </PriceElement>
    );

    if (!copyable) {
      return priceContent;
    }

    return (
      <Tooltip>
        <TooltipTrigger asChild>{priceContent}</TooltipTrigger>
        <TooltipContent>Click to copy price</TooltipContent>
      </Tooltip>
    );
  }

  const formattedValue = formatValue(price, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare);
  const showEmeraldIcon = currency === "emeralds" && showIcon;
  const shouldShowIcon = showEmeraldIcon && emeraldUnit !== "COMP";

  const PriceElement = copyable ? "button" : "span";
  const priceContent = (
    <PriceElement
      type={copyable ? "button" : undefined}
      className={cn("inline-flex w-fit items-center gap-1 tabular-nums", copyProps?.className, className)}
      onClick={copyProps?.onClick}
    >
      {formattedValue}
      {shouldShowIcon && <WynnIcon unit={emeraldUnit} size={iconSize} />}
    </PriceElement>
  );

  if (!copyable) {
    return priceContent;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{priceContent}</TooltipTrigger>
      <TooltipContent>Click to copy price</TooltipContent>
    </Tooltip>
  );
}
