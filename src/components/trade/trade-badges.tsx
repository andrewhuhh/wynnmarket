"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TradeListingStatus, TradeSide } from "@/lib/trade-board";

export function TradeSideBadge({ side, className }: { side: TradeSide; className?: string }) {
  if (side === "sell") {
    return (
      <Badge
        className={cn(
          "bg-emerald-500/15 font-semibold text-emerald-600 dark:text-emerald-300",
          className
        )}
      >
        Sell
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className={cn("font-semibold text-blue-600 ring-blue-500/40 dark:text-blue-300", className)}
    >
      Buy
    </Badge>
  );
}

const STATUS_CLASSES: Record<TradeListingStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  sold: "bg-blue-500/15 text-blue-600 dark:text-blue-300",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
};

export function TradeStatusBadge({
  status,
  className,
}: {
  status: TradeListingStatus;
  className?: string;
}) {
  return (
    <Badge className={cn("capitalize", STATUS_CLASSES[status], className)}>{status}</Badge>
  );
}
