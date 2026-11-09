import type { MarketplaceView } from "./use-marketplace-view";
import { AnimatePresence } from "motion/react";
import { MarketplaceListingsHeader } from "./marketplace-listings-header";
import { MarketplaceListingSkeletonRow } from "./marketplace-listing-skeleton-row";
import { MarketplaceEmptyListings } from "./marketplace-empty-listings";
import { MarketplaceAnimatedListingRow } from "./marketplace-animated-listing-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Filters } from "@/components/shared/filters";
import { MobileFiltersTrigger } from "@/components/marketplace/mobile-filters-trigger";
import { MarketplaceSidebar } from "@/components/marketplace/marketplace-sidebar";
import { MarketplaceListingGroup } from "@/components/marketplace/marketplace-listing-group";
import { SortableHeader } from "@/components/shared/sortable-header";
import { Autocomplete, AutocompleteContent, AutocompleteEmpty, AutocompleteInput, AutocompleteItem, AutocompleteList } from "@/components/ui/autocomplete";
import { ItemIcon } from "@/components/item/item-icon";
import { getItemCategory } from "@/lib/item-categories";
import { cn, getItemImageUrl, getRarityBorderClass, getRarityTextClass } from "@/lib/utils";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Item } from "@/lib/supabase";
import type { ItemPageEntry } from "@/lib/server-data";
import { formatMarketplaceSuggestionDescription, formatMarketplaceSuggestionType } from "./marketplace-suggestion-formatters";

export function MarketplaceListingsSection({ view }: { view: MarketplaceView }) {
  return (
    <>
      {view.isSavedTab && view.savedMissing.length > 0 ? (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
          {view.savedMissing.length} saved{" "}
          {view.savedMissing.length === 1 ? "item is" : "items are"} no longer in the market index.
        </div>
      ) : null}
      {view.error ? (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          Market data refresh failed. Showing the latest available results.
          <span className="mt-1 block text-xs opacity-80">{view.error}</span>
        </div>
      ) : null}
      <div className="w-full max-w-full divide-y divide-border/50 overflow-x-auto">
        <MarketplaceListingsHeader view={view} />
        {view.isTableLoading ? (
          Array.from({ length: 10 }).map((_, index) => (
            <MarketplaceListingSkeletonRow
              key={`market-row-loading-${index}`}
              visibleColumns={
                view.activeTab === "newly-listed"
                  ? ["unidAvg", "fairPrice", "quantity"]
                  : view.visibleColumns
              }
            />
          ))
        ) : view.itemEntries.length === 0 ? (
          <MarketplaceEmptyListings view={view} />
        ) : (
          <AnimatePresence>
            {view.itemEntries.map((entry) => (
              <MarketplaceAnimatedListingRow
                key={[
                  entry.item.id,
                  entry.listingSummary?.latestShinyStat ?? "normal",
                ].join(":")}
                entry={entry}
                view={view}
              />
            ))}
          </AnimatePresence>
        )}
      </div>
    </>
  );
}
