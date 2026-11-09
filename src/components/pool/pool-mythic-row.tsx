"use client";

import Link from "next/link";
import { ItemIcon } from "@/components/item/item-icon";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { formatShinyStat, isPoolConsumable, type PoolMythicItem } from "@/lib/pool-data";
import { trackEvent } from "@/lib/analytics";
import { cn, getItemImageUrl, getRarityTextClass } from "@/lib/utils";
import { UnidIcon } from "@/components/shared/unid-icon";

function formatTypeLabel(type: string) {
  return type
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getPriceKey(item: PoolMythicItem) {
  return item.priceKey ?? item.name;
}

function PoolItemName({ item, pool }: { item: PoolMythicItem; pool?: "loot" | "raid" }) {
  const rarity = item.rarity ?? "Mythic";
  const rarityClass = getRarityTextClass(rarity);
  const shinyStatLabel = item.shinyStat ? formatShinyStat(item.shinyStat) : null;

  return (
    <span className={cn("flex min-w-0 items-center gap-1 font-medium", rarityClass)}>
      <span className="truncate">{item.name}</span>
      {pool === "loot" && isPoolConsumable(item) && item.amount ? (
        <span
          className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground"
          aria-label={`${item.amount} in pool`}
        >
          ×{item.amount}
        </span>
      ) : null}
      {item.shiny ? (
        <span className="shrink-0" aria-label="Shiny">
          *
        </span>
      ) : null}
      {shinyStatLabel ? (
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          {shinyStatLabel}
        </span>
      ) : null}
    </span>
  );
}

interface PoolItemLinkProps {
  item: PoolMythicItem;
  price?: number | null;
  showPrice: boolean;
  pool?: "loot" | "raid";
  region?: string;
}

function trackPoolItemClick(item: PoolMythicItem, pool?: "loot" | "raid", region?: string) {
  trackEvent(
    "pool_item_clicked",
    {
      pool: pool ?? "unknown",
      region: region ?? null,
      item_name: item.name,
      item_rarity: item.rarity ?? null,
      item_type: item.type,
    },
    { createPersonProfile: true }
  );
}

function PoolCompactItemLink({ item, price = null, showPrice, pool, region }: PoolItemLinkProps) {
  return (
    <Link
      href={`/items/${encodeURIComponent(item.name)}`}
      className="flex min-w-0 items-center gap-2 rounded-md border border-border/60 bg-card px-2.5 py-2 text-sm transition-colors hover:bg-border"
      onClick={() => trackPoolItemClick(item, pool, region)}
    >
      <ItemIcon
        src={getItemImageUrl(item.icon, item.name)}
        alt=""
        size="size-8"
        className="shrink-0 rounded-sm"
      />
      <span className="min-w-0 flex-1">
        <PoolItemName item={item} pool={pool} />
        <span className="block truncate text-[11px] uppercase text-muted-foreground">
          {formatTypeLabel(item.type)}
        </span>
      </span>
      {showPrice ? (
        <PriceDisplay
          price={price}
          className="shrink-0 justify-end text-right text-xs font-medium"
          iconSize={12}
        />
      ) : null}
    </Link>
  );
}

function PoolGridItemLink({ item, price = null, showPrice, pool, region }: PoolItemLinkProps) {
  return (
    <Link
      href={`/items/${encodeURIComponent(item.name)}`}
      className="flex min-w-0 items-center gap-3 rounded-md border border-border/60 bg-card px-3 py-3 transition-colors hover:bg-border"
      onClick={() => trackPoolItemClick(item, pool, region)}
    >
      <ItemIcon
        src={getItemImageUrl(item.icon, item.name)}
        alt=""
        size="size-10"
        className="shrink-0 rounded-sm"
      />
      <span className="min-w-0 flex-1">
        <PoolItemName item={item} pool={pool} />
        <span className="block truncate text-xs uppercase text-muted-foreground">
          {formatTypeLabel(item.type)}
        </span>
      </span>
      {showPrice ? (
        <PriceDisplay
          price={price}
          className="shrink-0 justify-end text-right text-sm font-medium"
          iconSize={14}
        />
      ) : null}
    </Link>
  );
}

interface PoolItemsDisplayProps {
  items: PoolMythicItem[];
  prices?: Record<string, number | null | undefined>;
  showPrice?: boolean;
  columns?: "single" | "triple";
  pool?: "loot" | "raid";
  region?: string;
}

export function PoolItemsDisplay({
  items,
  prices = {},
  showPrice = true,
  columns = "triple",
  pool,
  region,
}: PoolItemsDisplayProps) {
  if (items.length === 0) return null;

  return (
    <div
      className={cn(
        "grid min-w-0 gap-2 px-4 py-3",
        columns === "single" ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
      )}
    >
      {items.map((item, index) => (
        <PoolCompactItemLink
          key={`${item.name}-${item.shiny ? "shiny" : "normal"}-${index}`}
          item={item}
          price={prices[getPriceKey(item)] ?? null}
          showPrice={showPrice}
          pool={pool}
          region={region}
        />
      ))}
    </div>
  );
}

interface PoolMythicRowProps {
  item: PoolMythicItem;
  price?: number | null;
  showPrice?: boolean;
  className?: string;
  pool?: "loot" | "raid";
  region?: string;
}

export function PoolMythicRow({
  item,
  price = null,
  showPrice = true,
  className,
  pool,
  region,
}: PoolMythicRowProps) {
  return (
    <li className={cn("border-b border-border/40 last:border-b-0", className)}>
      <PoolGridItemLink item={item} price={price} showPrice={showPrice} pool={pool} region={region} />
    </li>
  );
}

interface PoolMythicListHeaderProps {
  showPrice?: boolean;
}

export function PoolMythicListHeader({ showPrice = true }: PoolMythicListHeaderProps) {
  return (
    <div
      className={cn(
        "grid items-center gap-x-3 border-b border-border/60 bg-card px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground shadow-[0_-1px_0_hsl(var(--border))]",
        showPrice ? "grid-cols-[minmax(0,1fr)_7rem]" : "grid-cols-[minmax(0,1fr)]"
      )}
    >
      <span>Item</span>
      {showPrice ? (
        <span className="inline-flex items-center justify-end gap-1 text-right">
          <UnidIcon />
          Avg unid
        </span>
      ) : null}
    </div>
  );
}
