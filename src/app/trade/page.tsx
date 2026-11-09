import type { Metadata } from "next";
import { TradeBoardClient, type TradeBoardTab } from "@/components/trade/trade-board-client";
import {
  fetchTradeListingsServer,
  parseTradePageSize,
  parseTradeSide,
  parseTradeSort,
} from "@/lib/trade-board-server";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trade Board — Player Listings",
  description:
    "Browse player-to-player Wynncraft sell offers and buy requests. Verified listers, stat rolls, and direct in-game or Discord contact.",
  openGraph: {
    title: "Trade Board — Player Listings",
    description: "Browse player-to-player Wynncraft sell offers and buy requests.",
    type: "website",
  },
};

interface PageProps {
  searchParams: Promise<{
    tab?: string;
    side?: string;
    search?: string;
    rarity?: string;
    sort?: string;
    min_price?: string;
    max_price?: string;
    page?: string;
    page_size?: string;
    lister?: string;
  }>;
}

function parsePositiveInt(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export default async function TradeBoardPage({ searchParams }: PageProps) {
  const params = await searchParams;

  const side = parseTradeSide(params.side ?? null);
  const tab: TradeBoardTab = params.tab === "mine" ? "mine" : side ?? "all";
  const search = params.search?.trim() ?? "";
  const rarities = params.rarity ? params.rarity.split(",").filter(Boolean).slice(0, 10) : [];
  const sort = parseTradeSort(params.sort ?? null);
  const minPrice = parsePositiveInt(params.min_price);
  const maxPrice = parsePositiveInt(params.max_price);
  const page = Math.max(1, parsePositiveInt(params.page) ?? 1);
  const pageSize = parseTradePageSize(params.page_size ?? null);
  const lister = params.lister?.trim() || null;

  const result =
    tab === "mine"
      ? { listings: [], total: 0, degraded: false }
      : await fetchTradeListingsServer({
          side,
          search,
          rarities,
          sort,
          page,
          pageSize,
          lister,
          minPrice,
          maxPrice,
        });

  return (
    <TradeBoardClient
      initialListings={result.listings}
      initialTotal={result.total}
      initialDegraded={result.degraded}
      initialView={{
        tab,
        search,
        rarities,
        sort,
        minPrice,
        maxPrice,
        page,
        pageSize,
        lister,
      }}
    />
  );
}
