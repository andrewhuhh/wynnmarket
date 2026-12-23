"use client";

import { useEffect, useMemo, useReducer } from "react";
import Image from "next/image";
import Link from "next/link";
import { Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { AppNavigation } from "@/components/layout/app-navigation";
import { TwoColumnPageLayout } from "@/components/layout/two-column-page-layout";
import { MarketplaceListingGroup } from "@/components/marketplace/marketplace-listing-group";
import { Filters } from "@/components/shared/filters";
import {
  SortableHeader,
  type SortColumn,
  type SortDirection,
} from "@/components/shared/sortable-header";
import { UnidIcon } from "@/components/shared/unid-icon";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  getCategoryLabel,
  getItemCategory,
  getTradeMarketCategories,
  type ItemCategory,
} from "@/lib/item-categories";
import { useSavedItems } from "@/lib/saved-items";
import { cn } from "@/lib/utils";
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { trackEvent } from "@/lib/analytics";
import {
  useWynncraftConnection,
  type WynncraftCharacterOption,
} from "@/lib/wynncraft-connection-client";
import { useMediaQuery } from "@/lib/use-media-query";
import { getWynncraftClassWeaponType } from "@/lib/wynn-icons";
import { toast } from "sonner";

interface SavedItemSummary {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  item_type: string | null;
  category: string | null;
  icon_format: string | null;
  icon_value: string | null;
  first_seen: string | null;
  listing_count: number;
  last_listed_at: string | null;
  avg_30d: number | null;
  avg_price: number | null;
  trend: "rising" | "falling" | "stable" | "insufficient_data";
  volatility: number | null;
  volatility_percent: number | null;
  level_min: number | null;
}

const EQUIPMENT_TYPES: Record<
  ItemCategory,
  Array<{ value: string | null; label: string }>
> = {
  "equipment-armor": [
    { value: null, label: "All" },
    { value: "HELMET", label: "Helmet" },
    { value: "CHESTPLATE", label: "Chestplate" },
    { value: "LEGGINGS", label: "Leggings" },
    { value: "BOOTS", label: "Boots" },
  ],
  "equipment-weapon": [
    { value: null, label: "All" },
    { value: "WAND", label: "Wand" },
    { value: "SPEAR", label: "Spear" },
    { value: "BOW", label: "Bow" },
    { value: "DAGGER", label: "Dagger" },
    { value: "RELIK", label: "Relik" },
  ],
  "equipment-accessory": [
    { value: null, label: "All" },
    { value: "RING", label: "Ring" },
    { value: "BRACELET", label: "Bracelet" },
    { value: "NECKLACE", label: "Necklace" },
  ],
  "crafting-material": [],
  "crafting-ingredient": [],
  ward: [],
  charm: [],
  "gathering-tool": [],
  mount: [],
  "emerald-pouch": [],
  currency: [],
  tome: [],
  enhancer: [],
  key: [],
  other: [],
};

function resolveItemCategory(item: SavedItemSummary): ItemCategory {
  const categories = getTradeMarketCategories();
  if (item.category && categories.includes(item.category as ItemCategory)) {
    return item.category as ItemCategory;
  }

  return getItemCategory({
    name: item.name,
    type: item.type,
    item_type: item.item_type,
  });
}

interface SavedItemsResponse {
  items?: SavedItemSummary[];
  missing?: string[];
}

interface SavedSummaryState {
  summaries: SavedItemSummary[];
  missing: string[];
  loadedNamesKey: string;
}

interface SavedItemsState extends SavedSummaryState {
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
  query: string;
  category: string;
  rarity: string[];
  typeFilters: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  clearDialogOpen: boolean;
  selectedPlayerCharacterId: string;
}

type SavedItemsAction =
  | Partial<SavedItemsState>
  | ((state: SavedItemsState) => Partial<SavedItemsState>);

const initialSavedItemsState: SavedItemsState = {
  summaries: [],
  missing: [],
  loadedNamesKey: "",
  sortColumn: null,
  sortDirection: null,
  query: "",
  category: "all",
  rarity: [],
  typeFilters: [],
  minPrice: null,
  maxPrice: null,
  minLevel: null,
  maxLevel: null,
  clearDialogOpen: false,
  selectedPlayerCharacterId: "",
};

function savedItemsReducer(state: SavedItemsState, action: SavedItemsAction): SavedItemsState {
  const patch = typeof action === "function" ? action(state) : action;
  return { ...state, ...patch };
}

function useSavedItemsView() {
  const {
    items: savedItems,
    localItems,
    localOnlyItems,
    authStatus,
    hasHydrated,
    hasPendingLocalMigration,
    isAuthenticated,
    isMigrating,
    clear,
    migrateLocalItems,
  } = useSavedItems();
  const [state, dispatchSavedItems] = useReducer(savedItemsReducer, initialSavedItemsState);
  const {
    summaries,
    missing,
    loadedNamesKey,
    sortColumn,
    sortDirection,
    query,
    category,
    rarity,
    typeFilters,
    minPrice,
    maxPrice,
    minLevel,
    maxLevel,
    clearDialogOpen,
    selectedPlayerCharacterId,
  } = state;
  const { authStatus: playerFilterAuthStatus, characters: playerCharacters } =
    useWynncraftConnection();

  const savedNamesKey = useMemo(
    () => savedItems.map((item) => item.name).join("\u0000"),
    [savedItems]
  );

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- Saved item summaries depend on hydrated client saved-item state and abort on changes.
  useEffect(() => {
    if (!hasHydrated || savedItems.length === 0) return;
    const controller = new AbortController();

    fetch("/api/saved-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ names: savedItems.map((item) => item.name) }),
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Failed to fetch saved items");
        return response.json() as Promise<SavedItemsResponse>;
      })
      .then((data) => {
        dispatchSavedItems({
          summaries: data.items ?? [],
          missing: data.missing ?? [],
          loadedNamesKey: savedNamesKey,
        });
      })
      .catch((error) => {
        if ((error as Error).name !== "AbortError") {
          dispatchSavedItems({
            summaries: [],
            missing: [],
            loadedNamesKey: savedNamesKey,
          });
        }
      });

    return () => controller.abort();
  }, [hasHydrated, savedItems, savedNamesKey]);

  const savedAtByName = useMemo(
    () => new Map(savedItems.map((item) => [item.name.toLowerCase(), item.savedAt])),
    [savedItems]
  );

  const hasActiveFilters = useMemo(
    () =>
      query.trim().length > 0 ||
      category !== "all" ||
      rarity.length > 0 ||
      typeFilters.length > 0 ||
      minPrice !== null ||
      maxPrice !== null ||
      minLevel !== null ||
      maxLevel !== null ||
      selectedPlayerCharacterId.length > 0,
    [
      category,
      maxLevel,
      maxPrice,
      minLevel,
      minPrice,
      query,
      rarity,
      selectedPlayerCharacterId,
      typeFilters,
    ]
  );

  const handleCategoryChange = (value: string) => {
    dispatchSavedItems({ category: value, typeFilters: [] });
  };

  const handleClearFilters = () => {
    trackEvent("saved_filters_cleared", {
      saved_count: savedItems.length,
      has_query: query.trim().length > 0,
    });
    dispatchSavedItems({
      query: "",
      category: "all",
      rarity: [],
      typeFilters: [],
      minPrice: null,
      maxPrice: null,
      minLevel: null,
      maxLevel: null,
      selectedPlayerCharacterId: "",
    });
  };

  const selectedPlayerCharacter = useMemo(
    () => playerCharacters.find((character) => character.id === selectedPlayerCharacterId) ?? null,
    [playerCharacters, selectedPlayerCharacterId]
  );

  const playerFilterSummary = selectedPlayerCharacter
    ? `${selectedPlayerCharacter.label} Lvl. ${selectedPlayerCharacter.level}`
    : null;

  const handlePlayerCharacterSelect = (characterId: string) => {
    if (!characterId) {
      dispatchSavedItems({
        selectedPlayerCharacterId: "",
        minLevel: null,
        maxLevel: null,
        category: "all",
        typeFilters: [],
      });
      return;
    }

    const character = playerCharacters.find((option) => option.id === characterId);
    if (!character) return;
    const weaponType = getWynncraftClassWeaponType(character.classType);

    dispatchSavedItems({
      selectedPlayerCharacterId: characterId,
      minLevel: Math.max(0, character.level - 25),
      maxLevel: character.level,
      category: weaponType ? "equipment-weapon" : "all",
      typeFilters: weaponType ? [weaponType] : [],
    });
  };

  const handleSort = (column: SortColumn) => {
    dispatchSavedItems((current) => {
      if (current.sortColumn === column) {
        if (current.sortDirection === "asc") {
          return { sortDirection: "desc" };
        }
        if (current.sortDirection === "desc") {
          return { sortColumn: null, sortDirection: null };
        }
        return { sortDirection: "asc" };
      }

      return { sortColumn: column, sortDirection: "asc" };
    });
  };

  const filteredSummaries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const filtered = summaries.filter((item) => {
      const itemCategory = resolveItemCategory(item);
      const normalizedRarity = item.rarity || "Common";
      const price = item.avg_price ?? item.avg_30d ?? null;

      if (
        normalizedQuery &&
        !item.name.toLowerCase().includes(normalizedQuery) &&
        !(item.type ?? "").toLowerCase().includes(normalizedQuery) &&
        !normalizedRarity.toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }

      if (category !== "all" && itemCategory !== category) {
        return false;
      }

      if (rarity.length > 0 && !rarity.includes(normalizedRarity)) {
        return false;
      }

      if (typeFilters.length > 0 && !typeFilters.includes(item.type ?? "")) {
        return false;
      }

      if (minPrice !== null && (price === null || price < minPrice)) {
        return false;
      }

      if (maxPrice !== null && (price === null || price > maxPrice)) {
        return false;
      }

      if (minLevel !== null && (item.level_min === null || item.level_min < minLevel)) {
        return false;
      }

      if (maxLevel !== null && (item.level_min === null || item.level_min > maxLevel)) {
        return false;
      }

      return true;
    });

    return filtered.toSorted((a, b) => {
      if (sortColumn && sortDirection) {
        const direction = sortDirection === "asc" ? 1 : -1;

        if (sortColumn === "name") {
          return direction * a.name.localeCompare(b.name);
        }

        if (sortColumn === "price") {
          return direction * ((a.avg_30d ?? 0) - (b.avg_30d ?? 0));
        }

        if (sortColumn === "avgPrice") {
          return direction * ((a.avg_price ?? a.avg_30d ?? 0) - (b.avg_price ?? b.avg_30d ?? 0));
        }

        if (sortColumn === "quantity") {
          return direction * (a.listing_count - b.listing_count);
        }
      }

      const aSaved = savedAtByName.get(a.name.toLowerCase()) ?? "";
      const bSaved = savedAtByName.get(b.name.toLowerCase()) ?? "";
      return bSaved.localeCompare(aSaved);
    });
  }, [
    category,
    maxLevel,
    maxPrice,
    minLevel,
    minPrice,
    query,
    rarity,
    savedAtByName,
    sortColumn,
    sortDirection,
    summaries,
    typeFilters,
  ]);

  const hasSavedItems = hasHydrated && savedItems.length > 0;
  const isLoading = hasSavedItems && loadedNamesKey !== savedNamesKey;
  const handleClearAll = async () => {
    const count = savedItems.length;
    await clear();
    trackEvent("saved_watchlist_cleared", {
      item_count: count,
      is_authenticated: isAuthenticated,
    });
    dispatchSavedItems({ clearDialogOpen: false });
    toast.success("Watchlist cleared", {
      description: count === 1 ? "Removed 1 item" : `Removed ${count} items`,
    });
  };

  const handleImportLocalItems = async () => {
    try {
      trackEvent("saved_local_items_import_started", {
        local_only_count: localOnlyItems.length,
      });
      const importedCount = await migrateLocalItems();
      trackEvent("saved_local_items_import_succeeded", {
        imported_count: importedCount,
      });
      if (importedCount > 0) {
        toast.success("Watchlist imported", {
          description:
            importedCount === 1
              ? "Moved 1 local item to your account."
              : `Moved ${importedCount} local items to your account.`,
        });
      }
    } catch (error) {
      trackEvent("saved_local_items_import_failed", {
        error_type: error instanceof Error ? error.name || "migration_error" : "migration_error",
      });
      console.error("Failed to import local saved items:", error);
      toast.error("Import failed", {
        description: "Could not move local saved items to your account.",
      });
    }
  };

  return {
    authStatus,
    localItemsCount: localItems.length,
    localOnlyItemsCount: localOnlyItems.length,
    hasPendingLocalMigration,
    isMigrating,
    hasSavedItems,
    isAuthenticated,
    hasHydrated,
    isLoading,
    category,
    handleCategoryChange,
    rarity,
    setRarity: (nextRarity: string[]) => dispatchSavedItems({ rarity: nextRarity }),
    typeFilters,
    setTypeFilters: (nextTypeFilters: string[]) =>
      dispatchSavedItems({ typeFilters: nextTypeFilters }),
    minPrice,
    setMinPrice: (nextMinPrice: number | null) =>
      dispatchSavedItems({ minPrice: nextMinPrice }),
    maxPrice,
    setMaxPrice: (nextMaxPrice: number | null) =>
      dispatchSavedItems({ maxPrice: nextMaxPrice }),
    minLevel,
    setMinLevel: (nextMinLevel: number | null) =>
      dispatchSavedItems({ minLevel: nextMinLevel }),
    maxLevel,
    setMaxLevel: (nextMaxLevel: number | null) =>
      dispatchSavedItems({ maxLevel: nextMaxLevel }),
    playerCharacters,
    selectedPlayerCharacterId,
    handlePlayerCharacterSelect,
    playerFilterAuthStatus,
    playerFilterSummary,
    handleClearFilters,
    hasActiveFilters,
    handleImportLocalItems,
    query,
    setQuery: (nextQuery: string) => dispatchSavedItems({ query: nextQuery }),
    clearDialogOpen,
    setClearDialogOpen: (nextClearDialogOpen: boolean) =>
      dispatchSavedItems({ clearDialogOpen: nextClearDialogOpen }),
    handleClearAll,
    missing,
    filteredSummaries,
    sortColumn,
    sortDirection,
    handleSort,
  };
}

export function SavedItemsClient() {
  const view = useSavedItemsView();
  const header = (
    <header className="pt-6 pb-4 text-left md:mb-4">
      <h1 className="mb-2 text-3xl font-bold text-primary sm:text-4xl">Saved Items</h1>
      <p className="text-muted-foreground">Your saved market watchlist</p>
      <AppNavigation className="mt-4 xl:hidden" showTitle={false} />
    </header>
  );

  return (
    <TwoColumnPageLayout
      header={header}
      sidebar={
        <SavedFiltersSidebar
          category={view.category}
          onCategoryChange={view.handleCategoryChange}
          rarity={view.rarity}
          onRarityChange={view.setRarity}
          typeFilters={view.typeFilters}
          onTypeChange={view.setTypeFilters}
          minPrice={view.minPrice}
          onMinPriceChange={view.setMinPrice}
          maxPrice={view.maxPrice}
          onMaxPriceChange={view.setMaxPrice}
          minLevel={view.minLevel}
          onMinLevelChange={view.setMinLevel}
          maxLevel={view.maxLevel}
          onMaxLevelChange={view.setMaxLevel}
          playerCharacters={view.playerCharacters}
          selectedPlayerCharacterId={view.selectedPlayerCharacterId}
          onPlayerCharacterSelect={view.handlePlayerCharacterSelect}
          playerFilterAuthStatus={view.playerFilterAuthStatus}
          playerFilterSummary={view.playerFilterSummary}
          onRequestPlayerFilterSignIn={() => requestAuthDialog("saved_player_filter")}
          onClearAll={view.handleClearFilters}
        />
      }
    >
      <SavedMobileFilters
        active={view.hasActiveFilters}
        category={view.category}
        onCategoryChange={view.handleCategoryChange}
        rarity={view.rarity}
        onRarityChange={view.setRarity}
        minPrice={view.minPrice}
        onMinPriceChange={view.setMinPrice}
        maxPrice={view.maxPrice}
        onMaxPriceChange={view.setMaxPrice}
        minLevel={view.minLevel}
        onMinLevelChange={view.setMinLevel}
        maxLevel={view.maxLevel}
        onMaxLevelChange={view.setMaxLevel}
        playerCharacters={view.playerCharacters}
        selectedPlayerCharacterId={view.selectedPlayerCharacterId}
        onPlayerCharacterSelect={view.handlePlayerCharacterSelect}
        playerFilterAuthStatus={view.playerFilterAuthStatus}
        playerFilterSummary={view.playerFilterSummary}
        onRequestPlayerFilterSignIn={() => requestAuthDialog("saved_player_filter")}
        onClearAll={view.handleClearFilters}
      />
      <SavedItemsBody
        status={{
          authStatus: view.authStatus,
          localItemsCount: view.localItemsCount,
          localOnlyItemsCount: view.localOnlyItemsCount,
          hasPendingLocalMigration: view.hasPendingLocalMigration,
          isMigrating: view.isMigrating,
          hasSavedItems: view.hasSavedItems,
          isAuthenticated: view.isAuthenticated,
          hasHydrated: view.hasHydrated,
          isLoading: view.isLoading,
        }}
        onImportLocalItems={view.handleImportLocalItems}
        query={view.query}
        onQueryChange={view.setQuery}
        clearDialogOpen={view.clearDialogOpen}
        onClearDialogOpenChange={view.setClearDialogOpen}
        onClearAll={view.handleClearAll}
        missing={view.missing}
        filteredSummaries={view.filteredSummaries}
        sortColumn={view.sortColumn}
        sortDirection={view.sortDirection}
        onSort={view.handleSort}
      />
    </TwoColumnPageLayout>
  );
}

interface SavedItemsBodyStatus {
  authStatus: "loading" | "signed-in" | "signed-out" | "unconfigured";
  localItemsCount: number;
  localOnlyItemsCount: number;
  hasPendingLocalMigration: boolean;
  isMigrating: boolean;
  hasSavedItems: boolean;
  isAuthenticated: boolean;
  hasHydrated: boolean;
  isLoading: boolean;
}

interface SavedItemsBodyProps {
  status: SavedItemsBodyStatus;
  onImportLocalItems: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  clearDialogOpen: boolean;
  onClearDialogOpenChange: (open: boolean) => void;
  onClearAll: () => void;
  missing: string[];
  filteredSummaries: SavedItemSummary[];
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
}

function SavedItemsBody({
  status,
  onImportLocalItems,
  query,
  onQueryChange,
  clearDialogOpen,
  onClearDialogOpenChange,
  onClearAll,
  missing,
  filteredSummaries,
  sortColumn,
  sortDirection,
  onSort,
}: SavedItemsBodyProps) {
  const {
    authStatus,
    localItemsCount,
    localOnlyItemsCount,
    hasPendingLocalMigration,
    isMigrating,
    hasSavedItems,
    isAuthenticated,
    hasHydrated,
    isLoading,
  } = status;

  return (
    <>
      {signInEnabled && authStatus === "signed-out" && localItemsCount > 0 ? (
        <div className="mb-4 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-primary">
          <p className="font-semibold">Sign in to sync your watchlist.</p>
          <p className="mt-1 text-primary/80">
            You have {localItemsCount} saved {localItemsCount === 1 ? "item" : "items"} on this device.
            Sign in with the account button to move them to your account.
          </p>
        </div>
      ) : null}
      {hasPendingLocalMigration ? (
        <div className="mb-4 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-primary sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold">Move local saved items to this account?</p>
            <p className="mt-1 text-primary/80">
              Found {localOnlyItemsCount} local {localOnlyItemsCount === 1 ? "item" : "items"} not in your account yet.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={onImportLocalItems}
            disabled={isMigrating}
            className="shrink-0"
          >
            {isMigrating ? "Importing..." : "Import"}
          </Button>
        </div>
      ) : null}
      <section className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <label className="relative block md:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter saved items"
            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
          />
        </label>
        <Dialog open={clearDialogOpen} onOpenChange={onClearDialogOpenChange}>
          <DialogTrigger asChild>
            <Button type="button" variant="ghost" size="sm" disabled={!hasSavedItems}>
              <Trash2 className="size-4" aria-hidden="true" />
              Clear all
            </Button>
          </DialogTrigger>
          <DialogContent role="alertdialog" className="max-w-md">
            <DialogHeader>
              <DialogTitle>Clear your watchlist?</DialogTitle>
              <DialogDescription>
                {isAuthenticated
                  ? "This removes every saved item from your account. You can add items again from item pages or market rows."
                  : "This removes every saved item from this device. You can add items again after signing in."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="button" variant="destructive" onClick={onClearAll}>
                Clear watchlist
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>

      {!hasHydrated || isLoading ? (
        <div className="rounded-lg border border-border/60 p-8 text-center text-sm text-muted-foreground">
          Loading saved items...
        </div>
      ) : !hasSavedItems ? (
        <EmptyState />
      ) : (
        <SavedItemsList
          missing={missing}
          filteredSummaries={filteredSummaries}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={onSort}
        />
      )}
    </>
  );
}

function SavedItemsList({
  missing,
  filteredSummaries,
  sortColumn,
  sortDirection,
  onSort,
}: Pick<SavedItemsBodyProps, "missing" | "filteredSummaries" | "sortColumn" | "sortDirection" | "onSort">) {
  return (
    <>
      {missing.length > 0 ? (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
          {missing.length} saved {missing.length === 1 ? "item is" : "items are"} no longer in the market index.
        </div>
      ) : null}
      {filteredSummaries.length === 0 ? (
        <div className="rounded-lg border border-border/60 p-8 text-center text-sm text-muted-foreground">
          No saved items match these filters.
        </div>
      ) : (
        <div className="divide-y divide-border/50 overflow-x-visible">
          <div className="sticky top-[var(--announcement-height)] z-10 grid min-w-[660px] grid-cols-[1fr_minmax(100px,auto)_minmax(100px,auto)_minmax(100px,auto)] gap-4 border-b border-border bg-background px-4 py-2 md:pt-6">
            <SortableHeader column="name" label="Name" currentSort={sortColumn} currentDirection={sortDirection} onSort={onSort} className="justify-start" />
            <SortableHeader column="price" label={<span className="inline-flex items-center gap-1"><UnidIcon />Unid Avg</span>} currentSort={sortColumn} currentDirection={sortDirection} onSort={onSort} className="justify-end" />
            <SortableHeader column="avgPrice" label="Fair Price" currentSort={sortColumn} currentDirection={sortDirection} onSort={onSort} className="justify-end" />
            <SortableHeader column="quantity" label="List/Quant" currentSort={sortColumn} currentDirection={sortDirection} onSort={onSort} className="justify-end" />
          </div>
          {filteredSummaries.map((item) => (
            <MarketplaceListingGroup
              key={item.id}
              item={{
                id: item.id,
                name: item.name,
                tier: item.tier,
                rarity: item.rarity,
                type: item.type,
                item_type: item.item_type,
                category: item.category,
                icon_format: item.icon_format,
                icon_value: item.icon_value,
                level_min: item.level_min,
                first_seen: item.first_seen ?? "",
              }}
              listingSummary={{
                minPrice: null,
                maxPrice: null,
                quantity: item.listing_count,
                listingCount: item.listing_count,
                lastListedAt: item.last_listed_at,
                icon: null,
                itemType: item.item_type,
              }}
              avg30d={item.avg_30d}
              recentDayLow={null}
              emaPrice={item.avg_price ?? null}
              activeTab="popular"
              returnQuery="/saved"
              saved
              minUnidPrice={null}
              visibleColumns={["unidAvg", "fairPrice", "quantity"]}
            />
          ))}
        </div>
      )}
    </>
  );
}

interface SavedFiltersSidebarProps {
  category: string;
  onCategoryChange: (value: string) => void;
  rarity: string[];
  onRarityChange: (value: string[]) => void;
  typeFilters: string[];
  onTypeChange: (value: string[]) => void;
  minPrice: number | null;
  onMinPriceChange: (value: number | null) => void;
  maxPrice: number | null;
  onMaxPriceChange: (value: number | null) => void;
  minLevel: number | null;
  onMinLevelChange: (value: number | null) => void;
  maxLevel: number | null;
  onMaxLevelChange: (value: number | null) => void;
  playerCharacters: WynncraftCharacterOption[];
  selectedPlayerCharacterId: string;
  onPlayerCharacterSelect: (characterId: string) => void;
  playerFilterAuthStatus: "loading" | "signed-in" | "signed-out";
  playerFilterSummary: string | null;
  onRequestPlayerFilterSignIn: () => void;
  onClearAll: () => void;
}

function SavedFiltersSidebar({
  category,
  onCategoryChange,
  rarity,
  onRarityChange,
  typeFilters,
  onTypeChange,
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  minLevel,
  onMinLevelChange,
  maxLevel,
  onMaxLevelChange,
  playerCharacters,
  selectedPlayerCharacterId,
  onPlayerCharacterSelect,
  playerFilterAuthStatus,
  playerFilterSummary,
  onRequestPlayerFilterSignIn,
  onClearAll,
}: SavedFiltersSidebarProps) {
  const categories = useMemo(() => getTradeMarketCategories(), []);
  const subcategories = EQUIPMENT_TYPES[category as ItemCategory] ?? [];
  const selectedSubcategory =
    typeFilters.length === 1 &&
    subcategories.some((subcategory) => subcategory.value === typeFilters[0])
      ? typeFilters[0]
      : "all";

  const handleCategorySelection = (value: string) => {
    onCategoryChange(value);
    onTypeChange([]);
  };

  const handleSubcategorySelection = (value: string) => {
    onTypeChange(value === "all" ? [] : [value]);
  };

  return (
    <aside className="sticky top-[calc(var(--announcement-height)+1.5rem)] h-fit w-full">
      <div className="hidden xl:block">
        <div className="mb-4 space-y-2">
          <Select value={category} onValueChange={handleCategorySelection}>
            <SelectTrigger
              aria-label="Category"
              className="h-8 w-full rounded-md px-3 text-sm"
            >
              <span className="truncate">
                {category === "all" ? "All Categories" : getCategoryLabel(category as ItemCategory)}
              </span>
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={6}>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((itemCategory) => (
                <SelectItem key={itemCategory} value={itemCategory}>
                  {getCategoryLabel(itemCategory)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {subcategories.length > 0 ? (
            <Select value={selectedSubcategory} onValueChange={handleSubcategorySelection}>
              <SelectTrigger
                aria-label="Subcategory"
                className="h-8 w-full rounded-md px-3 text-sm"
              >
                <span className="truncate">
                  {selectedSubcategory === "all"
                    ? `All ${getCategoryLabel(category as ItemCategory)}`
                    : subcategories.find((subcategory) => subcategory.value === selectedSubcategory)?.label ?? selectedSubcategory}
                </span>
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={6}>
                {subcategories.map((subcategory) => (
                  <SelectItem key={subcategory.label} value={subcategory.value ?? "all"}>
                    {subcategory.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <Filters
          rarity={rarity}
          onRarityChange={onRarityChange}
          minPrice={minPrice}
          onMinPriceChange={onMinPriceChange}
          maxPrice={maxPrice}
          onMaxPriceChange={onMaxPriceChange}
          minLevel={minLevel}
          onMinLevelChange={onMinLevelChange}
          maxLevel={maxLevel}
          onMaxLevelChange={onMaxLevelChange}
          playerCharacters={playerCharacters}
          selectedPlayerCharacterId={selectedPlayerCharacterId}
          onPlayerCharacterSelect={onPlayerCharacterSelect}
          playerFilterAuthStatus={playerFilterAuthStatus}
          playerFilterSummary={playerFilterSummary}
          onRequestPlayerFilterSignIn={onRequestPlayerFilterSignIn}
          priceRange={{ min: 0, max: 0 }}
          category={category}
          onCategoryChange={handleCategorySelection}
          hideCategory={false}
          hideCategoryControl
          onClearAll={onClearAll}
        />
      </div>
    </aside>
  );
}

interface SavedMobileFiltersProps {
  active: boolean;
  category: string;
  onCategoryChange: (value: string) => void;
  rarity: string[];
  onRarityChange: (value: string[]) => void;
  minPrice: number | null;
  onMinPriceChange: (value: number | null) => void;
  maxPrice: number | null;
  onMaxPriceChange: (value: number | null) => void;
  minLevel: number | null;
  onMinLevelChange: (value: number | null) => void;
  maxLevel: number | null;
  onMaxLevelChange: (value: number | null) => void;
  playerCharacters: WynncraftCharacterOption[];
  selectedPlayerCharacterId: string;
  onPlayerCharacterSelect: (characterId: string) => void;
  playerFilterAuthStatus: "loading" | "signed-in" | "signed-out";
  playerFilterSummary: string | null;
  onRequestPlayerFilterSignIn: () => void;
  onClearAll: () => void;
}

function SavedMobileFilters({
  active,
  category,
  onCategoryChange,
  rarity,
  onRarityChange,
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  minLevel,
  onMinLevelChange,
  maxLevel,
  onMaxLevelChange,
  playerCharacters,
  selectedPlayerCharacterId,
  onPlayerCharacterSelect,
  playerFilterAuthStatus,
  playerFilterSummary,
  onRequestPlayerFilterSignIn,
  onClearAll,
}: SavedMobileFiltersProps) {
  const isTablet = useMediaQuery("(min-width: 768px)");

  return (
    <Drawer direction={isTablet ? "right" : "bottom"}>
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label={active ? "Open saved item filters (filters active)" : "Open saved item filters"}
          className={cn(
            "fixed bottom-[var(--mobile-filter-action-bottom)] right-4 z-50 size-9 border shadow xl:hidden",
            active && "border-primary text-primary"
          )}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          {active ? (
            <span className="absolute right-1 top-1 size-2 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
        </Button>
      </DrawerTrigger>
      <DrawerContent className={cn(isTablet && "w-[360px] max-w-[calc(100vw-2rem)]")}>
        <DrawerHeader className="text-left">
          <DrawerTitle>Filters</DrawerTitle>
          <DrawerDescription>Narrow saved items by category, rarity, price, or level.</DrawerDescription>
        </DrawerHeader>
        <div
          className={cn(
            "overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]",
            isTablet ? "min-h-0 flex-1" : "max-h-[75vh]"
          )}
        >
          <Filters
            category={category}
            onCategoryChange={onCategoryChange}
            rarity={rarity}
            onRarityChange={onRarityChange}
            minPrice={minPrice}
            onMinPriceChange={onMinPriceChange}
            maxPrice={maxPrice}
            onMaxPriceChange={onMaxPriceChange}
            minLevel={minLevel}
            onMinLevelChange={onMinLevelChange}
            maxLevel={maxLevel}
            onMaxLevelChange={onMaxLevelChange}
            playerCharacters={playerCharacters}
            selectedPlayerCharacterId={selectedPlayerCharacterId}
            onPlayerCharacterSelect={onPlayerCharacterSelect}
            playerFilterAuthStatus={playerFilterAuthStatus}
            playerFilterSummary={playerFilterSummary}
            onRequestPlayerFilterSignIn={onRequestPlayerFilterSignIn}
            priceRange={{ min: 0, max: 0 }}
            onClearAll={onClearAll}
          />
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-border/60 p-10 text-center">
      <Image
        src="/category-icons/heart.png"
        alt=""
        width={32}
        height={32}
        className="mx-auto mb-3 size-8 object-contain [image-rendering:pixelated]"
        aria-hidden="true"
      />
      <h2 className="text-lg font-semibold">No saved items yet</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {signInEnabled
          ? "Sign in and use the star button on market rows or item detail pages to build your watchlist."
          : "Saved items aren't available yet."}
      </p>
      <Link href="/" className={cn(buttonVariants({ variant: "default", size: "sm" }), "mt-4")}>
        Browse market
      </Link>
    </div>
  );
}
