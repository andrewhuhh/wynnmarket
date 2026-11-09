"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { TwoColumnPageLayout } from "@/components/layout/two-column-page-layout";
import { getCategoryLabel } from "@/lib/item-categories";
import { trackEvent } from "@/lib/analytics";
import type { WikiItemSummary } from "./types";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { ItemPriceSection } from "./components/item-price-section";
import { ItemPriceChartSection } from "./components/item-price-chart-section";
import { ItemMarketDetails } from "./components/item-market-details";
import { ItemPriceEstimator } from "./components/item-price-estimator";
import { ItemListingsTable } from "./components/item-listings-table";
import { useItemDetailView, type ItemDetailClientProps } from "./components/use-item-detail-view";
import { CondensedItemHeader, useCondensedHeaderVisibility } from "./components/condensed-item-header";

function PriceEstimatorSkeleton({ surface = "card" }: { surface?: "card" | "embedded" }) {
  const isEmbedded = surface === "embedded";
  return (
    <div className={cn(!isEmbedded && "rounded-lg border bg-card p-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="size-4 rounded-full" />
      </div>
      <div className="mt-4 space-y-3 border-t border-border/70 pt-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    </div>
  );
}

function ItemWikiInfoCard({
  displayName,
  categoryLabel,
  wikiSummary,
}: {
  displayName: string;
  categoryLabel: string;
  wikiSummary: WikiItemSummary;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Item Info</h2>
          <p className="mt-1 text-xs text-muted-foreground">{categoryLabel}</p>
        </div>
        <a
          href={wikiSummary.url}
          target="_blank"
          rel="noreferrer"
          onClick={() =>
            trackEvent("item_external_link_clicked", {
              item_name: displayName,
              destination: "wiki",
            })
          }
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Wiki
        </a>
      </div>
      {wikiSummary.extract ? (
        <p className="mt-4 text-sm leading-6 text-muted-foreground text-pretty">
          {wikiSummary.extract}
        </p>
      ) : (
        <div className="mt-4 rounded-md border border-border/70 bg-muted/20 p-3">
          <p className="text-sm font-medium">{displayName}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            No wiki summary available.
          </p>
        </div>
      )}
    </div>
  );
}

function MobileEstimatorDrawer({
  itemName,
  children,
}: {
  itemName: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isTablet = useMediaQuery("(min-width: 768px)");

  return (
    <Drawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen && !open) {
          trackEvent(
            "price_estimator_opened",
            { item_name: itemName, source: isTablet ? "tablet_drawer" : "mobile_drawer" },
            { createPersonProfile: true }
          );
        }
        setOpen(nextOpen);
      }}
      direction={isTablet ? "right" : "bottom"}
    >
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Open price estimator"
          className="fixed bottom-[var(--mobile-filter-action-bottom)] right-4 z-50 size-9 border shadow xl:hidden"
        >
          <Image
            src="/category-icons/emerald_search.png"
            alt=""
            width={24}
            height={24}
            className="size-6"
            aria-hidden="true"
          />
        </Button>
      </DrawerTrigger>
      <DrawerContent className={cn(isTablet && "w-[380px] max-w-[calc(100vw-2rem)]")}>
        <DrawerHeader className="text-left">
          <DrawerTitle>Price Estimator</DrawerTitle>
        </DrawerHeader>
        <div
          className={cn(
            "overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]",
            isTablet ? "min-h-0 flex-1" : "max-h-[75vh]"
          )}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function ItemDetailClientContent(props: ItemDetailClientProps) {
  const view = useItemDetailView(props);
  const priceSectionRef = useRef<HTMLDivElement | null>(null);
  const isCondensedHeaderVisible = useCondensedHeaderVisibility(priceSectionRef);
  const rollCategoryListingsTable = (
    <ItemListingsTable
      listings={view.resolvedListings}
      state={{
        isEquipment: true,
        hasMore: view.hasMore,
        isLoadingMore: view.isLoadingMore,
        isSortLoading: view.isSortLoading,
        isLoading: view.isListingsLoading,
      }}
      stats={view.resolvedStats}
      getSuggestedListingPrice={view.getSuggestedListingPrice}
      getListingContributions={view.getListingContributions}
      getListingBaselinePrice={view.getListingBaselinePrice}
      getListingRerollAdjustment={view.getListingRerollAdjustment}
      getListingShinyAdjustment={view.getListingShinyAdjustment}
      totalQuantity={view.totalQuantity}
      totalListingCount={
        view.serverListingCount > 0 && view.isListingsLoading
          ? view.serverListingCount
          : view.totalListingCount
      }
      onLoadMore={view.loadMoreListings}
      sortColumn={view.sortColumn}
      sortDirection={view.sortDirection}
      onSort={view.handleSort}
      listingFilter={view.listingFilter}
      onListingFilterChange={view.handleListingFilterChange}
    />
  );
  const categoryLabel = view.resolvedCategory
    ? getCategoryLabel(view.resolvedCategory)
    : "Item";
  const isEstimatorLoading = view.isRollCategory && view.isStatsLoading && !view.resolvedStats;
  const sidebarContent = view.isRollCategory ? (
    isEstimatorLoading ? (
      <PriceEstimatorSkeleton />
    ) : (
      <ItemPriceEstimator
        rollGradient={view.rollGradient}
        priceModel={view.priceModel}
        listings={view.resolvedListings}
        officialData={view.officialData}
        itemName={props.displayName}
      />
    )
  ) : (
    <ItemWikiInfoCard
      displayName={props.displayName}
      categoryLabel={categoryLabel}
      wikiSummary={view.wikiSummary}
    />
  );
  const drawerContent = view.isRollCategory ? (
    isEstimatorLoading ? (
      <PriceEstimatorSkeleton surface="embedded" />
    ) : (
      <ItemPriceEstimator
        rollGradient={view.rollGradient}
        priceModel={view.priceModel}
        listings={view.resolvedListings}
        officialData={view.officialData}
        itemName={props.displayName}
        surface="embedded"
      />
    )
  ) : null;
  const rollCategoryMarketDetails =
    view.resolvedStats && view.isRollCategory ? (
      <details open className="group mb-10">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 group-open:mb-4 [&::-webkit-details-marker]:hidden">
          <h2 className="text-lg font-semibold">Market details</h2>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <ItemMarketDetails
          stats={view.resolvedStats}
          listings={view.resolvedListings}
          isRollCategory={view.isRollCategory}
          rollGradient={view.rollGradient}
          priceModel={view.priceModel}
          minPrice={view.minPrice}
          volatilityIndex={view.volatilityIndex}
          isLoading={view.isStatsLoading}
          rollScatterData={view.rollScatterData}
          rollScatterInliers={view.rollScatterInliers}
          rollScatterOutliers={view.rollScatterOutliers}
          rollRegressionLine={view.rollRegressionLine}
          totalListingCount={view.totalListingCount}
          totalListingCount30d={view.totalListingCount30d}
        />
      </details>
    ) : null;

  return (
    <>
      <CondensedItemHeader
        itemName={props.displayName}
        imageUrl={props.imageUrl}
        metaText={props.headerMetaText}
        metaRarity={props.headerMetaRarity}
        isNew={props.isNewItem}
        backHref={props.backHref}
        latestAvg80={view.latestAvg80}
        latestSecondaryPrice={view.latestSecondaryPrice}
        avg80DiffPercent={view.avg80DiffPercent}
        secondaryPriceLabel={view.secondaryPriceLabel}
        secondaryDiffPercent={view.secondaryDiffPercent}
        statsRangeLabel={view.statsRangeLabel}
        isHistoryLoading={view.isHistoryLoading}
        isListingsLoading={view.isListingsLoading}
        visible={isCondensedHeaderVisible}
      />
      <TwoColumnPageLayout
        header={view.serverHeader}
        sidebar={sidebarContent}
        layoutClassName="[--sidebar-sticky-top:calc(var(--announcement-height)+5.75rem)]"
      >
      {view.loadError && (
        <p className="mb-6 text-pretty text-sm text-destructive">{view.loadError}</p>
      )}
      <div ref={priceSectionRef}>
        <ItemPriceSection
          listings={view.resolvedListings}
          latestAvg80={view.latestAvg80}
          latestSecondaryPrice={view.latestSecondaryPrice}
          secondaryPriceLabel={view.secondaryPriceLabel}
          avg80DiffPercent={view.avg80DiffPercent}
          secondaryDiffPercent={view.secondaryDiffPercent}
          minPrice={view.minPrice}
          statsRangeLabel={view.statsRangeLabel}
          isHistoryLoading={view.isHistoryLoading}
          isListingsLoading={view.isListingsLoading}
        />
      </div>
      <ItemPriceChartSection
        history={view.resolvedHistory}
        timeRange={view.timeRange}
        onTimeRangeChange={view.setTimeRange}
        isHistoryLoading={view.isHistoryLoading}
        seriesKeys={view.chartSeriesKeys}
        showUnidentifiedSeries={view.isRollCategory}
      />
      {view.isRollCategory ? (
        <MobileEstimatorDrawer itemName={props.displayName}>{drawerContent}</MobileEstimatorDrawer>
      ) : (
        <div className="mb-10 xl:hidden">{sidebarContent}</div>
      )}
      {view.isRollCategory && view.isStatsLoading && !view.resolvedStats && (
        <section className="mb-10">
          <Skeleton className="mb-4 h-7 w-36" />
          <Skeleton className="h-48 w-full" />
        </section>
      )}
      {view.resolvedStats && view.isRollCategory && (
        <>
          {rollCategoryMarketDetails}
          <section className="mb-10">{rollCategoryListingsTable}</section>
        </>
      )}
      {!view.isRollCategory && view.isStatsLoading && !view.resolvedStats && (
        <section className="mb-10 max-w-md">
          <Skeleton className="mb-4 h-7 w-36" />
          <Skeleton className="h-48 w-full" />
        </section>
      )}
      {view.resolvedStats && !view.isRollCategory ? (
        <section className="mb-10">
          <div className="grid gap-8 lg:grid-cols-2">
            <details open className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 group-open:mb-4 [&::-webkit-details-marker]:hidden">
                <h2 className="text-lg font-semibold">Market details</h2>
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <ItemMarketDetails
                stats={view.resolvedStats}
                listings={view.resolvedListings}
                isRollCategory={view.isRollCategory}
                rollGradient={view.rollGradient}
                priceModel={view.priceModel}
                minPrice={view.minPrice}
                volatilityIndex={view.volatilityIndex}
                isLoading={view.isStatsLoading}
                rollScatterData={view.rollScatterData}
                rollScatterInliers={view.rollScatterInliers}
                rollScatterOutliers={view.rollScatterOutliers}
                rollRegressionLine={view.rollRegressionLine}
                totalListingCount={view.totalListingCount}
                totalListingCount30d={view.totalListingCount30d}
              />
            </details>
            <ItemListingsTable
              listings={view.resolvedListings}
              state={{
                isEquipment: false,
                hasMore: view.hasMore,
                isLoadingMore: view.isLoadingMore,
                isSortLoading: view.isSortLoading,
                isLoading: view.isListingsLoading,
              }}
              stats={view.resolvedStats}
              getSuggestedListingPrice={view.getSuggestedListingPrice}
              getListingContributions={view.getListingContributions}
              getListingBaselinePrice={view.getListingBaselinePrice}
              getListingRerollAdjustment={view.getListingRerollAdjustment}
              getListingShinyAdjustment={view.getListingShinyAdjustment}
              totalQuantity={view.totalQuantity}
              totalListingCount={view.totalListingCount}
              onLoadMore={view.loadMoreListings}
              sortColumn={view.sortColumn}
              sortDirection={view.sortDirection}
              onSort={view.handleSort}
              listingFilter={view.listingFilter}
              onListingFilterChange={view.handleListingFilterChange}
            />
          </div>
        </section>
      ) : !view.isRollCategory ? (
        <ItemListingsTable
          listings={view.resolvedListings}
          state={{
            isEquipment: view.isRollCategory,
            hasMore: view.hasMore,
            isLoadingMore: view.isLoadingMore,
            isSortLoading: view.isSortLoading,
            isLoading: view.isListingsLoading,
          }}
          stats={view.resolvedStats}
          getSuggestedListingPrice={view.getSuggestedListingPrice}
          getListingContributions={view.getListingContributions}
          getListingBaselinePrice={view.getListingBaselinePrice}
          getListingRerollAdjustment={view.getListingRerollAdjustment}
          getListingShinyAdjustment={view.getListingShinyAdjustment}
          totalQuantity={view.totalQuantity}
          totalListingCount={
            view.serverListingCount > 0 && view.isListingsLoading
              ? view.serverListingCount
              : view.totalListingCount
          }
          onLoadMore={view.loadMoreListings}
          sortColumn={view.sortColumn}
          sortDirection={view.sortDirection}
          onSort={view.handleSort}
          listingFilter={view.listingFilter}
          onListingFilterChange={view.handleListingFilterChange}
        />
      ) : null}
      {view.serverItemDetails}
      </TwoColumnPageLayout>
    </>
  );
}

export default function ItemDetailClient(props: ItemDetailClientProps) {
  return <ItemDetailClientContent key={`${props.itemName}:${props.displayName}`} {...props} />;
}
