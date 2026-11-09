"use client";

import {
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useState,
  startTransition,
  type FormEvent,
} from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import { useRouter, usePathname } from "next/navigation";
import { MarketplaceTabs, type TabType } from "@/components/marketplace/marketplace-tabs";
import { AppNavigation } from "@/components/layout/app-navigation";
import { SidebarColumn } from "@/components/layout/sidebar-column";
import { MarketplaceSidebar } from "@/components/marketplace/marketplace-sidebar";
import { MarketplaceListingGroup } from "@/components/marketplace/marketplace-listing-group";
import { SortableHeader, type SortColumn, type SortDirection } from "@/components/shared/sortable-header";
import {
  getItemCategory,
  isCommodityCategory,
} from "@/lib/item-categories";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@/components/ui/autocomplete";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, getItemImageUrl, getRarityBorderClass, getRarityTextClass } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import { fetchJsonWithCache } from "@/lib/client-cache";
import { prefetchItemData, cancelPrefetch } from "@/lib/item-prefetch";
import type { Item } from "@/lib/supabase";
import { ItemIcon } from "@/components/item/item-icon";
import type { ItemPageEntry } from "@/lib/server-data";
import { ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { Filters } from "@/components/shared/filters";
import { MobileFiltersTrigger } from "@/components/marketplace/mobile-filters-trigger";
import { requestAuthDialog } from "@/lib/auth-dialog-events";
import { useWynncraftConnection } from "@/lib/wynncraft-connection-client";
import { useSavedItems } from "@/lib/saved-items";
import type { MaterialQualityTier } from "@/lib/material-quality";
import { getWynncraftClassWeaponType } from "@/lib/wynn-icons";
import {
  DEFAULT_PRICE_FILTER_TARGET,
  type PriceFilterTarget,
} from "@/lib/price-filter-targets";
import {
  DEFAULT_VISIBLE_COLUMNS,
  MARKET_COLUMN_DEFS,
  type MarketColumnId,
} from "@/components/marketplace/market-columns";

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
  unid_min_price: number | null;
  avg_price: number | null;
  level_min: number | null;
  level_max: number | null;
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

interface ItemSuggestionState {
  items: Item[];
  isLoading: boolean;
  error: string | null;
}

type RecentStats = Record<
  string,
  { unidAvg: number | null; avg80: number | null; emaPrice?: number | null }
>;

interface RecentStatsState {
  stats: RecentStats;
  isLoading: boolean;
}

export const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
const POLL_INTERVAL = 300000; // 5 minutes
const NEWLY_LISTED_POLL_INTERVAL = 300000; // 5 minutes
const NEWLY_LISTED_REFRESH_COOLDOWN_MS = 15000; // 15 seconds
const POLL_MAX_INTERVAL = 600000; // 10 minutes
const POLL_BACKOFF_MULTIPLIER = 1.5;
const ITEMS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SEARCH_DEBOUNCE_MS = 250;
const FILTER_APPLY_DEBOUNCE_MS = 350;
const MIN_SEARCH_CHARS = 2;
const STATS_DEBOUNCE_MS = 800;
const STATS_CACHE_TTL_MS = 300000; // 5 minutes
// API cache is max-age=30, so consider SSR data fresh for 30 seconds
const SSR_DATA_FRESH_MS = 30000; // 30 seconds
// In-memory cache for tab data (keeps both tabs' data in memory)
const TAB_CACHE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes - keep tab data fresh
const TAB_CACHE_MAX_ENTRIES = 20;
const EMPTY_FILTERS: string[] = [];
type TabCacheEntry = { data: ItemPageEntry[]; total: number; timestamp: number };

function setTabCacheEntry(
  cache: Map<string, TabCacheEntry>,
  key: string,
  entry: TabCacheEntry
) {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, entry);
  if (cache.size > TAB_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
}

const formatCooldown = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
};

export interface MarketplaceClientProps {
  initialItems: ItemPageEntry[];
  initialTotal: number;
  initialPage: number;
  initialPageSize: number;
  initialSearch?: string;
  initialTab?: TabType;
  initialCategory?: string;
  initialQualityTier?: MaterialQualityTier | null;
  initialRarity?: string[];
  initialType?: string[];
  initialClass?: string[];
  initialMinPrice?: number | null;
  initialMaxPrice?: number | null;
  initialMinLevel?: number | null;
  initialMaxLevel?: number | null;
  initialSort?: SortColumn | null;
  initialDirection?: SortDirection;
  initialPriceTarget?: PriceFilterTarget;
  initialRecentStats?: RecentStats;
  ssrTimestamp?: number; // Server-side timestamp when data was fetched
}

interface SavedSummaryFilterOptions {
  category: string;
  qualityTier: MaterialQualityTier | null;
  maxLevel: number | null;
  maxPrice: number | null;
  minLevel: number | null;
  minPrice: number | null;
  priceTarget: PriceFilterTarget;
  rarity: string[];
  savedAtByName: ReadonlyMap<string, string>;
  searchTerm: string;
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
  type: string[];
}

interface MarketplaceViewState {
  activeTab: TabType;
  searchInput: string;
  searchTerm: string;
  isSearchOpen: boolean;
  category: string;
  rarity: string[];
  type: string[];
  classFilters: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  currentPage: number;
  pageSize: number;
  pageJump: string;
  selectedPlayerCharacterId: string;
  sortColumn: SortColumn | null;
  sortDirection: SortDirection;
}

interface MarketplaceDataState {
  itemsPage: ItemPageEntry[];
  totalItems: number;
  isInitialLoad: boolean;
  isLoading: boolean;
  refreshCooldownUntil: number;
  nowMs: number;
  error: string | null;
  recentStatsState: RecentStatsState;
  itemSuggestionState: ItemSuggestionState;
  savedSummaryState: SavedSummaryState;
}

function filterAndSortSavedSummaries(
  savedSummaries: SavedItemSummary[],
  options: SavedSummaryFilterOptions
) {
  const {
    category,
    qualityTier,
    maxLevel,
    maxPrice,
    minLevel,
    minPrice,
    priceTarget,
    rarity,
    savedAtByName,
    searchTerm,
    sortColumn,
    sortDirection,
    type,
  } = options;
  const normalizedSearch = searchTerm.trim().toLowerCase();

  const filtered = savedSummaries.filter((item) => {
    const itemCategory = getItemCategory(item);
    const normalizedRarity = item.rarity || "Common";
    const price =
      priceTarget === "unid_min"
        ? item.unid_min_price
        : item.avg_price ?? item.avg_30d ?? null;

    if (
      normalizedSearch &&
      !item.name.toLowerCase().includes(normalizedSearch) &&
      !(item.type ?? "").toLowerCase().includes(normalizedSearch) &&
      !normalizedRarity.toLowerCase().includes(normalizedSearch)
    ) {
      return false;
    }

    if (category !== "all" && itemCategory !== category) return false;
    if (category === "crafting-material" && qualityTier !== null && item.tier !== qualityTier) return false;
    if (rarity.length > 0 && !rarity.includes(normalizedRarity)) return false;
    if (type.length > 0 && !type.includes(item.type ?? "")) return false;
    if (minPrice !== null && (price === null || price < minPrice)) return false;
    if (maxPrice !== null && (price === null || price > maxPrice)) return false;
    if (minLevel !== null && (item.level_min === null || item.level_min < minLevel)) return false;
    if (maxLevel !== null && (item.level_min === null || item.level_min > maxLevel)) return false;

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

      if (sortColumn === "unidMin") {
        if (a.unid_min_price === null && b.unid_min_price === null) return 0;
        if (a.unid_min_price === null) return 1;
        if (b.unid_min_price === null) return -1;
        return direction * (a.unid_min_price - b.unid_min_price);
      }

      if (sortColumn === "quantity") {
        return direction * (a.listing_count - b.listing_count);
      }
    }

    const aSaved = savedAtByName.get(a.name.toLowerCase()) ?? "";
    const bSaved = savedAtByName.get(b.name.toLowerCase()) ?? "";
    return bSaved.localeCompare(aSaved);
  });
}

export function useMarketplaceView({
  initialItems,
  initialTotal,
  initialPage,
  initialPageSize,
  initialSearch = "",
  initialTab = "popular",
  initialCategory = "all",
  initialQualityTier = null,
  initialRarity = EMPTY_FILTERS,
  initialType = EMPTY_FILTERS,
  initialClass = EMPTY_FILTERS,
  initialMinPrice = null,
  initialMaxPrice = null,
  initialMinLevel = null,
  initialMaxLevel = null,
  initialSort = null,
  initialDirection = null,
  initialPriceTarget = DEFAULT_PRICE_FILTER_TARGET,
  initialRecentStats,
  ssrTimestamp,
}: MarketplaceClientProps) {
  const shouldReduceMotion = useReducedMotion();
  const [itemsPage, setItemsPage] = useState(initialItems);
  const [totalItems, setTotalItems] = useState(initialTotal);
  const [isInitialLoad, setIsInitialLoad] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshCooldownUntil, setRefreshCooldownUntil] = useState(() => ssrTimestamp || Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [recentStatsState, setRecentStatsState] = useState<RecentStatsState>({ stats: initialRecentStats ?? {}, isLoading: false });
  const [itemSuggestionState, setItemSuggestionState] = useState<ItemSuggestionState>({ items: [], isLoading: true, error: null });
  const [savedSummaryState, setSavedSummaryState] = useState<SavedSummaryState>({ summaries: [], missing: [], loadedNamesKey: "" });
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [category, setCategory] = useState(initialCategory);
  const [qualityTier, setQualityTier] = useState<MaterialQualityTier | null>(initialQualityTier);
  const [rarity, setRarity] = useState(initialRarity);
  const [type, setType] = useState(initialType);
  const [classFilters, setClassFilters] = useState(initialClass);
  const [minPrice, setMinPrice] = useState<number | null>(initialMinPrice);
  const [maxPrice, setMaxPrice] = useState<number | null>(initialMaxPrice);
  const [priceTarget, setPriceTarget] = useState<PriceFilterTarget>(initialPriceTarget);
  const [minLevel, setMinLevel] = useState<number | null>(initialMinLevel);
  const [maxLevel, setMaxLevel] = useState<number | null>(initialMaxLevel);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [pageJumpDraft, setPageJumpDraft] = useState<string | null>(null);
  const [selectedPlayerCharacterId, setSelectedPlayerCharacterId] = useState("");
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(initialSort);
  const [sortDirection, setSortDirection] = useState<SortDirection>(initialDirection);
  const [visibleColumns, setVisibleColumns] = useState<MarketColumnId[]>(
    DEFAULT_VISIBLE_COLUMNS
  );
  const [columnsHydrated, setColumnsHydrated] = useState(false);
  const recentStats = recentStatsState.stats;
  const isStatsLoading = activeTab === "saved" ? false : recentStatsState.isLoading;
  const allItems = itemSuggestionState.items;
  const isItemsLoading = itemSuggestionState.isLoading;
  const itemsError = itemSuggestionState.error;
  const pollTimeoutRef = useRef<number | null>(null);
  const filterApplyDebounceRef = useRef<number | null>(null);
  const shouldDebounceNextFetchRef = useRef(false);
  const pollIntervalRef = useRef(POLL_INTERVAL);
  const isPollingRef = useRef(false);
  const isPageVisibleRef = useRef(true);
  const batchDebounceRef = useRef<number | null>(null);
  const lastBatchKeyRef = useRef<string>("");
  const fetchListingsRef = useRef<() => void>(() => undefined);
  const highlightedItemRef = useRef<Item | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const isFirstRenderRef = useRef(true);
  // In-memory cache for tab data: key is a combination of tab + filters
  const tabCache = useMemo(
    () => new Map<string, TabCacheEntry>(),
    []
  );

  const { authStatus: playerFilterAuthStatus, characters: playerCharacters } =
    useWynncraftConnection();
  const {
    items: savedItems,
    authStatus: savedAuthStatus,
    hasHydrated: savedItemsHydrated,
    isSaved: isItemSaved,
  } = useSavedItems();

  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let active = true;
    const validIds = new Set<MarketColumnId>(MARKET_COLUMN_DEFS.map((column) => column.id));
    let sanitized: MarketColumnId[] | null = null;
    try {
      const stored = JSON.parse(
        window.localStorage.getItem("wv:market-columns:v1") ?? "null"
      );
      if (Array.isArray(stored)) {
        sanitized = MARKET_COLUMN_DEFS.flatMap((column) =>
          stored.includes(column.id) && validIds.has(column.id) ? [column.id] : []
        );
      }
    } catch {}
    queueMicrotask(() => {
      if (!active) return;
      if (sanitized && sanitized.length > 0) setVisibleColumns(sanitized);
      setColumnsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!columnsHydrated) return;
    window.localStorage.setItem("wv:market-columns:v1", JSON.stringify(visibleColumns));
  }, [columnsHydrated, visibleColumns]);

  const marketQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (currentPage !== 1) {
      params.set("page", String(currentPage));
    }
    if (pageSize !== 50) {
      params.set("page_size", String(pageSize));
    }
    if (activeTab !== "popular") {
      params.set("tab", activeTab);
    }
    if (category !== "all") {
      params.set("category", category);
    }
    if (category === "crafting-material" && qualityTier !== null) {
      params.set("quality", String(qualityTier));
    }
    if (rarity.length > 0) {
      params.set("rarity", rarity.join(","));
    }
    if (type.length > 0) {
      params.set("type", type.join(","));
    }
    if (classFilters.length > 0) {
      params.set("class", classFilters.join(","));
    }
    if (minPrice !== null) {
      params.set("min_price", String(minPrice));
    }
    if (maxPrice !== null) {
      params.set("max_price", String(maxPrice));
    }
    if (priceTarget !== DEFAULT_PRICE_FILTER_TARGET) {
      params.set("price_target", priceTarget);
    }
    if (minLevel !== null) {
      params.set("min_level", String(minLevel));
    }
    if (maxLevel !== null) {
      params.set("max_level", String(maxLevel));
    }
    if (sortColumn && sortDirection) {
      params.set("sort", sortColumn);
      params.set("direction", sortDirection);
    }
    if (searchTerm) {
      params.set("search", searchTerm);
    }
    return params.toString();
  }, [
    activeTab,
    category,
    qualityTier,
    currentPage,
    maxLevel,
    maxPrice,
    minLevel,
    minPrice,
    pageSize,
    priceTarget,
    rarity,
    searchTerm,
    sortColumn,
    sortDirection,
    type,
    classFilters,
  ]);

  const getItemDetailHref = useCallback((itemName: string) => {
    const encodedName = encodeURIComponent(itemName);
    if (!marketQuery) {
      return `/items/${encodedName}`;
    }
    return `/items/${encodedName}?return=${encodeURIComponent(marketQuery)}`;
  }, [marketQuery]);

  const savedNamesKey = useMemo(
    () => savedItems.map((item) => item.name).join("\u0000"),
    [savedItems]
  );
  const {
    summaries: savedSummaries,
    missing: savedMissing,
    loadedNamesKey: savedLoadedNamesKey,
  } = useMemo(
    () =>
      savedItems.length === 0
        ? { summaries: [], missing: [], loadedNamesKey: savedNamesKey }
        : savedSummaryState,
    [savedItems.length, savedNamesKey, savedSummaryState]
  );

  useEffect(() => {
    if (activeTab !== "saved" || !savedItemsHydrated) {
      return;
    }

    if (savedItems.length === 0) {
      return;
    }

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
        setSavedSummaryState({
          summaries: data.items ?? [],
          missing: data.missing ?? [],
          loadedNamesKey: savedNamesKey,
        });
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.error("Failed to fetch saved item summaries:", err);
        setSavedSummaryState({
          summaries: [],
          missing: [],
          loadedNamesKey: savedNamesKey,
        });
      });

    return () => controller.abort();
  }, [activeTab, savedItems, savedItemsHydrated, savedNamesKey, setSavedSummaryState]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const currentSearch = window.location.search.replace(/^\?/, "");
    if (marketQuery === currentSearch) return;
    const nextUrl = marketQuery ? `${pathname}?${marketQuery}` : pathname;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [marketQuery, pathname]);

  // Handle search submit
  const handleSearchSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = searchInput.trim();
      if (!trimmed) {
        return;
      }
      trackEvent("market_search_submitted", {
        query_length: trimmed.length,
        active_tab: activeTab,
      });
      setSearchTerm(trimmed);
      setCurrentPage(1);
      setIsSearchOpen(false);
      setItemSuggestionState((current) => ({ ...current, error: null }));
    },
    [
      activeTab,
      searchInput,
      setCurrentPage,
      setIsSearchOpen,
      setItemSuggestionState,
      setSearchTerm,
    ]
  );

  const handleSearchInputChange = useCallback((value: string) => {
    const trimmedValue = value.trim();
    setSearchInput(value);
    if (trimmedValue.length === 0) {
      setIsSearchOpen(false);
    } else {
      setIsSearchOpen(true);
    }
  }, [setIsSearchOpen, setSearchInput]);

  const handleSuggestionSelect = useCallback(
    (item: Item) => {
      trackEvent("item_suggestion_selected", {
        item_name: item.name,
        item_rarity: item.rarity ?? null,
      });
      setSearchInput(item.name);
      setIsSearchOpen(false);
      router.push(getItemDetailHref(item.name));
    },
    [getItemDetailHref, router, setIsSearchOpen, setSearchInput]
  );

  const meetsSearchThreshold = searchInput.trim().length >= MIN_SEARCH_CHARS;

  // Fetch suggestions as the user types (avoid 1000-row cap)
  useEffect(() => {
    const trimmed = searchInput.trim();

    if (!trimmed || trimmed.length < MIN_SEARCH_CHARS) {
      queueMicrotask(() => {
        setItemSuggestionState({ items: [], isLoading: false, error: null });
      });
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      void (async () => {
        setItemSuggestionState((current) => ({ ...current, isLoading: true, error: null }));
        try {
          const data = await fetchJsonWithCache<Item[]>(
            `/api/items?search=${encodeURIComponent(trimmed)}`,
            {
              cacheKey: `items:search:${trimmed.toLowerCase()}`,
              maxAgeMs: ITEMS_CACHE_TTL_MS,
              signal: controller.signal,
            }
          );
          setItemSuggestionState((current) => ({ ...current, items: data }));
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") return;
          console.error("Failed to fetch items:", err);
          setItemSuggestionState((current) => ({
            ...current,
            error: "Unable to load item suggestions.",
          }));
        } finally {
          setItemSuggestionState((current) => ({ ...current, isLoading: false }));
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [searchInput, setItemSuggestionState]);

  const filteredSuggestions = useMemo(() => {
    const trimmed = searchInput.trim().toLowerCase();
    if (!trimmed) return [];

    const scored = allItems.reduce<Array<{ item: Item; score: number }>>(
      (acc, item) => {
        const name = item.name.toLowerCase();
        const type = item.type?.toLowerCase();
        const rarity = item.rarity?.toLowerCase();
        let score = Number.POSITIVE_INFINITY;

        if (name === trimmed) score = 0;
        else if (name.startsWith(trimmed)) score = 1;
        else if (name.includes(trimmed)) score = 2;
        else if (type?.includes(trimmed)) score = 3;
        else if (rarity?.includes(trimmed)) score = 4;

        if (Number.isFinite(score)) {
          acc.push({ item, score });
        }

        return acc;
      },
      []
    );

    return scored
      .sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        if (a.item.name.length !== b.item.name.length) {
          return a.item.name.length - b.item.name.length;
        }
        return a.item.name.localeCompare(b.item.name);
      })
      .map(({ item }) => item)
      .slice(0, 8);
  }, [allItems, searchInput]);
  const hasSearchInput = searchInput.trim().length > 0;
  const hasActiveSearch = searchTerm.trim().length > 0;
  const hasActiveFilters = useMemo(
    () =>
      category !== "all" ||
      qualityTier !== null ||
      rarity.length > 0 ||
      classFilters.length > 0 ||
      type.length > 0 ||
      minPrice !== null ||
      maxPrice !== null ||
      minLevel !== null ||
      maxLevel !== null ||
      selectedPlayerCharacterId.length > 0,
    [
      category,
      qualityTier,
      rarity,
      classFilters,
      type,
      minPrice,
      maxPrice,
      minLevel,
      maxLevel,
      selectedPlayerCharacterId,
    ]
  );
  const shouldShowSuggestions =
    meetsSearchThreshold &&
    (isItemsLoading ||
      Boolean(itemsError) ||
      filteredSuggestions.length > 0 ||
      (hasSearchInput && !isItemsLoading && !itemsError));

  const handleSearchHighlight = useCallback((value: Item | undefined) => {
    const previous = highlightedItemRef.current;
    if (previous && previous.name !== value?.name) {
      cancelPrefetch(previous.name);
    }
    if (value) {
      prefetchItemData(value.name);
      highlightedItemRef.current = value;
    } else {
      highlightedItemRef.current = null;
    }
  }, []);

  const handleClearSearch = useCallback(() => {
    trackEvent("market_search_cleared", { active_tab: activeTab });
    setSearchInput("");
    setSearchTerm("");
    setCurrentPage(1);
    setIsSearchOpen(false);
    setItemSuggestionState((current) => ({ ...current, error: null }));
  }, [
    activeTab,
    setCurrentPage,
    setIsSearchOpen,
    setItemSuggestionState,
    setSearchInput,
    setSearchTerm,
  ]);

  const handleClearAllFilters = useCallback(() => {
    trackEvent("market_filters_cleared", { active_tab: activeTab });
    setCategory("all");
    setQualityTier(null);
    setRarity([]);
    setType([]);
    setClassFilters([]);
    setMinPrice(null);
    setMaxPrice(null);
    setPriceTarget(DEFAULT_PRICE_FILTER_TARGET);
    setMinLevel(null);
    setMaxLevel(null);
    setSearchInput("");
    setSearchTerm("");
    setCurrentPage(1);
    setIsSearchOpen(false);
    setItemSuggestionState((current) => ({ ...current, error: null }));
    setSelectedPlayerCharacterId("");
  }, [
    activeTab,
    setCategory,
    setClassFilters,
    setCurrentPage,
    setIsSearchOpen,
    setItemSuggestionState,
    setMaxLevel,
    setMaxPrice,
    setPriceTarget,
    setMinLevel,
    setMinPrice,
    setRarity,
    setSearchInput,
    setSearchTerm,
    setSelectedPlayerCharacterId,
    setType,
  ]);

  const selectedPlayerCharacter = useMemo(
    () => playerCharacters.find((character) => character.id === selectedPlayerCharacterId) ?? null,
    [playerCharacters, selectedPlayerCharacterId]
  );

  const playerFilterSummary = selectedPlayerCharacter
    ? `${selectedPlayerCharacter.label} Lvl. ${selectedPlayerCharacter.level}`
    : null;

  const handlePlayerCharacterSelect = useCallback(
    (characterId: string) => {
      if (!characterId) {
        setSelectedPlayerCharacterId("");
        setClassFilters([]);
        setCategory("all");
        setQualityTier(null);
        setType([]);
        setMinLevel(null);
        setMaxLevel(null);
        shouldDebounceNextFetchRef.current = true;
        setCurrentPage(1);
        return;
      }

      const character = playerCharacters.find((option) => option.id === characterId);
      if (!character) return;

      const minimumLevel = Math.max(0, character.level - 25);
      const weaponType = getWynncraftClassWeaponType(character.classType);
      setSelectedPlayerCharacterId(characterId);
      setClassFilters([character.classType]);
      if (weaponType) {
        setCategory("equipment-weapon");
        setQualityTier(null);
        setType([weaponType]);
      }
      setMinLevel(minimumLevel);
      setMaxLevel(character.level);
      shouldDebounceNextFetchRef.current = true;
      setCurrentPage(1);
      trackEvent("player_filter_applied", {
        class_type: character.classType,
        level: character.level,
        weapon_type: weaponType,
      });
    },
    [
      playerCharacters,
      setCategory,
      setClassFilters,
      setCurrentPage,
      setMaxLevel,
      setMinLevel,
      setSelectedPlayerCharacterId,
      setType,
    ]
  );

  const scheduleNextPoll = useCallback((delayMs: number) => {
    if (pollTimeoutRef.current) {
      window.clearTimeout(pollTimeoutRef.current);
    }
    if (!isPageVisibleRef.current) return;
    pollTimeoutRef.current = window.setTimeout(() => {
      fetchListingsRef.current();
    }, delayMs);
  }, []);

  // Generate cache key for current tab + filters combination
  const getCacheKey = useCallback(() => {
    const parts = [
      `tab:${activeTab}`,
      `page:${currentPage}`,
      `size:${pageSize}`,
      `cat:${category}`,
      qualityTier !== null ? `quality:${qualityTier}` : "",
      rarity.length > 0 ? `rarity:${rarity.toSorted().join(",")}` : "",
      type.length > 0 ? `type:${type.toSorted().join(",")}` : "",
      classFilters.length > 0 ? `class:${classFilters.toSorted().join(",")}` : "",
      minPrice !== null ? `min:${minPrice}` : "",
      maxPrice !== null ? `max:${maxPrice}` : "",
      `priceTarget:${priceTarget}`,
      minLevel !== null ? `minLevel:${minLevel}` : "",
      maxLevel !== null ? `maxLevel:${maxLevel}` : "",
      sortColumn ? `sort:${sortColumn}:${sortDirection}` : "",
      searchTerm ? `search:${searchTerm.toLowerCase()}` : "",
    ].filter(Boolean);
    return parts.join("|");
  }, [
    activeTab,
    currentPage,
    pageSize,
    category,
    qualityTier,
    rarity,
    type,
    classFilters,
    minPrice,
    maxPrice,
    priceTarget,
    minLevel,
    maxLevel,
    searchTerm,
    sortColumn,
    sortDirection,
  ]);

  const fetchItemsPage = useCallback(async (skipCache = false) => {
    if (activeTab === "saved") {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setIsLoading(false);
      setIsInitialLoad(false);
      setError(null);
      return;
    }

    const cacheKey = getCacheKey();
    let usedCache = false;
    
    // Check cache first (unless explicitly skipping)
    if (!skipCache) {
      const cached = tabCache.get(cacheKey);
      const cacheMaxAge = activeTab === "newly-listed" ? NEWLY_LISTED_POLL_INTERVAL : TAB_CACHE_MAX_AGE_MS;
      if (cached && Date.now() - cached.timestamp < cacheMaxAge) {
        // Use cached data immediately - instant tab switch.
        usedCache = true;
        setTabCacheEntry(tabCache, cacheKey, cached);
        startTransition(() => {
          setItemsPage(cached.data);
          setTotalItems(cached.total);
          setIsLoading(false);
        });
        setError(null);
        setIsInitialLoad((prev) => (prev ? false : prev));
        scheduleNextPoll(activeTab === "newly-listed" ? NEWLY_LISTED_POLL_INTERVAL : pollIntervalRef.current);
        return;
      }
    }

    // Cancel any in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new abort controller for this request
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    // Increment request ID to track the latest request
    const currentRequestId = ++requestIdRef.current;

    isPollingRef.current = true;
    // Only show loading if we don't have cached data (if cache was used, fetch silently in background)
    if (!usedCache) {
      setIsLoading(true);
    }
    try {
      const params = new URLSearchParams({
        page: String(currentPage),
        page_size: String(pageSize),
        tab: activeTab,
        category,
      });
      if (category === "crafting-material" && qualityTier !== null) {
        params.set("quality", String(qualityTier));
      }
      if (rarity.length > 0) {
        params.set("rarity", rarity.join(","));
      }
      if (type.length > 0) {
        params.set("type", type.join(","));
      }
      if (classFilters.length > 0) {
        params.set("class", classFilters.join(","));
      }
      if (minPrice !== null) {
        params.set("min_price", String(minPrice));
      }
      if (maxPrice !== null) {
        params.set("max_price", String(maxPrice));
      }
      if (priceTarget !== DEFAULT_PRICE_FILTER_TARGET) {
        params.set("price_target", priceTarget);
      }
      if (minLevel !== null) {
        params.set("min_level", String(minLevel));
      }
      if (maxLevel !== null) {
        params.set("max_level", String(maxLevel));
      }
      if (sortColumn && sortDirection && sortColumn !== "avgPercent") {
        params.set("sort", sortColumn);
        params.set("direction", sortDirection);
      }
      if (searchTerm) {
        params.set("search", searchTerm);
      }
      if (abortController.signal.aborted) {
        if (!usedCache) setIsLoading(false);
        return;
      }
      const res = await fetch(`/api/items/page?${params.toString()}`, {
        signal: abortController.signal,
      });
      
      // Check if this request was cancelled
      if (abortController.signal.aborted) {
        if (!usedCache) setIsLoading(false);
        return;
      }
      
      // Only update state if this is still the latest request
      if (currentRequestId !== requestIdRef.current) {
        if (!usedCache) setIsLoading(false);
        return;
      }

      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      
      const newItems: ItemPageEntry[] = data.items || [];
      const newTotal = typeof data.total === "number" ? data.total : 0;
      
      // Update cache with fresh data
      setTabCacheEntry(tabCache, cacheKey, {
        data: newItems,
        total: newTotal,
        timestamp: Date.now(),
      });
      
      // If we used cache, update silently in background (no loading state)
      // Otherwise, update with loading state transition
      if (usedCache) {
        // Silent background update - only update if data actually changed
        startTransition(() => {
          setItemsPage(newItems);
          setTotalItems(newTotal);
        });
      } else {
        startTransition(() => {
          setItemsPage(newItems);
          setIsLoading(false);
        });
        setTotalItems(newTotal);
      }
      pollIntervalRef.current = activeTab === "newly-listed" ? NEWLY_LISTED_POLL_INTERVAL : POLL_INTERVAL;
      setError(null);
    } catch (err) {
      // Ignore abort errors
      if (err instanceof DOMException && err.name === "AbortError") {
        if (!usedCache) setIsLoading(false);
        return;
      }
      
      // Only update error state if this is still the latest request
      if (currentRequestId !== requestIdRef.current) {
        if (!usedCache) setIsLoading(false);
        return;
      }
      
      setError(err instanceof Error ? err.message : "Failed to load data");
      if (!usedCache) setIsLoading(false);
      pollIntervalRef.current = Math.min(
        POLL_MAX_INTERVAL,
        Math.round(pollIntervalRef.current * POLL_BACKOFF_MULTIPLIER)
      );
    } finally {
      // Only reset polling flag if this was the latest request
      if (currentRequestId === requestIdRef.current) {
        isPollingRef.current = false;
        setIsInitialLoad((prev) => (prev ? false : prev));
        scheduleNextPoll(pollIntervalRef.current);
      }
    }
  }, [
    activeTab,
    category,
    qualityTier,
    classFilters,
    currentPage,
    pageSize,
    maxLevel,
    maxPrice,
    minLevel,
    minPrice,
    priceTarget,
    rarity,
    scheduleNextPoll,
    searchTerm,
    setError,
    setIsInitialLoad,
    setIsLoading,
    setItemsPage,
    setTotalItems,
    sortColumn,
    sortDirection,
    tabCache,
    type,
    getCacheKey,
  ]);

  useEffect(() => {
    fetchListingsRef.current = fetchItemsPage;
  }, [fetchItemsPage]);

  // Fetch items from API with backoff + visibility pause
  useEffect(() => {
    let isActive = true;
    const handleVisibilityChange = () => {
      const isVisible = document.visibilityState === "visible";
      isPageVisibleRef.current = isVisible;
      if (isVisible) {
        pollIntervalRef.current = activeTab === "newly-listed" ? NEWLY_LISTED_POLL_INTERVAL : POLL_INTERVAL;
        void fetchItemsPage();
      } else if (pollTimeoutRef.current) {
        window.clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    };

    if (typeof document !== "undefined") {
      isPageVisibleRef.current = document.visibilityState === "visible";
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    // Only skip fetch on the very first render if SSR data is fresh
    // After first render, always fetch when dependencies change (tabs, filters, etc.)
    const isFirstRender = isFirstRenderRef.current;
    const cacheKey = getCacheKey();
    
    if (isFirstRender) {
      isFirstRenderRef.current = false;
      const initialDataTimestamp = ssrTimestamp ?? Date.now();
      
      // Initialize cache with SSR data
      setTabCacheEntry(tabCache, cacheKey, {
        data: initialItems,
        total: initialTotal,
        timestamp: initialDataTimestamp,
      });
      
      // Check if SSR data is still fresh and matches current state
      const matchesInitialState =
        currentPage === initialPage &&
        pageSize === initialPageSize &&
        activeTab === initialTab &&
        category === initialCategory &&
        qualityTier === initialQualityTier &&
        rarity.join(",") === initialRarity.join(",") &&
        type.join(",") === initialType.join(",") &&
        minPrice === initialMinPrice &&
        maxPrice === initialMaxPrice &&
        priceTarget === initialPriceTarget &&
        minLevel === initialMinLevel &&
        maxLevel === initialMaxLevel &&
        sortColumn === initialSort &&
        sortDirection === initialDirection;

      const isSSRDataFresh =
        Date.now() - initialDataTimestamp < SSR_DATA_FRESH_MS &&
        matchesInitialState;

      // Skip immediate fetch if SSR data is fresh and matches initial state
      // This avoids unnecessary duplicate requests on initial load
      if (!isSSRDataFresh) {
        queueMicrotask(() => {
          if (!isActive) return;
          void fetchItemsPage(true); // Skip cache check, force fetch
        });
      } else {
        // Schedule next poll normally even if we skipped initial fetch
        scheduleNextPoll(pollIntervalRef.current);
      }
    } else {
      // After first render, check cache first and fetch only when stale or absent.
      if (shouldDebounceNextFetchRef.current) {
        if (filterApplyDebounceRef.current) {
          window.clearTimeout(filterApplyDebounceRef.current);
        }
        filterApplyDebounceRef.current = window.setTimeout(() => {
          shouldDebounceNextFetchRef.current = false;
          filterApplyDebounceRef.current = null;
          void fetchItemsPage(false);
        }, FILTER_APPLY_DEBOUNCE_MS);
      } else {
        void fetchItemsPage(false); // Check cache first
      }
    }

    return () => {
      isActive = false;
      if (filterApplyDebounceRef.current) {
        window.clearTimeout(filterApplyDebounceRef.current);
        filterApplyDebounceRef.current = null;
      }
      // Cancel any in-flight request on cleanup
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      if (pollTimeoutRef.current) {
        window.clearTimeout(pollTimeoutRef.current);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [
    fetchItemsPage,
    currentPage,
    initialPage,
    pageSize,
    initialPageSize,
    activeTab,
    initialTab,
    category,
    qualityTier,
    initialCategory,
    initialQualityTier,
    rarity,
    type,
    minPrice,
    maxPrice,
    minLevel,
    maxLevel,
    sortColumn,
    getCacheKey,
    initialDirection,
    initialItems,
    initialMaxLevel,
    initialMaxPrice,
    initialMinLevel,
    initialMinPrice,
    initialPriceTarget,
    initialRarity,
    initialSort,
    initialTotal,
    initialType,
    priceTarget,
    sortDirection,
    scheduleNextPoll,
    ssrTimestamp,
    tabCache,
  ]);

  // Fetch recent stats for visible items
  useEffect(() => {
    if (activeTab === "saved") {
      return;
    }

    const sourceNames = itemsPage.flatMap((item) => (item.name ? [item.name] : []));

    const uniqueItemNames = Array.from(new Set(sourceNames));

    if (uniqueItemNames.length === 0) {
      return;
    }

    const limitedItemNames = uniqueItemNames.slice(0, 200);
    const batchKey = limitedItemNames.join("|");

    if (batchKey === lastBatchKeyRef.current) return;
    lastBatchKeyRef.current = batchKey;

    if (batchDebounceRef.current) {
      window.clearTimeout(batchDebounceRef.current);
    }

    batchDebounceRef.current = window.setTimeout(async () => {
      setRecentStatsState((current) => ({ ...current, isLoading: true }));
      try {
        const averages = await fetchJsonWithCache<
          Record<
            string,
            { unidAvg: number | null; avg80: number | null; emaPrice?: number | null }
          >
        >(
          "/api/stats/batch",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itemNames: limitedItemNames }),
            cacheKey: `stats:batch:${batchKey}`,
            maxAgeMs: STATS_CACHE_TTL_MS,
          }
        );
        startTransition(() => {
          setRecentStatsState((current) => ({
            stats: { ...current.stats, ...averages },
            isLoading: false,
          }));
        });
      } catch (err) {
        console.error("Failed to fetch recent stats:", err);
        lastBatchKeyRef.current = "";
        setRecentStatsState((current) => ({ ...current, isLoading: false }));
      }
    }, STATS_DEBOUNCE_MS);

    return () => {
      if (batchDebounceRef.current) {
        window.clearTimeout(batchDebounceRef.current);
        batchDebounceRef.current = null;
      }
      // Don't reset isStatsLoading here - let it complete naturally
      // If we reset it here, we'd see "-" flash during rapid page changes
    };
  }, [activeTab, itemsPage, setRecentStatsState]);

  // Calculate price range from current page
  const priceRange = useMemo(() => {
    const minPrices = itemsPage
      .map((item) => item.listingSummary?.minPrice)
      .filter((value): value is number => typeof value === "number");
    const maxPrices = itemsPage
      .map((item) => item.listingSummary?.maxPrice)
      .filter((value): value is number => typeof value === "number");

    if (minPrices.length === 0 || maxPrices.length === 0) {
      return { min: 0, max: 0 };
    }

    return {
      min: Math.min(...minPrices),
      max: Math.max(...maxPrices),
    };
  }, [itemsPage]);

  // Handle column sorting
  const handleSort = useCallback((column: SortColumn) => {
    const nextDirection =
      sortColumn === column
        ? sortDirection === "asc"
          ? "desc"
          : sortDirection === "desc"
            ? null
            : "asc"
        : "asc";
    trackEvent("market_sort_changed", {
      column,
      direction: nextDirection,
      active_tab: activeTab,
    });
    if (sortColumn === column) {
      // Cycle through: asc -> desc -> null
      if (sortDirection === "asc") {
        setSortDirection("desc");
      } else if (sortDirection === "desc") {
        setSortColumn(null);
        setSortDirection(null);
      }
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
    setCurrentPage(1);
  }, [activeTab, setCurrentPage, setSortColumn, setSortDirection, sortColumn, sortDirection]);

  const marketItemEntries = useMemo(() => {
    const entries = itemsPage.map((item) => {
      // item.name is already formatted as displayName (e.g., "Sword I") from server
      // Batch stats API returns stats keyed by formatted displayName, so use item.name directly
      const stats = recentStats[item.name];
      const category = getItemCategory(item);
      const isCommodity = isCommodityCategory(category);
      // For non-equipment items (commodities), unidAvg is always null.
      // Fall back to avg80 (trimmed mean of recent prices) as a comparable daily average.
      const displayUnidAvg =
        activeTab === "newly-listed"
          ? item.listingSummary?.latestListingPrice ?? null
          : stats?.unidAvg ?? (isCommodity ? stats?.avg80 ?? null : null);
      return {
        item,
        listingSummary: item.listingSummary,
        recentStats: stats,
        displayUnidAvg,
        minUnidPrice:
          activeTab === "newly-listed" ? null : item.unid_min_price ?? null,
      };
    });

    if (sortColumn === "avgPrice" && sortDirection) {
      entries.sort((a, b) => {
        const aPrice = a.recentStats?.emaPrice ?? a.item.avg_30d ?? null;
        const bPrice = b.recentStats?.emaPrice ?? b.item.avg_30d ?? null;

        if (aPrice === null && bPrice === null) return 0;
        if (aPrice === null) return 1;
        if (bPrice === null) return -1;
        return sortDirection === "asc" ? aPrice - bPrice : bPrice - aPrice;
      });
    }

    if (sortColumn === "avgPercent" && sortDirection) {
      entries.sort((a, b) => {
        const aMin = a.listingSummary?.minPrice ?? null;
        const bMin = b.listingSummary?.minPrice ?? null;
        const aUnid = a.displayUnidAvg;
        const bUnid = b.displayUnidAvg;
        const aPct =
          aMin !== null && aUnid && aUnid > 0 ? ((aMin - aUnid) / aUnid) * 100 : null;
        const bPct =
          bMin !== null && bUnid && bUnid > 0 ? ((bMin - bUnid) / bUnid) * 100 : null;

        if (aPct === null && bPct === null) return 0;
        if (aPct === null) return 1;
        if (bPct === null) return -1;
        return sortDirection === "asc" ? aPct - bPct : bPct - aPct;
      });
    }

    return entries;
  }, [activeTab, itemsPage, recentStats, sortColumn, sortDirection]);

  const savedAtByName = useMemo(
    () => new Map(savedItems.map((item) => [item.name.toLowerCase(), item.savedAt])),
    [savedItems]
  );

  const filteredSavedSummaries = useMemo(
    () =>
      filterAndSortSavedSummaries(savedSummaries, {
        category,
        qualityTier,
        maxLevel,
        maxPrice,
        minLevel,
        minPrice,
        priceTarget,
        rarity,
        savedAtByName,
        searchTerm,
        sortColumn,
        sortDirection,
        type,
      }),
    [
      category,
      qualityTier,
      maxLevel,
      maxPrice,
      minLevel,
      minPrice,
      priceTarget,
      rarity,
      savedAtByName,
      savedSummaries,
      searchTerm,
      sortColumn,
      sortDirection,
      type,
    ]
  );

  const pagedSavedSummaries = useMemo(
    () => filteredSavedSummaries.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [currentPage, filteredSavedSummaries, pageSize]
  );

  const savedItemEntries = useMemo(
    () =>
      pagedSavedSummaries.map((item) => ({
        item: {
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
          level_max: item.level_max,
          first_seen: item.first_seen ?? "",
          avg_30d: item.avg_30d,
          unid_min_price: item.unid_min_price,
        } as ItemPageEntry,
        listingSummary: {
          minPrice: null,
          maxPrice: null,
          latestListingPrice: null,
          latestOverallRoll: null,
          latestShinyStat: null,
          quantity: item.listing_count,
          listingCount: item.listing_count,
          lastListedAt: item.last_listed_at,
          icon: null,
          itemType: item.item_type,
        },
        recentStats: {
          unidAvg: null,
          avg80: item.avg_30d,
          emaPrice: item.avg_price,
        },
        displayUnidAvg: item.avg_30d,
        minUnidPrice: item.unid_min_price,
      })),
    [pagedSavedSummaries]
  );

  const itemEntries = activeTab === "saved" ? savedItemEntries : marketItemEntries;
  const effectiveTotalItems = activeTab === "saved" ? filteredSavedSummaries.length : totalItems;
  const totalPages = Math.max(1, Math.ceil(effectiveTotalItems / pageSize));
  const pageJump = pageJumpDraft ?? String(currentPage);
  const isSavedTab = activeTab === "saved";
  const isSavedTabLoading =
    isSavedTab &&
    (!savedItemsHydrated || (savedItems.length > 0 && savedLoadedNamesKey !== savedNamesKey));
  const isTableLoading = isSavedTab ? isSavedTabLoading : isInitialLoad || isLoading;
  const showNewlyListedRefresh = activeTab === "newly-listed";
  const refreshCooldownRemainingMs = Math.max(0, refreshCooldownUntil - nowMs);
  const isRefreshCoolingDown = refreshCooldownRemainingMs > 0;
  const refreshButtonLabel = isRefreshCoolingDown
    ? `Refresh ${formatCooldown(refreshCooldownRemainingMs)}`
    : "Refresh";

  const handleManualRefresh = useCallback(() => {
    if (activeTab !== "newly-listed" || isRefreshCoolingDown) return;
    trackEvent("market_newly_listed_refreshed", { active_tab: activeTab });
    const nextCooldownUntil = Date.now() + NEWLY_LISTED_REFRESH_COOLDOWN_MS;
    setRefreshCooldownUntil(nextCooldownUntil);
    setNowMs(Date.now());
    void fetchItemsPage(true);
  }, [
    activeTab,
    fetchItemsPage,
    isRefreshCoolingDown,
    setNowMs,
    setRefreshCooldownUntil,
  ]);

  const handlePageJumpSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const parsed = Number(pageJump);
      if (!Number.isFinite(parsed)) return;
      const clamped = Math.min(Math.max(1, Math.trunc(parsed)), totalPages);
      trackEvent("market_page_jumped", {
        requested_page: parsed,
        page: clamped,
        total_pages: totalPages,
      });
      setCurrentPage(clamped);
      setPageJumpDraft(null);
    },
    [pageJump, setCurrentPage, setPageJumpDraft, totalPages]
  );

  // Reset page when filters or tab change
  const handleFilterChange = useCallback(() => {
    shouldDebounceNextFetchRef.current = true;
    trackEvent("market_filters_changed", { active_tab: activeTab });
    setCurrentPage(1);
  }, [activeTab, setCurrentPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      queueMicrotask(() => {
        setCurrentPage(totalPages);
      });
    }
  }, [currentPage, setCurrentPage, totalPages]);

  useEffect(() => {
    if (activeTab !== "newly-listed" || refreshCooldownUntil <= nowMs) return;
    const timeout = window.setTimeout(() => {
      setNowMs(Date.now());
    }, Math.min(refreshCooldownUntil - nowMs, 1000));

    return () => window.clearTimeout(timeout);
  }, [activeTab, nowMs, refreshCooldownUntil, setNowMs]);

  return {
    error,
    hasActiveFilters,
    rarity,
    setRarity,
    classFilters,
    setClassFilters,
    minPrice,
    setMinPrice,
    maxPrice,
    setMaxPrice,
    priceTarget,
    setPriceTarget,
    minLevel,
    setMinLevel,
    maxLevel,
    setMaxLevel,
    priceRange,
    category,
    setCategory,
    qualityTier,
    setQualityTier,
    type,
    setType,
    playerCharacters,
    selectedPlayerCharacterId,
    handlePlayerCharacterSelect,
    playerFilterAuthStatus,
    playerFilterSummary,
    handleClearAllFilters,
    handleFilterChange,
    handleSearchSubmit,
    filteredSuggestions,
    searchInput,
    handleSearchInputChange,
    isSearchOpen,
    shouldShowSuggestions,
    setIsSearchOpen,
    handleSearchHighlight,
    isItemsLoading,
    itemsError,
    hasActiveSearch,
    handleClearSearch,
    handleSuggestionSelect,
    hasSearchInput,
    shouldReduceMotion,
    activeTab,
    setActiveTab,
    setSortColumn,
    setSortDirection,
    setCurrentPage,
    showNewlyListedRefresh,
    handleManualRefresh,
    isLoading,
    isRefreshCoolingDown,
    refreshButtonLabel,
    totalPages,
    currentPage,
    savedMissing,
    isSavedTab,
    itemEntries,
    isTableLoading,
    savedItemsHydrated,
    savedItems,
    savedAuthStatus,
    isItemSaved,
    marketQuery,
    isStatsLoading,
    sortColumn,
    sortDirection,
    visibleColumns,
    setVisibleColumns,
    handleSort,
    pageSize,
    setPageSize,
    pageJump,
    setPageJump: setPageJumpDraft,
    handlePageJumpSubmit,
  };
}

export type MarketplaceView = ReturnType<typeof useMarketplaceView>;
