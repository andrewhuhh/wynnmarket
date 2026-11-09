import type { Listing } from "@/lib/wynnventory";

export const getListingRollPercent = (listing: Listing): number | null => {
  if (typeof listing.overall_roll === "number" && Number.isFinite(listing.overall_roll)) {
    return listing.overall_roll;
  }
  const rollPercentages = (listing.stat_rolls || [])
    .map((stat) =>
      typeof stat.rollPercentage === "number" && Number.isFinite(stat.rollPercentage)
        ? stat.rollPercentage
        : null
    )
    .filter((value): value is number => value !== null);
  if (rollPercentages.length === 0) return null;
  return rollPercentages.reduce((sum, value) => sum + value, 0) / rollPercentages.length;
};

export interface PriceDataPoint {
  timestamp: string;
  avg_price?: number;
  average_mid_80_percent_price?: number;
  average_p50_ema_price?: number;
  p50_price?: number;
  unidentified_average_mid_80_percent_price?: number;
  unidentified_p50_price?: number;
  unidentified_average_p50_ema_price?: number;
  min_price?: number;
  max_price?: number;
  listing_count: number;
  [key: string]: string | number | undefined;
}

export interface OfficialItemData {
  displayName?: string;
  internalName?: string;
  type?: string;
  subType?: string;
  accessoryType?: string;
  armourType?: string;
  toolType?: string;
  weaponType?: string;
  attackSpeed?: string;
  averageDps?: number;
  averageDPS?: number;
  armourMaterial?: string;
  powderSlots?: number;
  base?: {
    baseDamage?: {
      min?: number;
      max?: number;
      raw?: number;
    };
  };
  identifications?: Record<string, { min?: number; max?: number; raw?: number } | number>;
  gatheringSpeed?: number;
  craftable?: string[];
  allow_craftsman?: boolean;
  consumableOnlyIDs?: {
    duration?: number;
    charges?: number;
  };
  ingredientPositionModifiers?: Record<string, unknown>;
  tier?: string | number;
  rarity?: string;
  lore?: string;
  dropRestriction?: string;
  restriction?: string;
  restrictions?: string;
  raidReward?: boolean;
  majorIds?: Record<string, string>;
  requirements?: {
    level?: number;
    levelRange?: { min?: number; max?: number };
    strength?: number;
    dexterity?: number;
    intelligence?: number;
    defence?: number;
    agility?: number;
    quest?: string;
    classRequirement?: string;
    class_requirement?: string;
    skills?: string[];
  };
  dropMeta?: {
    coordinates?: [number, number, number];
    name?: string;
    type?: string;
  };
  icon?: {
    format?: string;
    value?: {
      name?: string;
      id?: string;
    } | string;
  };
}

export interface WikiItemSummary {
  title: string;
  extract: string | null;
  url: string;
}

export type DetectedItemType =
  | "gear"
  | "crafting-material"
  | "crafting-ingredient"
  | "gathering-tool"
  | "ward"
  | "charm"
  | "mount"
  | "emerald-pouch"
  | "currency"
  | "tome"
  | "enhancer"
  | "key"
  | "other";

export const formatTitleCase = (value: string) =>
  value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (match) => match.toUpperCase());

export const formatIdentificationLabel = (value: string) =>
  formatTitleCase(value.replace(/([a-z])([A-Z])/g, "$1 $2"));

export const detectItemType = (
  officialItem: OfficialItemData | null,
  listing?: { item_type?: string | null; name?: string | null } | null
): DetectedItemType => {
  if (officialItem?.type) {
    const apiType = officialItem.type.toLowerCase();
    if (apiType === "tool" || apiType === "gathering_tool") {
      return "gathering-tool";
    }
    if (apiType === "ward") {
      return "ward";
    }
    if (apiType === "charm") {
      return "charm";
    }
    if (apiType === "tome") {
      return "tome";
    }
    if (apiType === "material") {
      return "crafting-material";
    }
    if (apiType === "ingredient") {
      return "crafting-ingredient";
    }
    if (apiType === "armour" || apiType === "accessory" || apiType === "weapon") {
      return "gear";
    }
  }

  if (listing?.item_type) {
    const itemType = listing.item_type
      .replace(/Item$/, "")
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase();
    if (itemType === "material") {
      return "crafting-material";
    }
    if (itemType === "ingredient") {
      return "crafting-ingredient";
    }
    if (itemType === "ward") {
      return "ward";
    }
    if (itemType === "charm") {
      return "charm";
    }
    if (itemType === "gathering_tool") {
      return "gathering-tool";
    }
    if (itemType === "mount") {
      return "mount";
    }
    if (itemType === "emerald_pouch") {
      return "emerald-pouch";
    }
    if (itemType === "emerald") {
      return "currency";
    }
    if (itemType === "tome") {
      return "tome";
    }
    if (itemType === "gear") {
      if (officialItem?.gatheringSpeed !== undefined || officialItem?.type === "tool") {
        return "gathering-tool";
      }
      return "gear";
    }
  }

  if (officialItem) {
    if (officialItem.gatheringSpeed !== undefined) {
      return "gathering-tool";
    }

    if (officialItem.craftable && Array.isArray(officialItem.craftable)) {
      return "crafting-material";
    }

    if (officialItem.consumableOnlyIDs || officialItem.ingredientPositionModifiers) {
      return "crafting-ingredient";
    }

    if (
      officialItem.identifications ||
      officialItem.base?.baseDamage ||
      officialItem.attackSpeed ||
      officialItem.averageDPS !== undefined
    ) {
      return "gear";
    }
  }

  if (listing?.name) {
    const name = listing.name.toLowerCase();
    if (/key/i.test(name)) {
      return "key";
    }
    if (/rune|powder|corkian/i.test(name)) {
      return "enhancer";
    }
    if (/horse/i.test(name)) {
      return "mount";
    }
  }

  return "other";
};
