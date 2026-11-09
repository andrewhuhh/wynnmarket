"use client";

import { memo } from "react";
import Image from "next/image";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { Badge } from "@/components/ui/badge";
import { getItemImageUrl, getRarityTextClass, getRollClass, isNewItem, cn, timeAgo } from "@/lib/utils";
import { prefetchItemData, cancelPrefetch } from "@/lib/item-prefetch";
import { getItemCategory, isRollBearingCategory } from "@/lib/item-categories";
import { ItemIcon } from "@/components/item/item-icon";
import { trackEvent } from "@/lib/analytics";
import type { Item } from "@/lib/supabase";
import type { TabType } from "@/components/marketplace/marketplace-tabs";
import { formatShinyStat } from "@/lib/shiny-stat";
import Link from "next/link";
import {
  MARKET_COLUMN_DEFS,
  getMarketGridStyle,
  type MarketColumnId,
} from "@/components/marketplace/market-columns";

type ItemDisplay = Pick<
  Item,
  "id" | "name" | "tier" | "rarity" | "type" | "item_type" | "category" | "icon_format" | "icon_value" | "level_min" | "first_seen"
>;

export interface ListingSummary {
  minPrice: number | null;
  maxPrice: number | null;
  latestListingPrice?: number | null;
  latestOverallRoll?: number | null;
  latestShinyStat?: string | null;
  quantity: number;
  listingCount: number;
  lastListedAt: string | null;
  icon: { format: string; value: string } | null;
  itemType: string | null;
}

interface MarketplaceListingGroupProps {
  item: ItemDisplay;
  listingSummary: ListingSummary | null;
  avg30d?: number | null;
  recentDayLow?: number | null;
  emaPrice?: number | null;
  activeTab?: TabType;
  returnQuery?: string;
  isStatsLoading?: boolean;
  saved?: boolean;
  minUnidPrice: number | null;
  visibleColumns: MarketColumnId[];
}

function MarketplaceListingGroupComponent({
  item,
  listingSummary,
  avg30d,
  recentDayLow,
  emaPrice,
  activeTab = "popular",
  returnQuery,
  isStatsLoading = false,
  saved = false,
  minUnidPrice,
  visibleColumns,
}: MarketplaceListingGroupProps) {
  const hasListings = Boolean(listingSummary?.listingCount);
  const category = getItemCategory(item);
  const isEquipment = isRollBearingCategory(category);
  // Use icon from item (items table) instead of listingSummary (listings table)
  const itemIcon =
    item.icon_format && item.icon_value
      ? { format: item.icon_format, value: item.icon_value }
      : null;
  const imageUrl = getItemImageUrl(itemIcon, item.name, item.item_type);
  const quantity = listingSummary?.quantity ?? 0;
  const listingCount = listingSummary?.listingCount ?? 0;
  const latestOverallRoll = listingSummary?.latestOverallRoll ?? null;
  const latestShinyStat = listingSummary?.latestShinyStat ?? null;
  const shinyStatLabel = formatShinyStat(latestShinyStat);
  const shouldShowRollPercent = activeTab === "newly-listed";
  const shouldShowTimeAgo = activeTab === "newly-listed";
  const renderedColumns =
    activeTab === "newly-listed"
      ? (["unidAvg", "fairPrice", "quantity"] as MarketColumnId[])
      : visibleColumns;

  // Format type: remove brackets and capitalize first letter
  // For enhancers, mounts, and keys, always show category label instead of the actual type
  const formattedType = category === "enhancer"
    ? "Enhancer"
    : category === "mount"
    ? "Mount"
    : category === "emerald-pouch"
    ? "Emerald Pouch"
    : category === "currency"
    ? "Currency"
    : category === "tome"
    ? "Tome"
    : category === "key"
    ? "Dungeon Key"
    : item.type
    ? (() => {
        const cleaned = item.type!.replace(/[\[\]]/g, "");
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
      })()
    : null;
  const levelLabel = item.level_min ? `Lv. ${item.level_min}` : null;
  const rarityLabel =
    item.rarity && item.rarity.toLowerCase() !== "normal" ? item.rarity : null;
  const detailParts = [levelLabel, rarityLabel, formattedType].filter(Boolean);

  const linkHref = returnQuery
    ? `/items/${encodeURIComponent(item.name)}?return=${encodeURIComponent(returnQuery)}`
    : `/items/${encodeURIComponent(item.name)}`;
  const trackItemClick = (source: "icon" | "name") => {
    trackEvent(
      "market_item_clicked",
      {
        item_name: item.name,
        item_rarity: item.rarity ?? null,
        item_type: item.type ?? null,
        active_tab: activeTab,
        has_listings: hasListings,
        is_saved: saved,
        source,
      },
      { createPersonProfile: true }
    );
  };

  return (
    <div
      className="group/market-row relative grid items-center gap-4 border-b border-border/50 px-4 py-3 transition-colors hover:bg-muted/25"
      style={getMarketGridStyle(renderedColumns.length)}
      onMouseEnter={() => prefetchItemData(item.name)}
      onMouseLeave={() => cancelPrefetch(item.name)}
      onFocus={() => prefetchItemData(item.name)}
      onBlur={() => cancelPrefetch(item.name)}
    >
      {/* Item Name with Icon */}
      <div className="flex items-center gap-4 min-w-0">
        <div className="relative size-12 shrink-0">
          <Link
            href={linkHref}
            className="block rounded-md outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]"
            aria-label={item.name}
            onClick={() => trackItemClick("icon")}
          >
            <ItemIcon src={imageUrl} alt={item.name} size="size-12" category={getItemCategory(item)} />
          </Link>
        </div>

        {/* Item Name */}
        <Link
          href={linkHref}
          className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]"
          onClick={() => trackItemClick("name")}
        >
          <div className="min-w-0">
            <span className="flex items-center gap-1.5 font-medium">
              {item.name}
              {saved ? (
                <Image
                  src="/category-icons/heart.png"
                  alt="Saved item"
                  width={16}
                  height={16}
                  className="size-3.5 shrink-0 object-contain [image-rendering:pixelated]"
                />
              ) : null}
              {isNewItem(item.first_seen) && (
                <Badge className="bg-emerald-500/15 text-emerald-500 text-[10px] px-1.5 py-0 leading-4 font-semibold">
                  NEW
                </Badge>
              )}
            </span>
            {(detailParts.length > 0 || (activeTab === "newly-listed" && latestShinyStat)) && (
              <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5">
                {detailParts.length > 0 ? (
                  <span
                    className={cn(
                      "text-xs font-medium",
                      getRarityTextClass(rarityLabel ? item.rarity : null, "text-muted-foreground")
                    )}
                  >
                    {detailParts.join(" ")}
                  </span>
                ) : null}
                {activeTab === "newly-listed" && latestShinyStat ? (
                  <Badge className="bg-amber-500/15 px-1.5 py-0 text-[10px] font-semibold leading-4 text-amber-600 dark:text-amber-300">
                    Shiny{shinyStatLabel ? `: ${shinyStatLabel}` : ""}
                  </Badge>
                ) : null}
              </div>
            )}
          </div>
        </Link>
      </div>

      {MARKET_COLUMN_DEFS.filter((column) => renderedColumns.includes(column.id)).map(
        (column) => {
          if (column.id === "unidAvg") {
            return (
              <div key={column.id} className="flex items-end justify-end text-right">
                <PriceDisplay
                  price={recentDayLow ?? null}
                  className="font-semibold text-price-primary"
                  isLoading={isStatsLoading}
                  copyable
                  roundedComposite
                />
              </div>
            );
          }
          if (column.id === "unidMin") {
            return (
              <div key={column.id} className="flex items-end justify-end text-right">
                <PriceDisplay
                  price={minUnidPrice}
                  className="text-sm font-semibold text-price-primary"
                  copyable
                  roundedComposite
                />
              </div>
            );
          }
          if (column.id === "fairPrice") {
            return (
              <div key={column.id} className="flex items-end justify-end text-right">
                {shouldShowTimeAgo ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {listingSummary?.lastListedAt ? timeAgo(listingSummary.lastListedAt) : "-"}
                  </span>
                ) : (
                  <PriceDisplay
                    price={emaPrice ?? avg30d ?? null}
                    className="text-sm text-muted-foreground"
                    iconSize={14}
                    copyable
                    roundedComposite
                  />
                )}
              </div>
            );
          }
          return (
            <div key={column.id} className="text-right tabular-nums">
              {shouldShowRollPercent ? (
                isEquipment && typeof latestOverallRoll === "number" ? (
                  <span className={cn("text-sm font-semibold", getRollClass(latestOverallRoll))}>
                    {latestOverallRoll.toFixed(1)}%
                  </span>
                ) : null
              ) : hasListings ? (
                isEquipment ? (
                  <span className="text-sm text-muted-foreground">{listingCount.toLocaleString()}</span>
                ) : (
                  <>
                    <span className="text-sm text-muted-foreground">{listingCount.toLocaleString()}</span>
                    <span className="block text-xs text-muted-foreground/60">{quantity.toLocaleString()}</span>
                  </>
                )
              ) : (
                <span className="text-sm text-muted-foreground">-</span>
              )}
            </div>
          );
        }
      )}

    </div>
  );
}

export const MarketplaceListingGroup = memo(
  MarketplaceListingGroupComponent,
  (prev, next) => {
    return (
      prev.item.id === next.item.id &&
      prev.item.name === next.item.name &&
      prev.item.first_seen === next.item.first_seen &&
      prev.listingSummary?.minPrice === next.listingSummary?.minPrice &&
      prev.listingSummary?.maxPrice === next.listingSummary?.maxPrice &&
      prev.listingSummary?.latestListingPrice === next.listingSummary?.latestListingPrice &&
      prev.listingSummary?.latestOverallRoll === next.listingSummary?.latestOverallRoll &&
      prev.listingSummary?.latestShinyStat === next.listingSummary?.latestShinyStat &&
      prev.listingSummary?.listingCount === next.listingSummary?.listingCount &&
      prev.listingSummary?.lastListedAt === next.listingSummary?.lastListedAt &&
      prev.avg30d === next.avg30d &&
      prev.recentDayLow === next.recentDayLow &&
      prev.emaPrice === next.emaPrice &&
      prev.activeTab === next.activeTab &&
      prev.returnQuery === next.returnQuery &&
      prev.isStatsLoading === next.isStatsLoading &&
      prev.saved === next.saved
      && prev.minUnidPrice === next.minUnidPrice
      && prev.visibleColumns.join() === next.visibleColumns.join()
    );
  }
);
