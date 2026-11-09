import type { MarketplaceView } from "./use-marketplace-view";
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
import { getMarketGridStyle, type MarketColumnId } from "./market-columns";

export function MarketplaceListingSkeletonRow({
  visibleColumns,
}: {
  visibleColumns: MarketColumnId[];
}) {
  return (
    <div
      className="grid items-center gap-4 border-b border-border/50 px-4 py-3"
      style={getMarketGridStyle(visibleColumns.length)}
    >
      <div className="flex min-w-0 items-center gap-4">
        <Skeleton className="size-12 rounded-sm" />
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
      {visibleColumns.map((column) => (
        <div key={column} className="flex items-end justify-end">
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  );
}
