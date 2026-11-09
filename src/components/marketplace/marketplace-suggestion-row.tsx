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

export function MarketplaceSuggestionRow({
  item,
  onSelect,
}: {
  item: Item;
  onSelect: (item: Item) => void;
}) {
  const icon =
    item.icon_format && item.icon_value ? { format: item.icon_format, value: item.icon_value } : null;
  const imageUrl = getItemImageUrl(icon, item.name, item.item_type);
  const description = formatMarketplaceSuggestionDescription(item);

  return (
    <AutocompleteItem
      value={item}
      onClick={() => onSelect(item)}
      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <ItemIcon
          src={imageUrl}
          alt={item.name}
          size="size-10"
          category={getItemCategory(item)}
          className={cn(
            "rounded-sm border bg-muted/40 p-1",
            getRarityBorderClass(item.rarity)
          )}
        />
        <div className="min-w-0 leading-tight">
          <span className="block min-w-0 truncate font-medium text-foreground">
            {item.name}
          </span>
          {description ? (
            <span
              className={cn(
                "mt-0.5 block min-w-0 truncate text-xs font-medium",
                getRarityTextClass(item.rarity, "text-muted-foreground")
              )}
            >
              {description}
            </span>
          ) : null}
        </div>
      </div>
    </AutocompleteItem>
  );
}
