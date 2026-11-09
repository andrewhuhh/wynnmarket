import type { Listing } from "./wynnventory";
import type { Item } from "./supabase";

/**
 * Item categories based on pricing characteristics and display needs
 */
export type ItemCategory =
  | "equipment-armor"
  | "equipment-weapon"
  | "equipment-accessory"
  | "crafting-material"
  | "crafting-ingredient"
  | "ward"
  | "charm"
  | "gathering-tool"
  | "mount"
  | "emerald-pouch"
  | "currency"
  | "tome"
  | "enhancer"
  | "key"
  | "other";

export type EquipmentCategory =
  | "equipment-armor"
  | "equipment-weapon"
  | "equipment-accessory";

/**
 * Equipment types that have stat rolls and should emphasize roll percentage
 */
const EQUIPMENT_ARMOR_TYPES = [
  "HELMET",
  "CHESTPLATE",
  "LEGGINGS",
  "BOOTS",
] as const;

const EQUIPMENT_WEAPON_TYPES = [
  "WAND",
  "SPEAR",
  "DAGGER",
  "BOW",
  "RELIK",
] as const;

const EQUIPMENT_ACCESSORY_TYPES = [
  "RING",
  "BRACELET",
  "NECKLACE",
] as const;

const EQUIPMENT_CATEGORY_ORDER: EquipmentCategory[] = [
  "equipment-armor",
  "equipment-weapon",
  "equipment-accessory",
];

const EQUIPMENT_CATEGORY_SET = new Set<ItemCategory>(EQUIPMENT_CATEGORY_ORDER);
const ROLL_BEARING_CATEGORY_SET = new Set<ItemCategory>([
  ...EQUIPMENT_CATEGORY_ORDER,
]);

const COMMODITY_CATEGORY_SET = new Set<ItemCategory>([
  "crafting-material",
  "crafting-ingredient",
  "ward",
  "charm",
  "gathering-tool",
  "mount",
  "emerald-pouch",
  "currency",
  "enhancer",
  "key",
  "other",
]);

const EQUIPMENT_SUBCATEGORIES: Record<
  EquipmentCategory,
  Array<{ value: string; label: string }>
> = {
  "equipment-armor": [
    { value: "HELMET", label: "Helmet" },
    { value: "CHESTPLATE", label: "Chestplate" },
    { value: "LEGGINGS", label: "Leggings" },
    { value: "BOOTS", label: "Boots" },
  ],
  "equipment-weapon": [
    { value: "WAND", label: "Wand" },
    { value: "SPEAR", label: "Spear" },
    { value: "BOW", label: "Bow" },
    { value: "DAGGER", label: "Dagger" },
    { value: "RELIK", label: "Relik" },
  ],
  "equipment-accessory": [
    { value: "RING", label: "Ring" },
    { value: "BRACELET", label: "Bracelet" },
    { value: "NECKLACE", label: "Necklace" },
  ],
};

type EquipmentArmorType = (typeof EQUIPMENT_ARMOR_TYPES)[number];
type EquipmentWeaponType = (typeof EQUIPMENT_WEAPON_TYPES)[number];
type EquipmentAccessoryType = (typeof EQUIPMENT_ACCESSORY_TYPES)[number];

function isEquipmentArmorType(type: string): type is EquipmentArmorType {
  return EQUIPMENT_ARMOR_TYPES.includes(type as EquipmentArmorType);
}

function isEquipmentWeaponType(type: string): type is EquipmentWeaponType {
  return EQUIPMENT_WEAPON_TYPES.includes(type as EquipmentWeaponType);
}

function isEquipmentAccessoryType(type: string): type is EquipmentAccessoryType {
  return EQUIPMENT_ACCESSORY_TYPES.includes(type as EquipmentAccessoryType);
}

/**
 * Determines the category of an item based on its type and item_type
 */
type ItemLike = Pick<Item, "name" | "type"> & { item_type?: string | null };

export function getItemCategory(listing: Listing | ItemLike): ItemCategory {
  const type = listing.type?.toUpperCase();
  const itemType = "item_type" in listing ? listing.item_type : undefined;
  const normalizedItemType = itemType
    ?.replace(/Item$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
  
  // Use item_type field to help categorize
  if (normalizedItemType === "material") {
    return "crafting-material";
  }
  
  if (normalizedItemType === "ingredient") {
    return "crafting-ingredient";
  }

  if (normalizedItemType === "ward") {
    return "ward";
  }

  if (normalizedItemType === "charm") {
    return "charm";
  }

  if (normalizedItemType === "gathering_tool") {
    return "gathering-tool";
  }

  if (normalizedItemType === "mount") {
    return "mount";
  }

  if (normalizedItemType === "emerald_pouch") {
    return "emerald-pouch";
  }

  if (normalizedItemType === "emerald") {
    return "currency";
  }

  if (normalizedItemType === "tome") {
    return "tome";
  }
  
  if (normalizedItemType === "gear") {
    // For gear items, check the type field for specific equipment categories
    if (!type) {
      return "other";
    }
    
    // Remove brackets if present (e.g., "[MINING]" -> "MINING")
    const cleanType = type.replace(/[\[\]]/g, "");
    
    // Equipment - Armor
    if (isEquipmentArmorType(cleanType)) {
      return "equipment-armor";
    }

    // Equipment - Weapons
    if (isEquipmentWeaponType(cleanType)) {
      return "equipment-weapon";
    }

    // Equipment - Accessories
    if (isEquipmentAccessoryType(cleanType)) {
      return "equipment-accessory";
    }
    
    // If it's GearItem but doesn't match equipment types, categorize as other
    return "other";
  }
  
  // Handle bracket notation for materials/ingredients (fallback)
  if (type && type.startsWith("[") && type.endsWith("]")) {
    // Check if it's a profession type (crafting material)
    const professionTypes = ["MINING", "WOODCUTTING", "FARMING", "FISHING"];
    const cleanType = type.replace(/[\[\]]/g, "").split(",")[0].trim();
    if (professionTypes.includes(cleanType)) {
      return "crafting-material";
    }
    // Otherwise might be ingredient
    return "crafting-ingredient";
  }
  
  if (!type) {
    return "other";
  }
  
  // Equipment - Armor (direct match)
  if (isEquipmentArmorType(type)) {
    return "equipment-armor";
  }

  // Equipment - Weapons (direct match)
  if (isEquipmentWeaponType(type)) {
    return "equipment-weapon";
  }

  // Equipment - Accessories (direct match)
  if (isEquipmentAccessoryType(type)) {
    return "equipment-accessory";
  }

  // Name-based filtering for items that get lumped into 'other'
  const itemName = listing.name?.toLowerCase() || "";
  
  // Keys -> key
  if (/key/i.test(itemName)) {
    return "key";
  }
  
  // Runes -> enhancer
  if (/rune/i.test(itemName)) {
    return "enhancer";
  }
  
  // Powders -> enhancer
  if (/powder/i.test(itemName)) {
    return "enhancer";
  }
  
  // Corkian modifiers -> enhancer
  if (/corkian/i.test(itemName)) {
    return "enhancer";
  }
  
  // Horses -> mount
  if (/horse/i.test(itemName)) {
    return "mount";
  }

  return "other";
}

/**
 * Check if an item category emphasizes stat rolls (equipment)
 */
export function isEquipmentCategory(category: ItemCategory): boolean {
  return EQUIPMENT_CATEGORY_SET.has(category);
}

export function isRollBearingCategory(category: ItemCategory): boolean {
  return ROLL_BEARING_CATEGORY_SET.has(category);
}

export function isCommodityCategory(category: ItemCategory): boolean {
  return COMMODITY_CATEGORY_SET.has(category);
}

function isEquipmentCategoryKey(category: string): category is EquipmentCategory {
  return EQUIPMENT_CATEGORY_SET.has(category as ItemCategory);
}

export function getEquipmentSubcategories(category: string) {
  return isEquipmentCategoryKey(category) ? EQUIPMENT_SUBCATEGORIES[category] : [];
}

export function getEquipmentSubcategoryLabel(category: string, value: string): string {
  return getEquipmentSubcategories(category).find((subcategory) => subcategory.value === value)?.label ?? value;
}

/**
 * Get display label for category
 */
export function getCategoryLabel(category: ItemCategory): string {
  const labels: Record<ItemCategory, string> = {
    "equipment-armor": "Armor",
    "equipment-weapon": "Weapon",
    "equipment-accessory": "Accessory",
    "crafting-material": "Crafting Material",
    "crafting-ingredient": "Crafting Ingredient",
    ward: "Wards",
    charm: "Charms",
    "gathering-tool": "Gathering Tools",
    mount: "Mounts",
    "emerald-pouch": "Emerald Pouches",
    currency: "Currency",
    tome: "Tomes",
    enhancer: "Enhancer",
    key: "Key",
    other: "Other",
  };
  return labels[category];
}

/**
 * Get categories available on trade-market surfaces.
 */
export function getTradeMarketCategories(): ItemCategory[] {
  return [
    "equipment-armor",
    "equipment-weapon",
    "equipment-accessory",
    "crafting-material",
    "crafting-ingredient",
    "ward",
    "gathering-tool",
    "mount",
    "enhancer",
    "key",
    "other",
  ];
}
