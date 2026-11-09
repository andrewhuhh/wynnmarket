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
import { requestAuthDialog } from "@/lib/auth-dialog-events";
import { formatMarketplaceSuggestionDescription, formatMarketplaceSuggestionType } from "./marketplace-suggestion-formatters";
import { trackEvent } from "@/lib/analytics";

export function MarketplaceMobileFilters({ view }: { view: MarketplaceView }) {
  return (
    <MobileFiltersTrigger active={view.hasActiveFilters}>
      <Filters
        rarity={view.rarity}
        onRarityChange={(nextRarity) => {
          view.setRarity(nextRarity);
          view.handleFilterChange();
        }}
        classFilters={view.classFilters}
        onClassChange={(nextClassFilters) => {
          view.setClassFilters(nextClassFilters);
          view.handleFilterChange();
        }}
        minPrice={view.minPrice}
        onMinPriceChange={(nextMinPrice) => {
          view.setMinPrice(nextMinPrice);
          view.handleFilterChange();
        }}
        maxPrice={view.maxPrice}
        onMaxPriceChange={(nextMaxPrice) => {
          view.setMaxPrice(nextMaxPrice);
          view.handleFilterChange();
        }}
        minLevel={view.minLevel}
        onMinLevelChange={(nextMinLevel) => {
          view.setMinLevel(nextMinLevel);
          view.handleFilterChange();
        }}
        maxLevel={view.maxLevel}
        onMaxLevelChange={(nextMaxLevel) => {
          view.setMaxLevel(nextMaxLevel);
          view.handleFilterChange();
        }}
        priceRange={view.priceRange}
        category={view.category}
        onCategoryChange={(nextCategory) => {
          view.setCategory(nextCategory);
          if (nextCategory !== "crafting-material") view.setQualityTier(null);
          view.setType([]);
          view.handleFilterChange();
        }}
        qualityTier={view.qualityTier}
        onQualityTierChange={(tier) => {
          view.setQualityTier(tier);
          view.handleFilterChange();
        }}
        hideCategory={false}
        playerCharacters={view.playerCharacters}
        selectedPlayerCharacterId={view.selectedPlayerCharacterId}
        onPlayerCharacterSelect={view.handlePlayerCharacterSelect}
        playerFilterAuthStatus={view.playerFilterAuthStatus}
        playerFilterSummary={view.playerFilterSummary}
        onRequestPlayerFilterSignIn={() => requestAuthDialog("market_player_filter")}
        onClearAll={view.handleClearAllFilters}
        priceTarget={view.priceTarget}
        onPriceTargetChange={(target) => {
          trackEvent("market_price_target_changed", { target });
          view.setPriceTarget(target);
          view.handleFilterChange();
        }}
      />
    </MobileFiltersTrigger>
  );
}
