import type { Metadata } from "next";
import { SavedItemsClient } from "./saved-items-client";

export const metadata: Metadata = {
  title: "Saved Items - Wynncraft Market",
  description: "Track locally saved Wynncraft Market items on this device.",
  robots: { index: false, follow: false },
};

export default function SavedItemsPage() {
  return <SavedItemsClient />;
}
