"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { AppNavigation } from "@/components/layout/app-navigation";
import { SidebarColumn } from "@/components/layout/sidebar-column";
import { MobileFiltersTrigger } from "@/components/marketplace/mobile-filters-trigger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { UnderlineTabs } from "@/components/shared/underline-tabs";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { ItemIcon } from "@/components/item/item-icon";
import { TradeSideBadge, TradeStatusBadge } from "@/components/trade/trade-badges";
import {
  TradeListingActionBar,
  TradeListingEditDialog,
  useTradeListingActions,
  type TradeListingAction,
} from "@/components/trade/trade-listing-actions";
import {
  TRADE_ROW_GRID,
  TRADE_ROW_MIN_W,
  TradeListingRow,
} from "@/components/trade/trade-listing-row";
import {
  formatExpiresIn,
  getAccessToken,
  parseEmeraldPriceInput,
  TRADE_PRICE_MODE_SHORT_LABELS,
} from "@/components/trade/trade-utils";
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { trackEvent } from "@/lib/analytics";
import {
  TRADE_PAGE_SIZE_DEFAULT,
  TRADE_PAGE_SIZES,
  type TradeListing,
  type TradeSort,
} from "@/lib/trade-board";
import { useWynncraftConnection } from "@/lib/wynncraft-connection-client";
import { cn, getRarityBadgeClass, getRarityTextClass, rarityColors } from "@/lib/utils";

const RARITIES = ["Common", "Unique", "Rare", "Legendary", "Fabled", "Mythic", "Set"] as const;

const SORT_OPTIONS: { value: TradeSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price ↑" },
  { value: "price_desc", label: "Price ↓" },
  { value: "roll_desc", label: "Best roll" },
  { value: "expiring", label: "Expiring soon" },
];

export type TradeBoardTab = "all" | "sell" | "buy" | "mine";

const TABS: { id: TradeBoardTab; label: string; shortLabel?: string }[] = [
  { id: "all", label: "All" },
  { id: "sell", label: "Sell Offers", shortLabel: "Sell" },
  { id: "buy", label: "Buy Requests", shortLabel: "Buy" },
  { id: "mine", label: "Mine" },
];

interface TradeViewState {
  tab: TradeBoardTab;
  searchInput: string;
  search: string;
  rarities: string[];
  sort: TradeSort;
  minPrice: number | null;
  maxPrice: number | null;
  page: number;
  pageSize: number;
  lister: string | null;
}

interface TradeDataState {
  listings: TradeListing[];
  total: number;
  isLoading: boolean;
  error: string | null;
  degraded: boolean;
}

interface TradeMineState {
  listings: TradeListing[];
  isLoading: boolean;
  error: string | null;
  loaded: boolean;
}

type PatchAction<T> = Partial<T> | ((state: T) => Partial<T>);

function patchReducer<T>(state: T, action: PatchAction<T>): T {
  const patch = typeof action === "function" ? action(state) : action;
  return { ...state, ...patch };
}

interface ListingsResponse {
  listings?: TradeListing[];
  total?: number;
  error?: string;
}

export interface TradeBoardClientProps {
  initialListings: TradeListing[];
  initialTotal: number;
  initialDegraded: boolean;
  initialView: {
    tab: TradeBoardTab;
    search: string;
    rarities: string[];
    sort: TradeSort;
    minPrice: number | null;
    maxPrice: number | null;
    page: number;
    pageSize: number;
    lister: string | null;
  };
}

function buildListQuery(view: TradeViewState): string {
  const params = new URLSearchParams();
  if (view.tab === "sell" || view.tab === "buy") {
    params.set("side", view.tab);
  }
  if (view.search) params.set("search", view.search);
  if (view.rarities.length > 0) params.set("rarity", view.rarities.join(","));
  if (view.sort !== "newest") params.set("sort", view.sort);
  if (view.minPrice !== null) params.set("min_price", String(view.minPrice));
  if (view.maxPrice !== null) params.set("max_price", String(view.maxPrice));
  if (view.lister) params.set("lister", view.lister);
  if (view.page !== 1) params.set("page", String(view.page));
  if (view.pageSize !== TRADE_PAGE_SIZE_DEFAULT) params.set("page_size", String(view.pageSize));
  return params.toString();
}

function buildUrlQuery(view: TradeViewState): string {
  const params = new URLSearchParams(buildListQuery(view));
  if (view.tab === "mine") params.set("tab", "mine");
  return params.toString();
}

export function TradeBoardClient({
  initialListings,
  initialTotal,
  initialDegraded,
  initialView,
}: TradeBoardClientProps) {
  const pathname = usePathname();

  const [view, dispatchView] = useReducer(patchReducer<TradeViewState>, {
    tab: initialView.tab,
    searchInput: initialView.search,
    search: initialView.search,
    rarities: initialView.rarities,
    sort: initialView.sort,
    minPrice: initialView.minPrice,
    maxPrice: initialView.maxPrice,
    page: initialView.page,
    pageSize: initialView.pageSize,
    lister: initialView.lister,
  });

  const [data, dispatchData] = useReducer(patchReducer<TradeDataState>, {
    listings: initialListings,
    total: initialTotal,
    isLoading: false,
    error: null,
    degraded: initialDegraded,
  });

  const [mine, dispatchMine] = useReducer(patchReducer<TradeMineState>, {
    listings: [],
    isLoading: false,
    error: null,
    loaded: false,
  });

  const [editListing, setEditListing] = useState<TradeListing | null>(null);
  const { authStatus } = useWynncraftConnection();

  const listQuery = useMemo(() => buildListQuery(view), [view]);
  const urlQuery = useMemo(() => buildUrlQuery(view), [view]);
  const initialListQueryRef = useRef<string | null>(null);
  const hasFetchedRef = useRef(false);
  if (initialListQueryRef.current === null) {
    initialListQueryRef.current = listQuery;
  }

  useEffect(() => {
    trackEvent("trade_board_viewed", { tab: initialView.tab });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once on mount
  }, []);

  // Keep the URL in sync with the current view (marketplace pattern).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const currentSearch = window.location.search.replace(/^\?/, "");
    if (urlQuery === currentSearch) return;
    const nextUrl = urlQuery ? `${pathname}?${urlQuery}` : pathname;
    window.history.replaceState(window.history.state, "", nextUrl);
  }, [urlQuery, pathname]);

  // Fetch public listings when the query changes (SSR provided the first page).
  useEffect(() => {
    if (view.tab === "mine") return;
    if (!hasFetchedRef.current && listQuery === initialListQueryRef.current) {
      hasFetchedRef.current = true;
      return;
    }
    hasFetchedRef.current = true;

    const controller = new AbortController();
    dispatchData({ isLoading: true, error: null });

    fetch(`/api/trade/listings${listQuery ? `?${listQuery}` : ""}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as ListingsResponse | null;
        if (!response.ok) {
          throw new Error(payload?.error ?? "Failed to load listings.");
        }
        dispatchData({
          listings: payload?.listings ?? [],
          total: payload?.total ?? 0,
          isLoading: false,
          degraded: false,
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        dispatchData({
          isLoading: false,
          error: error instanceof Error ? error.message : "Failed to load listings.",
        });
      });

    return () => controller.abort();
  }, [listQuery, view.tab]);

  const loadMine = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      dispatchMine({ listings: [], isLoading: false, loaded: false });
      return;
    }

    dispatchMine({ isLoading: true, error: null });
    try {
      const response = await fetch("/api/trade/listings?mine=1", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await response.json().catch(() => null)) as ListingsResponse | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? "Failed to load your listings.");
      }
      dispatchMine({
        listings: payload?.listings ?? [],
        isLoading: false,
        loaded: true,
      });
    } catch (error) {
      dispatchMine({
        isLoading: false,
        error: error instanceof Error ? error.message : "Failed to load your listings.",
      });
    }
  }, []);

  useEffect(() => {
    if (view.tab !== "mine" || authStatus !== "signed-in" || mine.loaded || mine.isLoading) {
      return;
    }
    void loadMine();
  }, [view.tab, authStatus, mine.loaded, mine.isLoading, loadMine]);

  const { pendingId, runAction, runEdit } = useTradeListingActions({
    source: "trade_board",
    onUpdated: (listing) =>
      dispatchMine((current) => ({
        listings: current.listings.map((entry) => (entry.id === listing.id ? listing : entry)),
      })),
    onDeleted: (listingId) =>
      dispatchMine((current) => ({
        listings: current.listings.filter((entry) => entry.id !== listingId),
      })),
  });

  const handleTabChange = useCallback(
    (tabId: string) => {
      const tab = (TABS.find((entry) => entry.id === tabId)?.id ?? "all") as TradeBoardTab;
      trackEvent("trade_filter_changed", { filter: "side", value: tab });
      dispatchView({ tab, page: 1 });
    },
    []
  );

  const handleRarityChange = useCallback((rarities: string[]) => {
    trackEvent("trade_filter_changed", { filter: "rarity", value: rarities.join(",") });
    dispatchView({ rarities, page: 1 });
  }, []);

  const handleSortChange = useCallback((sort: TradeSort) => {
    trackEvent("trade_filter_changed", { filter: "sort", value: sort });
    dispatchView({ sort, page: 1 });
  }, []);

  const handleSearchSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    dispatchView((current) => {
      const nextSearch = current.searchInput.trim();
      return nextSearch === current.search ? {} : { search: nextSearch, page: 1 };
    });
  }, []);

  const handleClearSearch = useCallback(() => {
    dispatchView({ searchInput: "", search: "", page: 1 });
  }, []);

  const handleRowClick = useCallback((listing: TradeListing) => {
    trackEvent("trade_listing_row_clicked", { listing_id: listing.id, side: listing.side });
  }, []);

  const hasActiveFilters =
    view.rarities.length > 0 ||
    view.search.length > 0 ||
    view.minPrice !== null ||
    view.maxPrice !== null ||
    view.lister !== null;

  const totalPages = Math.max(1, Math.ceil(data.total / view.pageSize));
  const setPage = useCallback((updater: (page: number) => number) => {
    dispatchView((current) => ({ page: Math.max(1, updater(current.page)) }));
  }, []);

  const listerName = useMemo(() => {
    if (!view.lister) return null;
    return (
      data.listings.find((listing) => listing.lister_uuid === view.lister)?.lister_username ?? null
    );
  }, [data.listings, view.lister]);

  const filters = (
    <TradeFilters
      sort={view.sort}
      onSortChange={handleSortChange}
      rarities={view.rarities}
      onRaritiesChange={handleRarityChange}
      minPrice={view.minPrice}
      maxPrice={view.maxPrice}
      onPriceRangeChange={(minPrice, maxPrice) => dispatchView({ minPrice, maxPrice, page: 1 })}
    />
  );

  return (
    <div className="py-4 pb-20">
      <MobileFiltersTrigger active={hasActiveFilters}>{filters}</MobileFiltersTrigger>
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,56rem)_320px] xl:justify-center xl:gap-8">
        <div className="min-w-0 xl:order-0 xl:max-w-4xl">
          <header className="pt-6 pb-4 text-left md:mb-4">
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold text-primary sm:text-4xl">Trade Board</h1>
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                Beta
              </Badge>
            </div>
            <p className="text-muted-foreground">
              Player-to-player sell offers and buy requests.
            </p>
            <AppNavigation className="mt-4 xl:hidden" showTitle={false} />
          </header>

          <TradeSearchSection
            searchInput={view.searchInput}
            hasActiveSearch={view.search.length > 0}
            onSearchInputChange={(value) => dispatchView({ searchInput: value })}
            onSearchSubmit={handleSearchSubmit}
            onClearSearch={handleClearSearch}
          />

          <div className="mb-4 flex w-full flex-wrap items-center justify-between gap-3">
            <UnderlineTabs
              tabs={TABS}
              activeTab={view.tab}
              onTabChange={handleTabChange}
              ariaLabel="Trade board tabs"
              className="min-w-0 flex-1"
            />
            {view.tab !== "mine" && totalPages > 1 ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={view.page <= 1}
                  onClick={() => setPage((page) => page - 1)}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-3" />
                </Button>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {view.page}/{totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={view.page >= totalPages}
                  onClick={() => setPage((page) => page + 1)}
                  aria-label="Next page"
                >
                  <ChevronRight className="size-3" />
                </Button>
              </div>
            ) : null}
          </div>

          {view.lister ? (
            <div className="mb-3">
              <Badge variant="outline" className="gap-1.5 py-1 pl-2.5 pr-1.5">
                Lister: {listerName ?? `${view.lister.slice(0, 8)}…`}
                <button
                  type="button"
                  aria-label="Clear lister filter"
                  className="rounded-sm p-0.5 hover:bg-accent"
                  onClick={() => dispatchView({ lister: null, page: 1 })}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            </div>
          ) : null}

          {view.tab === "mine" ? (
            <TradeMineSection
              authStatus={authStatus}
              mine={mine}
              pendingId={pendingId}
              onAction={(listing, action) => void runAction(listing, action)}
              onEdit={setEditListing}
            />
          ) : (
            <TradeListingsSection
              data={data}
              view={view}
              totalPages={totalPages}
              setPage={setPage}
              onPageSizeChange={(pageSize) => dispatchView({ pageSize, page: 1 })}
              onRowClick={handleRowClick}
            />
          )}
        </div>

        <SidebarColumn>
          <aside className="sticky top-[calc(var(--announcement-height)+1.5rem)] h-fit w-full">
            <div className="hidden xl:block">{filters}</div>
          </aside>
        </SidebarColumn>
      </div>

      <TradeListingEditDialog
        listing={editListing}
        onOpenChange={(open) => {
          if (!open) setEditListing(null);
        }}
        onSubmit={runEdit}
      />
    </div>
  );
}

function TradeListingsHeader() {
  return (
    <div
      className={cn(
        "sticky top-[var(--announcement-height)] z-10 grid gap-4 border-b border-border bg-background px-4 py-2 text-xs font-semibold uppercase text-muted-foreground md:pt-6",
        TRADE_ROW_GRID,
        TRADE_ROW_MIN_W
      )}
    >
      <span>Item</span>
      <span>Roll</span>
      <span className="text-right">Price</span>
      <span className="text-right">Lister</span>
      <span className="text-right">Age</span>
    </div>
  );
}

function TradeListingSkeletonRow() {
  return (
    <div
      className={cn(
        "grid items-center gap-4 border-b border-border/50 px-4 py-3",
        TRADE_ROW_GRID,
        TRADE_ROW_MIN_W
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Skeleton className="size-9 rounded-sm" />
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="h-5 w-32" />
      <div className="flex justify-end">
        <Skeleton className="h-4 w-16" />
      </div>
      <Skeleton className="h-7 w-7 justify-self-end rounded-sm" />
      <div className="flex justify-end">
        <Skeleton className="h-3 w-10" />
      </div>
    </div>
  );
}

function TradeListingsSection({
  data,
  view,
  totalPages,
  setPage,
  onPageSizeChange,
  onRowClick,
}: {
  data: TradeDataState;
  view: TradeViewState;
  totalPages: number;
  setPage: (updater: (page: number) => number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onRowClick: (listing: TradeListing) => void;
}) {
  return (
    <>
      {data.error ? (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {data.error}
        </div>
      ) : null}
      <div className="max-w-full overflow-x-auto">
        <TradeListingsHeader />
        {data.isLoading ? (
          Array.from({ length: 8 }).map((_, index) => (
            <TradeListingSkeletonRow key={`trade-row-loading-${index}`} />
          ))
        ) : data.listings.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">
            {data.degraded ? (
              <p className="text-sm">Trade Board is warming up.</p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm">No listings match.</p>
                <Button asChild size="sm">
                  <Link href="/trade/new">Post a listing</Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          data.listings.map((listing) => (
            <TradeListingRow key={listing.id} listing={listing} onClick={onRowClick} />
          ))
        )}
      </div>

      {!data.isLoading && data.listings.length > 0 ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="trade-page-size" className="text-sm text-muted-foreground">
              Rows
            </label>
            <Select
              value={String(view.pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value))}
            >
              <SelectTrigger id="trade-page-size" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TRADE_PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {totalPages > 1 ? (
            <div className="flex items-center gap-4">
              <Button
                variant="secondary"
                disabled={view.page <= 1}
                onClick={() => setPage((page) => page - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">
                {view.page}/{totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={view.page >= totalPages}
                onClick={() => setPage((page) => page + 1)}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function TradeMineSection({
  authStatus,
  mine,
  pendingId,
  onAction,
  onEdit,
}: {
  authStatus: "loading" | "signed-in" | "signed-out";
  mine: TradeMineState;
  pendingId: string | null;
  onAction: (listing: TradeListing, action: TradeListingAction) => void;
  onEdit: (listing: TradeListing) => void;
}) {
  if (authStatus === "loading") {
    return (
      <div className="space-y-2 py-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (authStatus === "signed-out") {
    return (
      <div className="py-12 text-center text-muted-foreground">
        <div className="mx-auto max-w-md space-y-3">
          <p className="text-sm">
            {signInEnabled ? "Sign in to manage your listings." : "Managing listings isn't available yet."}
          </p>
          {signInEnabled ? (
            <Button type="button" size="sm" onClick={() => requestAuthDialog("trade_mine")}>
              Sign in/up
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (mine.error) {
    return (
      <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
        {mine.error}
      </div>
    );
  }

  if (mine.isLoading || !mine.loaded) {
    return (
      <div className="space-y-2 py-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (mine.listings.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        <div className="mx-auto max-w-md space-y-3">
          <p className="text-sm">No listings yet.</p>
          <Button asChild size="sm">
            <Link href="/trade/new">Post a listing</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="divide-y divide-border/50">
      {mine.listings.map((listing) => (
        <TradeMineRow
          key={listing.id}
          listing={listing}
          pending={pendingId === listing.id}
          onAction={onAction}
          onEdit={onEdit}
        />
      ))}
    </div>
  );
}

function TradeMineRow({
  listing,
  pending,
  onAction,
  onEdit,
}: {
  listing: TradeListing;
  pending: boolean;
  onAction: (listing: TradeListing, action: TradeListingAction) => void;
  onEdit: (listing: TradeListing) => void;
}) {
  const isActive = listing.status === "active" && new Date(listing.expires_at) > new Date();
  const effectiveStatus =
    listing.status === "active" && !isActive ? "expired" : listing.status;

  const nameBlock = (
    <span className="flex min-w-0 items-center gap-3">
      <ItemIcon
        src={listing.icon_url}
        alt={listing.display_name}
        size="size-9"
        className="shrink-0 rounded-sm border bg-muted/40 p-1"
        lazy
      />
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("min-w-0 truncate font-medium", getRarityTextClass(listing.rarity))}>
            {listing.display_name}
          </span>
          <TradeSideBadge side={listing.side} className="shrink-0" />
          <TradeStatusBadge status={effectiveStatus} className="shrink-0" />
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
          {isActive ? `Expires in ${formatExpiresIn(listing.expires_at)}` : null}
          {isActive && listing.amount > 1 ? " · " : null}
          {listing.amount > 1 ? `×${listing.amount.toLocaleString("en-US")}` : null}
        </span>
      </span>
    </span>
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-2 py-3 sm:px-4">
      <div className="min-w-0 flex-1 basis-64">
        {isActive ? (
          <Link href={`/trade/listing/${listing.id}`} className="block hover:opacity-80">
            {nameBlock}
          </Link>
        ) : (
          nameBlock
        )}
      </div>
      <div className="text-right text-sm">
        {listing.price_mode === "offers" || listing.price === null ? (
          <span className="font-semibold text-muted-foreground">
            {TRADE_PRICE_MODE_SHORT_LABELS[listing.price_mode]}
          </span>
        ) : (
          <PriceDisplay price={listing.price} className="font-semibold" />
        )}
      </div>
      <TradeListingActionBar
        listing={listing}
        pending={pending}
        onAction={onAction}
        onEdit={onEdit}
        className="basis-full sm:basis-auto"
      />
    </div>
  );
}

function TradeSearchSection({
  searchInput,
  hasActiveSearch,
  onSearchInputChange,
  onSearchSubmit,
  onClearSearch,
}: {
  searchInput: string;
  hasActiveSearch: boolean;
  onSearchInputChange: (value: string) => void;
  onSearchSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClearSearch: () => void;
}) {
  const hasSearchInput = searchInput.trim().length > 0;

  return (
    <div className="mb-6 space-y-3">
      <form
        className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
        onSubmit={onSearchSubmit}
      >
        <div className="relative min-w-0 flex-1">
          <Input
            aria-label="Search for an item"
            placeholder="Search for an item..."
            value={searchInput}
            onChange={(event) => onSearchInputChange(event.target.value)}
            className={cn("border-border shadow-xs", hasActiveSearch ? "pr-9" : "")}
          />
          {hasActiveSearch ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Clear search"
              onClick={onClearSearch}
              className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          ) : null}
        </div>
        <Button type="submit" disabled={!hasSearchInput} className="w-full sm:w-auto">
          Search
        </Button>
        <Button asChild variant="secondary" className="w-full sm:w-auto">
          <Link href="/trade/new">Post a listing</Link>
        </Button>
      </form>
    </div>
  );
}

function TradeFilters({
  sort,
  onSortChange,
  rarities,
  onRaritiesChange,
  minPrice,
  maxPrice,
  onPriceRangeChange,
}: {
  sort: TradeSort;
  onSortChange: (sort: TradeSort) => void;
  rarities: string[];
  onRaritiesChange: (rarities: string[]) => void;
  minPrice: number | null;
  maxPrice: number | null;
  onPriceRangeChange: (minPrice: number | null, maxPrice: number | null) => void;
}) {
  const [minInput, setMinInput] = useState(minPrice !== null ? String(minPrice) : "");
  const [maxInput, setMaxInput] = useState(maxPrice !== null ? String(maxPrice) : "");

  const applyPriceRange = () => {
    const nextMin = minInput.trim() ? parseEmeraldPriceInput(minInput) : null;
    const nextMax = maxInput.trim() ? parseEmeraldPriceInput(maxInput) : null;
    onPriceRangeChange(nextMin, nextMax);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <Label htmlFor="trade-sort">Sort</Label>
        <Select value={sort} onValueChange={(value) => onSortChange(value as TradeSort)}>
          <SelectTrigger id="trade-sort" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label>Price Range</Label>
        <div className="flex items-end gap-2">
          <Input
            aria-label="Minimum price"
            placeholder="Min (90le)"
            value={minInput}
            onChange={(event) => setMinInput(event.target.value)}
            className="flex-1 tabular-nums"
          />
          <Input
            aria-label="Maximum price"
            placeholder="Max (2stx)"
            value={maxInput}
            onChange={(event) => setMaxInput(event.target.value)}
            className="flex-1 tabular-nums"
          />
          <Button type="button" size="icon" aria-label="Apply price range" onClick={applyPriceRange}>
            <Play className="size-4" />
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <Label>Rarity</Label>
        <div className="flex flex-wrap gap-2">
          {RARITIES.map((rarity) => {
            const isChecked = rarities.includes(rarity);
            return (
              <button
                type="button"
                key={rarity}
                className={cn(
                  "inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm transition-colors",
                  isChecked
                    ? getRarityBadgeClass(rarity)
                    : "border-border bg-background hover:bg-accent hover:text-accent-foreground",
                  !isChecked && getRarityTextClass(rarity)
                )}
                onClick={() => {
                  onRaritiesChange(
                    isChecked
                      ? rarities.filter((entry) => entry !== rarity)
                      : [...rarities, rarity]
                  );
                }}
              >
                <span className={cn(isChecked && rarityColors[rarity] && "font-medium")}>
                  {rarity}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
