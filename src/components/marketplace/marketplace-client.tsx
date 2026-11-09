"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MarketplaceTabs } from "@/components/marketplace/marketplace-tabs";
import { AppNavigation } from "@/components/layout/app-navigation";
import { SidebarColumn } from "@/components/layout/sidebar-column";
import { ChevronLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import { PAGE_SIZE_OPTIONS, type MarketplaceClientProps, useMarketplaceView } from "./use-marketplace-view";
import { MarketplaceMobileFilters } from "./marketplace-mobile-filters";
import { MarketplaceSidebarSection } from "./marketplace-sidebar-section";
import { MarketplaceSearchSection } from "./marketplace-search-section";
import { MarketplaceListingsSection } from "./marketplace-listings-section";
import { MarketColumnSettings } from "./market-column-settings";


export function MarketplaceClient(props: MarketplaceClientProps) {
  const view = useMarketplaceView(props);
  const {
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
    itemEntries,
    isTableLoading,
    pageSize,
    setPageSize,
    pageJump,
    setPageJump,
    handlePageJumpSubmit,
  } = view;

  return (
    <div className="py-4 pb-20">
      {/* Mobile filters trigger — top-right, below the global hamburger menu. */}
      <MarketplaceMobileFilters view={view} />
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,56rem)_320px] xl:justify-center xl:gap-8">
        <div className="min-w-0 xl:order-0 xl:max-w-4xl">
          <header className="pt-6 pb-4 text-left md:mb-4">
            <h1 className="mb-2 text-3xl font-bold text-primary sm:text-4xl">
              Wynncraft Market
            </h1>
            <p className="text-muted-foreground">
              Trademarket listings in real-time.
            </p>
            <AppNavigation className="mt-4 xl:hidden" showTitle={false} />
          </header>

          <MarketplaceSearchSection view={view} />

          {/* Tabs */}
          <div className="mb-4 w-full flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <MarketplaceTabs
                activeTab={activeTab}
                onTabChange={(tab) => {
                  trackEvent("market_tab_changed", {
                    from_tab: activeTab,
                    to_tab: tab,
                  });
                  setActiveTab(tab);
                  setSortColumn(null);
                  setSortDirection(null);
                  setCurrentPage(1);
                }}
              />
              {showNewlyListedRefresh && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleManualRefresh}
                  disabled={isLoading || isRefreshCoolingDown}
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                >
                  <RefreshCw className={cn("size-3", isLoading && "animate-spin")} />
                  {refreshButtonLabel}
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {activeTab !== "newly-listed" ? (
                <MarketColumnSettings
                  visibleColumns={view.visibleColumns}
                  onVisibleColumnsChange={view.setVisibleColumns}
                />
              ) : null}
              {totalPages > 1 && (
                <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => p - 1)}
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-3" />
                </Button>
                <span className="text-muted-foreground tabular-nums text-sm">
                  {currentPage}/{totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => p + 1)}
                  aria-label="Next page"
                >
                  <ChevronRight className="size-3" />
                </Button>
                </>
              )}
            </div>
          </div>

          <MarketplaceListingsSection view={view} />

          {/* Pagination */}
          {!isTableLoading && itemEntries.length > 0 && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <label htmlFor="page-size" className="text-sm text-muted-foreground">
                      Rows
                    </label>
                    <Select
                      value={String(pageSize)}
                      onValueChange={(value) => {
                        setPageSize(Number(value));
                        setCurrentPage(1);
                      }}
                    >
                      <SelectTrigger id="page-size" size="sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAGE_SIZE_OPTIONS.map((size) => (
                          <SelectItem key={size} value={String(size)}>
                            {size}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={handlePageJumpSubmit}
                  >
                    <label htmlFor="page-jump" className="text-sm text-muted-foreground">
                      Jump to
                    </label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="page-jump"
                        type="number"
                        min={1}
                        max={totalPages}
                        value={pageJump}
                        onChange={(event) => setPageJump(event.target.value)}
                        className="w-20 tabular-nums"
                      />
                      <Button type="submit" variant="secondary">
                        Go
                      </Button>
                    </div>
                  </form>
                </div>
                <div className="flex items-center gap-4">
                  {totalPages > 1 && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={currentPage <= 1}
                        onClick={() => setCurrentPage((p) => p - 1)}
                        aria-label="Previous page"
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                      <span className="text-muted-foreground tabular-nums text-sm">
                        {currentPage}/{totalPages}
                      </span>
                      <Button
                        variant="secondary"
                        disabled={currentPage >= totalPages}
                        onClick={() => setCurrentPage((p) => p + 1)}
                        aria-label="Next page"
                      >
                        <ChevronRight className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
          )}
        </div>

        <MarketplaceSidebarSection view={view} />
      </div>
    </div>
  );
}
