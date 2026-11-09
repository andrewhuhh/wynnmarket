import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { TradeComposer } from "@/components/trade/trade-composer";

export const metadata: Metadata = {
  title: "Post a Listing | Trade Board",
  description: "Post a sell offer or buy request on the wynnventory Trade Board.",
  robots: { index: false, follow: false },
};

export default async function TradeNewPage() {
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
        <h1 className="text-3xl font-bold text-primary sm:text-4xl">Post a listing</h1>
      </header>
      <TradeComposer />
    </div>
  );
}
