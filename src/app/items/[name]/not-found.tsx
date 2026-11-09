import type { Metadata } from "next";
import { ItemNotFoundPage } from "@/components/layout/item-not-found-page";

export const metadata: Metadata = {
  title: "Item not in market",
  description:
    "This item is not tracked on Wynncraft Market. Pool mythics and other untradeable items do not have market pages.",
  robots: { index: false, follow: false },
};

export default function ItemNotFound() {
  return <ItemNotFoundPage />;
}
