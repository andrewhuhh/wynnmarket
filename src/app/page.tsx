import type { Metadata } from "next";
import { MarketplaceClient } from "@/components/marketplace/marketplace-client";
import { fetchItemsPageServer } from "@/lib/server-data";
import { parsePriceFilterTarget } from "@/lib/price-filter-targets";
import { parseMaterialQualityTier } from "@/lib/material-quality";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Wynncraft Market - Browse Real-Time Trade Market Listings",
  description:
    "Browse real-time Wynncraft trade market listings with price history tracking. Search items, filter by category, rarity, and type. Track prices and market trends.",
  openGraph: {
    title: "Wynncraft Market",
    description: "Browse real-time Wynncraft trade market listings",
    type: "website",
    images: [{ url: "/opengraph-image" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Wynncraft Market - Browse Real-Time Trade Market Listings",
    description:
      "Browse real-time Wynncraft trade market listings with price history tracking. Search items, filter by category, rarity, and type. Track prices and market trends.",
    images: ["/twitter-image"],
  },
};

interface PageProps {
  searchParams: Promise<{
    page?: string;
    page_size?: string;
    tab?: string;
    category?: string;
    quality?: string;
    rarity?: string;
    type?: string;
    class?: string;
    min_price?: string;
    max_price?: string;
    min_level?: string;
    max_level?: string;
    search?: string;
    sort?: string;
    direction?: string;
    price_target?: string;
  }>;
}

export default async function TrademarketPage({ searchParams }: PageProps) {
  const params = await searchParams;
  
  const page = params.page ? Number.parseInt(params.page, 10) : 1;
  const pageSize = params.page_size ? Number.parseInt(params.page_size, 10) : 50;
  const tab =
    params.tab === "newly-listed" || params.tab === "saved" ? params.tab : "popular";
  const category = params.category ?? "all";
  const qualityTier = category === "crafting-material" ? parseMaterialQualityTier(params.quality) : null;
  const rarity = params.rarity ? params.rarity.split(",").filter(Boolean) : [];
  const type = params.type ? params.type.split(",").filter(Boolean) : [];
  const classFilters = params.class ? params.class.split(",").filter(Boolean) : [];
  const minPrice = params.min_price ? Number.parseFloat(params.min_price) : null;
  const maxPrice = params.max_price ? Number.parseFloat(params.max_price) : null;
  const minLevel = params.min_level ? Number.parseInt(params.min_level, 10) : null;
  const maxLevel = params.max_level ? Number.parseInt(params.max_level, 10) : null;
  const search = params.search?.trim() ?? "";
  const priceTarget = parsePriceFilterTarget(params.price_target);
  const sort =
    params.sort === "name" ||
    params.sort === "price" ||
    params.sort === "quantity" ||
    params.sort === "avgPrice"
    || params.sort === "unidMin"
      ? params.sort
      : null;
  const direction = params.direction === "desc" ? "desc" : params.direction === "asc" ? "asc" : null;

  const { items, total, recentStats } =
    tab === "saved"
      ? { items: [], total: 0, recentStats: {} }
      : await fetchItemsPageServer({
          page: Number.isNaN(page) ? 1 : Math.max(1, page),
          pageSize: Number.isNaN(pageSize) ? 50 : Math.max(1, Math.min(100, pageSize)),
          tab,
          category,
          qualityTier,
          rarity,
          type,
          classFilters,
          minPrice: minPrice && !Number.isNaN(minPrice) ? minPrice : null,
          maxPrice: maxPrice && !Number.isNaN(maxPrice) ? maxPrice : null,
          minLevel: minLevel && !Number.isNaN(minLevel) ? minLevel : null,
          maxLevel: maxLevel && !Number.isNaN(maxLevel) ? maxLevel : null,
          search: search.length > 0 ? search : null,
          sort,
          direction,
          priceTarget,
        });
  return (
    <MarketplaceClient
      initialItems={items}
      initialTotal={total}
      initialPage={Number.isNaN(page) ? 1 : Math.max(1, page)}
      initialPageSize={Number.isNaN(pageSize) ? 50 : Math.max(1, Math.min(100, pageSize))}
      initialSearch={search}
      initialTab={tab}
      initialCategory={category}
      initialQualityTier={qualityTier}
      initialRarity={rarity}
      initialType={type}
      initialClass={classFilters}
      initialMinPrice={minPrice && !Number.isNaN(minPrice) ? minPrice : null}
      initialMaxPrice={maxPrice && !Number.isNaN(maxPrice) ? maxPrice : null}
      initialMinLevel={minLevel && !Number.isNaN(minLevel) ? minLevel : null}
      initialMaxLevel={maxLevel && !Number.isNaN(maxLevel) ? maxLevel : null}
      initialSort={sort}
      initialDirection={direction}
      initialPriceTarget={priceTarget}
      initialRecentStats={recentStats}
    />
  );
}
