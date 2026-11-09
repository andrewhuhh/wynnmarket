import { renderTradeListingImage } from "@/components/trade/trade-listing-og";

export const runtime = "nodejs";
// Listings change on edit/bump — refresh unfurls hourly.
export const revalidate = 3600;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";
export const alt = "wynnventory Trade Board Listing";

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return renderTradeListingImage(id, size);
}
