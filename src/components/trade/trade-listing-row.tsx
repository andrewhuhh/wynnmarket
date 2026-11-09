"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ItemIcon } from "@/components/item/item-icon";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { TradeSideBadge } from "@/components/trade/trade-badges";
import { WynnItemTooltip } from "@/components/trade/wynn-item-tooltip";
import { fetchTradeItem, getPlayerHeadUrl } from "@/components/trade/trade-utils";
import type { OfficialItemData } from "@/app/items/[name]/types";
import type { TradeListing } from "@/lib/trade-board";
import { cn, getRarityTextClass, timeAgo } from "@/lib/utils";
import { UnidIcon } from "@/components/shared/unid-icon";

export const TRADE_ROW_GRID =
  "grid-cols-[minmax(210px,1.4fr)_minmax(100px,auto)_minmax(110px,auto)_minmax(60px,auto)_minmax(60px,auto)]";
export const TRADE_ROW_MIN_W = "min-w-[640px]";

function formatListingType(type: string | null): string | null {
  if (!type) return null;
  const cleaned = type.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase() : null;
}

function getRankBorderColor(rank: string | null | undefined): string {
  if (!rank) return "border-muted-foreground/30";
  const normalized = rank.toLowerCase();
  if (normalized.includes("champion")) return "border-[#ffaa00]";
  if (normalized.includes("hero")) return "border-[#00aaff]";
  if (normalized.includes("vip") || normalized.includes("vip+")) return "border-[#55ff55]";
  return "border-muted-foreground/30";
}

function TradeStatSummary({ listing }: { listing: TradeListing }) {
  if (listing.shiny_stat) {
    return (
      <Badge className="bg-amber-500/15 text-xs font-semibold text-amber-600 dark:text-amber-300">
        Shiny
      </Badge>
    );
  }
  if (listing.unidentified) {
    return (
      <Badge variant="secondary" className="text-xs">
        <UnidIcon className="size-2.5" />
        Unid
      </Badge>
    );
  }
  if (typeof listing.overall_roll === "number" && listing.overall_roll > 0) {
    const pct = Math.round(listing.overall_roll);
    return (
      <span
        className={cn(
          "text-sm font-semibold tabular-nums",
          pct >= 80 ? "text-[var(--roll-high)]" : pct >= 50 ? "text-[var(--roll-medium)]" : "text-[var(--roll-low)]"
        )}
      >
        {pct}%
      </span>
    );
  }
  if (listing.amount > 1) {
    return (
      <Badge variant="secondary" className="text-xs tabular-nums">
        ×{listing.amount.toLocaleString("en-US")}
      </Badge>
    );
  }
  return <span className="text-xs text-muted-foreground">-</span>;
}

function TradePriceCell({ listing }: { listing: TradeListing }) {
  if (listing.price_mode === "offers" || listing.price === null) {
    return <span className="text-sm font-semibold text-muted-foreground">Offers</span>;
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <PriceDisplay price={listing.price} className="font-semibold" />
      {listing.price_mode === "negotiable" ? (
        <span className="text-xs text-muted-foreground">OBO</span>
      ) : null}
    </span>
  );
}

function TradeListerCell({ listing }: { listing: TradeListing }) {
  return (
    <span className="flex items-center justify-end">
      <Image
        src={getPlayerHeadUrl(listing.lister_uuid)}
        alt=""
        width={28}
        height={28}
        className={cn(
          "size-7 shrink-0 rounded-sm [image-rendering:pixelated] border-2 bg-muted/40",
          getRankBorderColor(listing.lister_rank)
        )}
        unoptimized
      />
    </span>
  );
}

interface TradeListingRowProps {
  listing: TradeListing;
  onClick?: (listing: TradeListing) => void;
}

export function TradeListingRow({ listing, onClick }: TradeListingRowProps) {
  const [officialData, setOfficialData] = useState<OfficialItemData | null | undefined>(undefined);
  const typeLabel = formatListingType(listing.type);

  const handleTooltipOpen = (open: boolean) => {
    if (!open || officialData !== undefined) return;
    void fetchTradeItem(listing.display_name).then((item) => {
      setOfficialData(item?.official_data ?? null);
    });
  };

  return (
    <Link
      href={`/trade/listing/${listing.id}`}
      onClick={() => onClick?.(listing)}
      className={cn(
        "grid items-center gap-4 border-b border-border/50 px-4 py-3 text-sm transition-colors last:border-b-0 hover:bg-muted/25",
        TRADE_ROW_GRID,
        TRADE_ROW_MIN_W
      )}
    >
      <Tooltip onOpenChange={handleTooltipOpen}>
        <TooltipTrigger asChild>
          <span className="flex min-w-0 items-center gap-3">
            <ItemIcon
              src={listing.icon_url}
              alt={listing.display_name}
              size="size-9"
              className="shrink-0 rounded-sm border bg-muted/40 p-1"
              lazy
            />
            <span className="min-w-0">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    "min-w-0 truncate font-medium",
                    getRarityTextClass(listing.rarity)
                  )}
                >
                  {listing.display_name}
                </span>
                <TradeSideBadge side={listing.side} className="shrink-0" />
              </span>
              {typeLabel ? (
                <span className="block truncate text-xs text-muted-foreground">{typeLabel}</span>
              ) : null}
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="right"
          sideOffset={12}
          className="hidden border-none bg-transparent p-0 shadow-none xl:block"
        >
          <WynnItemTooltip
            officialData={officialData ?? null}
            displayName={listing.display_name}
            rarity={listing.rarity}
            statRolls={listing.stat_rolls}
            unidentified={listing.unidentified}
            shinyStat={listing.shiny_stat}
            rerollCount={listing.reroll_count}
            iconUrl={listing.icon_url}
            showIcon
          />
        </TooltipContent>
      </Tooltip>

      <TradeStatSummary listing={listing} />

      <span className="text-right">
        <TradePriceCell listing={listing} />
      </span>

      <TradeListerCell listing={listing} />

      <span className="text-right text-xs text-muted-foreground tabular-nums">
        {timeAgo(listing.bumped_at ?? listing.created_at)}
      </span>
    </Link>
  );
}
