import type { Metadata } from "next";
import { WynnbuilderBuildsClient } from "./wynnbuilder-builds-client";

export const metadata: Metadata = {
  title: "My Builds - WynnMarket",
  description: "View locally saved Wynnbuilder builds and refresh their market prices.",
};

export default function WynnbuilderBuildsPage() {
  return <WynnbuilderBuildsClient />;
}
