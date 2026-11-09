"use client";

import { useMemo } from "react";
import { Filters, PlayerCharacterFilter } from "@/components/shared/filters";
import type { MaterialQualityTier } from "@/lib/material-quality";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  getCategoryLabel,
  getEquipmentSubcategories,
  getEquipmentSubcategoryLabel,
  getTradeMarketCategories,
  type ItemCategory,
} from "@/lib/item-categories";
import { ItemIcon } from "@/components/item/item-icon";
import { getItemImageUrl } from "@/lib/utils";
import type { WynncraftCharacterOption } from "@/lib/wynncraft-connection-client";
import type { PriceFilterTarget } from "@/lib/price-filter-targets";

export interface CategoryIconCacheEntry {
  name: string;
  icon: { format: string | null; value: string | null };
}

export type CategoryIconCache = Record<string, CategoryIconCacheEntry>;

function getCategoryIconCacheKey(category: string, subcategory?: string | null) {
  return subcategory ? `${category}:${subcategory}` : category;
}

const CATEGORY_ICONS: CategoryIconCache = {
  "equipment-armor": {
    name: "Armor",
    icon: { format: "png", value: "/category-icons/armor.png" },
  },
  "equipment-armor:HELMET": {
    name: "Helmet",
    icon: { format: "png", value: "/category-icons/armor-subgroups/helmet.png" },
  },
  "equipment-armor:CHESTPLATE": {
    name: "Chestplate",
    icon: { format: "png", value: "/category-icons/armor-subgroups/chestplate.png" },
  },
  "equipment-armor:LEGGINGS": {
    name: "Leggings",
    icon: { format: "png", value: "/category-icons/armor-subgroups/leggings.png" },
  },
  "equipment-armor:BOOTS": {
    name: "Boots",
    icon: { format: "png", value: "/category-icons/armor-subgroups/boots.png" },
  },
  "equipment-weapon": {
    name: "Weapons",
    icon: { format: "png", value: "/category-icons/weapons.png" },
  },
  "equipment-weapon:WAND": {
    name: "Mage",
    icon: { format: "png", value: "/category-icons/classes/mage.png" },
  },
  "equipment-weapon:SPEAR": {
    name: "Warrior",
    icon: { format: "png", value: "/category-icons/classes/warrior.png" },
  },
  "equipment-weapon:BOW": {
    name: "Archer",
    icon: { format: "png", value: "/category-icons/classes/archer.png" },
  },
  "equipment-weapon:DAGGER": {
    name: "Assassin",
    icon: { format: "png", value: "/category-icons/classes/assassin.png" },
  },
  "equipment-weapon:RELIK": {
    name: "Shaman",
    icon: { format: "png", value: "/category-icons/classes/shaman.png" },
  },
  "equipment-accessory": {
    name: "Accessories",
    icon: { format: "png", value: "/category-icons/accessories.png" },
  },
  "equipment-accessory:RING": {
    name: "Ring",
    icon: { format: "png", value: "/category-icons/accessory-subgroups/ring.png" },
  },
  "equipment-accessory:BRACELET": {
    name: "Bracelet",
    icon: { format: "png", value: "/category-icons/accessory-subgroups/bracelet.png" },
  },
  "equipment-accessory:NECKLACE": {
    name: "Necklace",
    icon: { format: "png", value: "/category-icons/accessory-subgroups/necklace.png" },
  },
  "crafting-material": {
    name: "Crafting Material",
    icon: { format: "png", value: "/category-icons/crafting_material.png" },
  },
  "crafting-ingredient": {
    name: "Crafting Ingredient",
    icon: { format: "png", value: "/category-icons/crafting_ingredient.png" },
  },
  ward: {
    name: "Wards",
    icon: { format: "webp", value: "/category-icons/wards.webp" },
  },
  "gathering-tool": {
    name: "Gathering Tools",
    icon: { format: "webp", value: "/category-icons/gathering_tools.webp" },
  },
  mount: {
    name: "Mounts",
    icon: { format: "png", value: "/category-icons/mounts.png" },
  },
  "emerald-pouch": {
    name: "Emerald Pouches",
    icon: { format: "svg", value: "/category-icons/emerald-pouch.svg" },
  },
  currency: {
    name: "Currency",
    icon: { format: "png", value: "/category-icons/currency.png" },
  },
  enhancer: {
    name: "Enhancers",
    icon: { format: "png", value: "/category-icons/enhancers.png" },
  },
  key: {
    name: "Keys",
    icon: { format: "png", value: "/category-icons/keys.png" },
  },
  other: {
    name: "Other",
    icon: { format: "png", value: "/category-icons/other.png" },
  },
};

function CategoryIcon({ entry }: { entry?: CategoryIconCacheEntry | null }) {
  if (!entry?.icon.format || !entry.icon.value) return null;
  const icon = { format: entry.icon.format, value: entry.icon.value };
  const src = icon.value.startsWith("/") ? icon.value : getItemImageUrl(icon, entry.name);

  return (
    <ItemIcon
      src={src}
      alt=""
      size="size-5"
      className="rounded-sm"
    />
  );
}

interface MarketplaceSidebarProps {
  selectedCategory: string;
  onCategoryChange: (value: string) => void;
  qualityTier: MaterialQualityTier | null;
  onQualityTierChange: (value: MaterialQualityTier | null) => void;
  // Filter props
  rarity: string[];
  onRarityChange: (value: string[]) => void;
  type: string[];
  onTypeChange: (value: string[]) => void;
  classFilters: string[];
  onClassChange: (value: string[]) => void;
  minPrice: number | null;
  onMinPriceChange: (value: number | null) => void;
  maxPrice: number | null;
  onMaxPriceChange: (value: number | null) => void;
  minLevel: number | null;
  onMinLevelChange: (value: number | null) => void;
  maxLevel: number | null;
  onMaxLevelChange: (value: number | null) => void;
  priceRange: { min: number; max: number };
  playerCharacters?: WynncraftCharacterOption[];
  selectedPlayerCharacterId?: string;
  onPlayerCharacterSelect?: (characterId: string) => void;
  playerFilterAuthStatus?: "loading" | "signed-in" | "signed-out";
  playerFilterSummary?: string | null;
  onRequestPlayerFilterSignIn?: () => void;
  onClearAll?: () => void;
  priceTarget: PriceFilterTarget;
  onPriceTargetChange: (target: PriceFilterTarget) => void;
}

export function MarketplaceSidebar({
  selectedCategory,
  onCategoryChange,
  qualityTier,
  onQualityTierChange,
  rarity,
  onRarityChange,
  type,
  onTypeChange,
  classFilters,
  onClassChange,
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  minLevel,
  onMinLevelChange,
  maxLevel,
  onMaxLevelChange,
  priceRange,
  playerCharacters,
  selectedPlayerCharacterId,
  onPlayerCharacterSelect,
  playerFilterAuthStatus,
  playerFilterSummary,
  onRequestPlayerFilterSignIn,
  onClearAll,
  priceTarget,
  onPriceTargetChange,
}: MarketplaceSidebarProps) {
  const categories = useMemo(() => getTradeMarketCategories(), []);
  const subcategories = useMemo(
    () => getEquipmentSubcategories(selectedCategory),
    [selectedCategory]
  );
  const selectedSubcategory =
    type.length === 1 && subcategories.some((subcategory) => subcategory.value === type[0])
      ? type[0]
      : "all";
  const selectedCategoryIcon = CATEGORY_ICONS[getCategoryIconCacheKey(selectedCategory)];
  const selectedSubcategoryIcon =
    selectedSubcategory === "all"
      ? null
      : CATEGORY_ICONS[getCategoryIconCacheKey(selectedCategory, selectedSubcategory)];

  const handleCategorySelection = (value: string) => {
    onCategoryChange(value);
    onTypeChange([]);
  };

  const handleSubcategorySelection = (value: string) => {
    onTypeChange(value === "all" ? [] : [value]);
  };

  return (
    <aside className="sticky top-[calc(var(--announcement-height)+1.5rem)] h-fit w-full">
      <div className="hidden xl:block">
        <PlayerCharacterFilter
          className="mb-4"
          playerCharacters={playerCharacters}
          selectedPlayerCharacterId={selectedPlayerCharacterId}
          onPlayerCharacterSelect={onPlayerCharacterSelect}
          playerFilterAuthStatus={playerFilterAuthStatus}
          onRequestPlayerFilterSignIn={onRequestPlayerFilterSignIn}
        />
        <div className="mb-4 space-y-2">
          <Select value={selectedCategory} onValueChange={handleCategorySelection}>
            <SelectTrigger
              aria-label="Category"
              className="h-8 w-full rounded-md px-3 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                {selectedCategory !== "all" ? <CategoryIcon entry={selectedCategoryIcon} /> : null}
                <span className="truncate">
                  {selectedCategory === "all"
                    ? "All Categories"
                    : getCategoryLabel(selectedCategory as ItemCategory)}
                </span>
              </span>
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={6}>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category} value={category}>
                  <span className="flex min-w-0 items-center gap-2">
                    <CategoryIcon entry={CATEGORY_ICONS[getCategoryIconCacheKey(category)]} />
                    <span className="truncate">{getCategoryLabel(category)}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {subcategories.length > 0 ? (
            <Select value={selectedSubcategory} onValueChange={handleSubcategorySelection}>
              <SelectTrigger
                aria-label="Subcategory"
                className="h-8 w-full rounded-md px-3 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                  <CategoryIcon entry={selectedSubcategoryIcon} />
                  <span className="truncate">
                    {selectedSubcategory === "all"
                      ? `All ${getCategoryLabel(selectedCategory as ItemCategory)}`
                      : getEquipmentSubcategoryLabel(selectedCategory, selectedSubcategory)}
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={6}>
                <SelectItem value="all">All {getCategoryLabel(selectedCategory as ItemCategory)}</SelectItem>
                {subcategories.map((subcategory) => (
                  <SelectItem key={subcategory.value} value={subcategory.value}>
                    <span className="flex min-w-0 items-center gap-2">
                      <CategoryIcon entry={CATEGORY_ICONS[getCategoryIconCacheKey(selectedCategory, subcategory.value)]} />
                      <span className="truncate">{subcategory.label}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <Filters
          rarity={rarity}
          onRarityChange={onRarityChange}
          classFilters={classFilters}
          onClassChange={onClassChange}
          category={selectedCategory}
          onCategoryChange={handleCategorySelection}
          qualityTier={qualityTier}
          onQualityTierChange={onQualityTierChange}
          minPrice={minPrice}
          onMinPriceChange={onMinPriceChange}
          maxPrice={maxPrice}
          onMaxPriceChange={onMaxPriceChange}
          minLevel={minLevel}
          onMinLevelChange={onMinLevelChange}
          maxLevel={maxLevel}
          onMaxLevelChange={onMaxLevelChange}
          priceRange={priceRange}
          hideCategory={false}
          hideCategoryControl
          hidePlayerFilter
          playerCharacters={playerCharacters}
          selectedPlayerCharacterId={selectedPlayerCharacterId}
          onPlayerCharacterSelect={onPlayerCharacterSelect}
          playerFilterAuthStatus={playerFilterAuthStatus}
          playerFilterSummary={playerFilterSummary}
          onRequestPlayerFilterSignIn={onRequestPlayerFilterSignIn}
          onClearAll={onClearAll}
          priceTarget={priceTarget}
          onPriceTargetChange={onPriceTargetChange}
        />
      </div>
    </aside>
  );
}
