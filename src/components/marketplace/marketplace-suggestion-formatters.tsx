import { getItemCategory } from "@/lib/item-categories";
import type { Item } from "@/lib/supabase";

export function formatMarketplaceSuggestionType(item: Item): string | null {
  const category = getItemCategory(item);

  if (category === "enhancer") return "Enhancer";
  if (category === "mount") return "Mount";
  if (category === "emerald-pouch") return "Emerald Pouch";
  if (category === "currency") return "Currency";
  if (category === "tome") return "Tome";
  if (category === "key") return "Dungeon Key";
  if (!item.type) return null;

  const cleaned = item.type
    .replace(/[\[\]]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim();

  return cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
    : null;
}

export function formatMarketplaceSuggestionDescription(item: Item): string {
  const rarityLabel =
    item.rarity && item.rarity.toLowerCase() !== "normal" ? item.rarity : null;
  const typeLabel = formatMarketplaceSuggestionType(item);

  return [rarityLabel, typeLabel].filter(Boolean).join(" ");
}
