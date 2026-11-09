import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { TradeListingDetail } from "@/components/trade/trade-listing-detail";
import { fetchTradeListingServer } from "@/lib/trade-board-server";
import { formatPrice, getRarityTextClass } from "@/lib/utils";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const detail = await fetchTradeListingServer(id);

  if (!detail) {
    return {
      title: "Listing not found | Trade Board",
      robots: { index: false, follow: false },
    };
  }

  const { listing } = detail;
  const priceLabel =
    listing.price_mode === "offers" || listing.price === null
      ? "Offers"
      : formatPrice(listing.price);
  const sideLabel = listing.side === "sell" ? "Sell offer" : "Buy request";
  const title = `${listing.display_name} — ${priceLabel} | Trade Board`;
  const description = `${sideLabel} by ${listing.lister_username} for ${listing.display_name}${
    listing.price !== null ? ` at ${priceLabel}` : ""
  } on the wynnventory Trade Board.`;

  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function TradeListingPage({ params }: PageProps) {
  const { id } = await params;
  const detail = await fetchTradeListingServer(id);

  if (!detail) {
    notFound();
  }

  const { listing, officialData } = detail;

  return (
    <div className="mx-auto max-w-5xl py-4 pb-20">
      <header className="pt-6 pb-6">
        <Link
          href="/trade"
          className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Trade Board
        </Link>
        <h1
          className={`text-3xl font-bold sm:text-4xl ${getRarityTextClass(
            listing.rarity,
            "text-primary"
          )}`}
        >
          {listing.display_name}
        </h1>
      </header>
      <TradeListingDetail initialListing={listing} officialData={officialData} />
    </div>
  );
}
