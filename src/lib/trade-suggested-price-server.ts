import { supabase } from "@/lib/supabase";
import type { PriceModel } from "@/lib/price-prediction";
import type { TradeListing } from "@/lib/trade-board";
import { getTradeSuggestedPrice } from "@/lib/trade-suggested-price";

function getModelKey(name: string, tier: number | null): string {
  return `${name}\u0000${tier ?? -1}`;
}

export async function attachTradeSuggestedPrices(listings: TradeListing[]): Promise<TradeListing[]> {
  if (listings.length === 0) return listings;

  const names = Array.from(new Set(listings.map((listing) => listing.item_name).filter(Boolean)));
  if (names.length === 0) {
    return listings.map((listing) => {
      const suggestion = getTradeSuggestedPrice(listing);
      return {
        ...listing,
        suggested_price: suggestion?.price ?? null,
        suggested_price_source: suggestion?.source ?? null,
      };
    });
  }

  const { data, error } = await supabase.from("item_price_models").select("*").in("name", names);
  if (error) {
    console.error("Failed to load trade suggested price models:", error);
  }

  const models = new Map<string, PriceModel>();
  for (const model of (data ?? []) as PriceModel[]) {
    models.set(getModelKey(model.name, model.tier_key === -1 ? null : model.tier_key), model);
  }

  return listings.map((listing) => {
    const model = models.get(getModelKey(listing.item_name, listing.item_tier));
    const suggestion = getTradeSuggestedPrice(listing, model);
    return {
      ...listing,
      suggested_price: suggestion?.price ?? null,
      suggested_price_source: suggestion?.source ?? null,
    };
  });
}
