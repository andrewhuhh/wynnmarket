import { unstable_cache } from "next/cache";
export type { FetchItemsPageParams, ItemPageEntry, ListingSummary, RecentStats } from "@/lib/items-page-data";
export { buildListingSummaries, getListingKey } from "@/lib/items-page-data";
import { fetchItemsPageData } from "@/lib/items-page-data";

export const fetchItemsPageServer = unstable_cache(
  fetchItemsPageData,
  ["items-page"],
  { revalidate: 300 }
);
