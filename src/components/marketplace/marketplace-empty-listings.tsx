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
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { formatMarketplaceSuggestionDescription, formatMarketplaceSuggestionType } from "./marketplace-suggestion-formatters";

export function MarketplaceEmptyListings({ view }: { view: MarketplaceView }) {
  return (
    <div className="py-12 text-center text-muted-foreground">
      {view.isSavedTab && view.savedItemsHydrated && view.savedItems.length === 0 ? (
        <div className="mx-auto max-w-md space-y-3">
          <p className="font-medium text-foreground">No saved items yet</p>
          <p className="text-sm">
            {!signInEnabled
              ? "Saved items aren't available yet."
              : view.savedAuthStatus === "signed-out"
              ? "Sign in to sync a watchlist, or save items on this device from market rows."
              : "Save items from market rows or item pages to build your watchlist."}
          </p>
          {signInEnabled && view.savedAuthStatus === "signed-out" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => requestAuthDialog("market_saved_summary")}
            >
              Sign in/up
            </Button>
          ) : null}
        </div>
      ) : view.isSavedTab ? (
        "No saved items match these filters."
      ) : (
        "No listings found"
      )}
    </div>
  );
}

