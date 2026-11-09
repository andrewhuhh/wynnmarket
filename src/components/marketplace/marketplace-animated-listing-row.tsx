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

export function MarketplaceAnimatedListingRow({
  entry,
  view,
}: {
  entry: MarketplaceView["itemEntries"][number];
  view: MarketplaceView;
}) {
  return (
    <div>
      <MarketplaceListingGroup
        item={entry.item}
        listingSummary={entry.listingSummary}
        avg30d={entry.item.avg_30d ?? null}
        recentDayLow={entry.displayUnidAvg}
        emaPrice={entry.recentStats?.emaPrice ?? null}
        activeTab={view.activeTab}
        returnQuery={view.marketQuery}
        isStatsLoading={view.isStatsLoading && entry.recentStats === undefined}
        saved={view.savedItemsHydrated && view.isItemSaved(entry.item.name)}
        minUnidPrice={entry.minUnidPrice}
        visibleColumns={view.visibleColumns}
      />
    </div>
  );
}
