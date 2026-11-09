"use client";

import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ListingRow } from "@/components/item/item-listing-row";
import { SortableHeader, type SortColumn, type SortDirection } from "@/components/shared/sortable-header";
import { cn } from "@/lib/utils";
import type { ItemStats } from "@/lib/supabase";
import type { Listing } from "@/lib/wynnventory";
import type { StatContribution } from "@/lib/price-prediction";
import type { ListingFilter } from "./use-item-detail-view";

interface ItemListingsTableProps {
  listings: Listing[];
  state: {
    isEquipment: boolean;
    hasMore?: boolean;
    isLoadingMore?: boolean;
    isSortLoading?: boolean;
    isLoading?: boolean;
  };
  stats: ItemStats | null;
  getSuggestedListingPrice: (listing: Listing) => number | null;
  getListingContributions?: (listing: Listing) => StatContribution[] | null;
  getListingBaselinePrice?: (listing: Listing) => number | null;
  getListingRerollAdjustment?: (listing: Listing) => number | null;
  getListingShinyAdjustment?: (listing: Listing) => number | null;
  totalQuantity: number;
  totalListingCount: number;
  onLoadMore?: () => void;
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
  listingFilter: ListingFilter;
  onListingFilterChange: (filter: ListingFilter) => void;
}

export const ItemListingsTable = ({
  listings,
  state,
  stats,
  getSuggestedListingPrice,
  getListingContributions,
  getListingBaselinePrice,
  getListingRerollAdjustment,
  getListingShinyAdjustment,
  totalQuantity,
  totalListingCount,
  onLoadMore,
  sortColumn,
  sortDirection,
  onSort,
  listingFilter,
  onListingFilterChange,
}: ItemListingsTableProps) => {
  const { isEquipment, hasMore, isLoadingMore, isSortLoading, isLoading } = state;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Last 48h</h2>
        {isEquipment && (
          <div
            className="inline-flex items-center rounded-md border border-border bg-card p-1"
            aria-label="Listing identification filter"
          >
            <Button
              type="button"
              variant={listingFilter === "all" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => onListingFilterChange("all")}
              aria-pressed={listingFilter === "all"}
            >
              All
            </Button>
            <Button
              type="button"
              variant={listingFilter === "id" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => onListingFilterChange("id")}
              aria-pressed={listingFilter === "id"}
            >
              ID
            </Button>
            <Button
              type="button"
              variant={listingFilter === "unid" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => onListingFilterChange("unid")}
              aria-pressed={listingFilter === "unid"}
            >
              <Lock className="size-3" aria-hidden="true" />
              Unid
            </Button>
          </div>
        )}
        {totalListingCount > 0 && (
          <span className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
            <span>{totalQuantity.toLocaleString()} items</span>
            <span>·</span>
            <span>{totalListingCount} listings</span>
          </span>
        )}
      </div>

      {isLoading && listings.length === 0 ? (
        <Card className="overflow-hidden py-0">
          <div className="space-y-0 divide-y divide-border">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex items-center gap-4 px-4 py-3">
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </Card>
      ) : isSortLoading && listings.length === 0 ? (
        <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin mr-2" />
          Loading...
        </div>
      ) : listings.length > 0 ? (
        <Card className="overflow-hidden py-0">
          <div className="max-h-[600px] overflow-y-auto overflow-x-auto lg:overflow-x-visible">
            {isEquipment ? (
              <div className="sticky top-0 z-10 grid gap-4 border-b border-border bg-card px-4 py-2 grid-cols-[1fr_minmax(100px,auto)_minmax(100px,auto)_minmax(80px,auto)_minmax(80px,auto)] min-w-[720px]">
                <SortableHeader
                  column="stats"
                  label="Stats"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-start"
                />
                <SortableHeader
                  column="roll"
                  label="Roll %"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-start text-left"
                />
                <SortableHeader
                  column="price"
                  label="Price"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-end text-right"
                />
                <SortableHeader
                  column="qty"
                  label="Qty"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-end text-right"
                />
                <SortableHeader
                  column="time"
                  label="Time"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-end"
                />
              </div>
            ) : (
              <div className="sticky top-0 z-10 grid gap-4 border-b border-border bg-card px-4 py-2 grid-cols-[minmax(100px,120px)_minmax(80px,100px)_minmax(80px,auto)] min-w-[300px]">
                <SortableHeader
                  column="price"
                  label="Price"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-start"
                />
                <SortableHeader
                  column="qty"
                  label="Qty"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-end text-right"
                />
                <SortableHeader
                  column="time"
                  label="Time"
                  currentSort={sortColumn}
                  currentDirection={sortDirection}
                  onSort={onSort}
                  className="justify-end"
                />
              </div>
            )}
            <div className={cn(isSortLoading && "opacity-50 pointer-events-none transition-opacity")}>
              {listings.map((listing) => {
                const unidentifiedSuggested =
                  stats?.unidentified_average_price ?? stats?.unidentified_average_mid_80_percent_price ?? null;
                const suggestedPrice =
                  listing.unidentified === true ? unidentifiedSuggested : getSuggestedListingPrice(listing);
                const contributions = getListingContributions?.(listing) ?? null;
                const baselinePrice = getListingBaselinePrice?.(listing) ?? null;
                const rerollAdjustment = getListingRerollAdjustment?.(listing) ?? null;
                const shinyAdjustment = getListingShinyAdjustment?.(listing) ?? null;
                const variancePercent =
                  suggestedPrice && Number.isFinite(listing.listing_price) && listing.listing_price > 0
                    ? ((listing.listing_price - suggestedPrice) / suggestedPrice) * 100
                    : null;
                return (
                  <ListingRow
                    key={`${listing.hash_code}:${listing.timestamp}`}
                    listing={listing}
                    isEquipment={isEquipment}
                    suggestedPrice={suggestedPrice}
                    variancePercent={variancePercent}
                    statContributions={contributions}
                    baselinePrice={baselinePrice}
                    rerollAdjustment={rerollAdjustment}
                    shinyAdjustment={shinyAdjustment}
                    copyablePrices
                  />
                );
              })}
            </div>
            {hasMore && (
              <div className="flex justify-center border-t border-border py-3">
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={isLoadingMore}
                  className="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors disabled:opacity-50"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    `Load more (${listings.length} of ${totalListingCount})`
                  )}
                </button>
              </div>
            )}
          </div>
        </Card>
      ) : (
        <div className="rounded-lg border border-dashed py-12 text-center text-muted-foreground">
          <p className="text-base">
            {listingFilter === "unid"
              ? "No unidentified listings in the last 48 hours"
              : listingFilter === "id"
                ? "No identified listings in the last 48 hours"
                : "No listings in the last 48 hours"}
          </p>
          <p className="mt-1 text-sm">Check back later or browse other items</p>
        </div>
      )}
    </div>
  );
};
