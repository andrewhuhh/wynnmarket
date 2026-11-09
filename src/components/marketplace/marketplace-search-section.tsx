import type { MarketplaceView } from "./use-marketplace-view";
import { MarketplaceSuggestionRow } from "./marketplace-suggestion-row";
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

export function MarketplaceSearchSection({ view }: { view: MarketplaceView }) {
  return (
    <div className="mb-6 space-y-3">
      <form
        className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
        onSubmit={view.handleSearchSubmit}
      >
        <Autocomplete
          items={view.filteredSuggestions}
          filter={null}
          itemToStringValue={(item) => (item as Item).name}
          value={view.searchInput}
          onValueChange={view.handleSearchInputChange}
          open={view.isSearchOpen && view.shouldShowSuggestions}
          onOpenChange={view.setIsSearchOpen}
          onItemHighlighted={(value) => view.handleSearchHighlight(value as Item | undefined)}
        >
          <div className="relative min-w-0 flex-1">
            <AutocompleteInput
              aria-label="Search for an item"
              placeholder="Search for an item..."
              onFocus={() => view.setIsSearchOpen(true)}
              className={cn("border-border shadow-xs", view.hasActiveSearch ? "pr-9" : "")}
            />
            {view.hasActiveSearch ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Clear search"
                onClick={view.handleClearSearch}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
          <AutocompleteContent align="start" sideOffset={8}>
            {view.isItemsLoading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={`suggestion-loading-${index}`} className="h-14 w-full" />
                ))}
              </div>
            ) : view.itemsError ? (
              <div className="p-4 text-sm text-destructive">{view.itemsError}</div>
            ) : (
              <>
                {view.filteredSuggestions.length === 0 && (
                  <AutocompleteEmpty className="p-4 text-sm text-muted-foreground">
                    No items found for that search.
                  </AutocompleteEmpty>
                )}
                <AutocompleteList className="divide-y divide-border/50">
                  {view.filteredSuggestions.map((item) => (
                    <MarketplaceSuggestionRow
                      key={item.id}
                      item={item}
                      onSelect={view.handleSuggestionSelect}
                    />
                  ))}
                </AutocompleteList>
              </>
            )}
          </AutocompleteContent>
        </Autocomplete>
        <Button
          type="submit"
          disabled={!view.hasSearchInput || view.isItemsLoading}
          className="w-full sm:w-auto"
        >
          Search
        </Button>
      </form>
    </div>
  );
}

