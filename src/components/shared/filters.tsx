"use client";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { getCategoryLabel, getTradeMarketCategories } from "@/lib/item-categories";
import { type EmeraldUnit } from "@/components/layout/wynn-icon";
import { CurrencyToggleIcon } from "@/components/layout/currency-toggle";
import { useCurrency } from "@/lib/currency";
import { emeraldsToUSDWithRate } from "@/lib/currency-utils";
import { useEffect, useMemo, useState, useRef } from "react";
import { signInEnabled } from "@/lib/auth-dialog-events";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { cn, getRarityBadgeClass, getRarityTextClass, rarityColors } from "@/lib/utils";
import { Play, User } from "lucide-react";
import type { WynncraftCharacterOption } from "@/lib/wynncraft-connection-client";
import { ItemIcon } from "@/components/item/item-icon";
import { getWynncraftClassIconPath } from "@/lib/wynn-icons";
import {
  PRICE_FILTER_TARGETS,
  type PriceFilterTarget,
} from "@/lib/price-filter-targets";
import { UnidIcon } from "@/components/shared/unid-icon";
import { parseMaterialQualityTier, type MaterialQualityTier } from "@/lib/material-quality";

const RARITIES = [
  "Common",
  "Unique",
  "Rare",
  "Legendary",
  "Fabled",
  "Mythic",
  "Set",
] as const;

const CHARACTER_SELECT_NONE = "__character_select_none__";

function CharacterClassIcon({ classType }: { classType: string }) {
  const src = getWynncraftClassIconPath(classType);

  if (!src) return null;

  return <ItemIcon src={src} alt="" size="size-5" className="rounded-sm" />;
}

export type SortOption = "price-low" | "price-high" | "roll-high" | "roll-low" | "newest";

const LEVEL_MIN = 0;
const LEVEL_MAX = 106;

interface FiltersProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  rarity: string[];
  onRarityChange: (value: string[]) => void;
  classFilters?: string[];
  onClassChange?: (value: string[]) => void;
  category?: string;
  onCategoryChange?: (value: string) => void;
  qualityTier?: MaterialQualityTier | null;
  onQualityTierChange?: (value: MaterialQualityTier | null) => void;
  minPrice: number | null;
  onMinPriceChange: (value: number | null) => void;
  maxPrice: number | null;
  onMaxPriceChange: (value: number | null) => void;
  minLevel: number | null;
  onMinLevelChange: (value: number | null) => void;
  maxLevel: number | null;
  onMaxLevelChange: (value: number | null) => void;
  priceRange: { min: number; max: number };
  hideCategory?: boolean;
  hideCategoryControl?: boolean;
  hidePlayerFilter?: boolean;
  playerCharacters?: WynncraftCharacterOption[];
  selectedPlayerCharacterId?: string;
  onPlayerCharacterSelect?: (characterId: string) => void;
  playerFilterAuthStatus?: "loading" | "signed-in" | "signed-out";
  playerFilterSummary?: string | null;
  onRequestPlayerFilterSignIn?: () => void;
  onClearAll?: () => void;
  priceTarget?: PriceFilterTarget;
  onPriceTargetChange?: (target: PriceFilterTarget) => void;
}

interface PlayerCharacterFilterProps {
  playerCharacters?: WynncraftCharacterOption[];
  selectedPlayerCharacterId?: string;
  onPlayerCharacterSelect?: (characterId: string) => void;
  playerFilterAuthStatus?: "loading" | "signed-in" | "signed-out";
  onRequestPlayerFilterSignIn?: () => void;
  className?: string;
}

export function PlayerCharacterFilter({
  playerCharacters,
  selectedPlayerCharacterId,
  onPlayerCharacterSelect,
  playerFilterAuthStatus,
  onRequestPlayerFilterSignIn,
  className,
}: PlayerCharacterFilterProps) {
  const selectedPlayerCharacter = useMemo(
    () =>
      playerCharacters?.find((character) => character.id === selectedPlayerCharacterId) ??
      null,
    [playerCharacters, selectedPlayerCharacterId]
  );

  if (!playerFilterAuthStatus || (!signInEnabled && playerFilterAuthStatus !== "signed-in")) {
    return null;
  }

  return (
    <div className={cn("space-y-2", className)}>
      {playerFilterAuthStatus !== "signed-out" ? (
        <div>
          <Label className="text-balance">Character</Label>
        </div>
      ) : null}
      {playerFilterAuthStatus === "loading" ? (
        <div className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
          Loading characters...
        </div>
      ) : playerFilterAuthStatus === "signed-out" ? (
        <button
          type="button"
          disabled={!onRequestPlayerFilterSignIn}
          onClick={onRequestPlayerFilterSignIn}
          className="flex w-full items-center gap-3 rounded-md border border-border bg-muted/30 p-3 text-left transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-muted/30 disabled:hover:text-foreground"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-muted-foreground">
            <User className="size-4" aria-hidden="true" />
          </span>
          <span className="text-pretty text-sm text-muted-foreground">
            Sign in to filter by your Wynncraft characters.
          </span>
        </button>
      ) : playerCharacters && playerCharacters.length > 0 && onPlayerCharacterSelect ? (
        <div className="space-y-2">
          <Select
            value={selectedPlayerCharacter ? selectedPlayerCharacter.id : CHARACTER_SELECT_NONE}
            onValueChange={(value) => {
              onPlayerCharacterSelect(value === CHARACTER_SELECT_NONE ? "" : value);
            }}
          >
            <SelectTrigger aria-label="Character" className="h-9 w-full">
              {selectedPlayerCharacter ? (
                <span className="flex min-w-0 items-center gap-2">
                  <CharacterClassIcon classType={selectedPlayerCharacter.classType} />
                  <span className="truncate">
                    {selectedPlayerCharacter.label} Lvl. {selectedPlayerCharacter.level}
                  </span>
                </span>
              ) : (
                <SelectValue placeholder="Select character" />
              )}
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={6}>
              <SelectItem value={CHARACTER_SELECT_NONE}>
                <span className="flex min-w-0 items-center">
                  <span className="truncate">Select</span>
                </span>
              </SelectItem>
              {playerCharacters.map((character) => (
                <SelectItem key={character.id} value={character.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <CharacterClassIcon classType={character.classType} />
                    <span className="truncate">
                      {character.label} Lvl. {character.level}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <div className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
          {platformSignInEnabled
            ? "Refresh your profile to load your Wynncraft characters."
            : "Link a Wynncraft account from your profile to use character filters."}
        </div>
      )}
    </div>
  );
}

/**
 * Convert a price from the selected currency unit back to base emeralds
 */
function convertToEmeralds(
  price: number,
  currency: "usd" | "emeralds",
  emeraldUnit: EmeraldUnit,
  usdPerEmerald: number,
  emeraldsPerSilverbullShare: number
): number {
  if (currency === "usd") {
    return price / usdPerEmerald;
  }
  
  switch (emeraldUnit) {
    case "STK":
      return price * 262_144;
    case "LE":
      return price * 4_096;
    case "SBS":
      return price * emeraldsPerSilverbullShare;
    case "EB":
      return price * 64;
    case "E":
    default:
      return price;
  }
}

/**
 * Convert base emeralds to the selected currency unit
 */
function convertFromEmeralds(
  emeralds: number,
  currency: "usd" | "emeralds",
  emeraldUnit: EmeraldUnit,
  usdPerEmerald: number,
  emeraldsPerSilverbullShare: number
): number {
  if (currency === "usd") {
    return emeraldsToUSDWithRate(emeralds, usdPerEmerald);
  }
  
  switch (emeraldUnit) {
    case "STK":
      return emeralds / 262_144;
    case "LE":
      return emeralds / 4_096;
    case "SBS":
      return emeralds / emeraldsPerSilverbullShare;
    case "EB":
      return emeralds / 64;
    case "E":
    default:
      return emeralds;
  }
}

export function Filters({
  search,
  onSearchChange,
  rarity,
  onRarityChange,
  category,
  onCategoryChange,
  qualityTier,
  onQualityTierChange,
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  minLevel,
  onMinLevelChange,
  maxLevel,
  onMaxLevelChange,
  hideCategory = false,
  hideCategoryControl = false,
  hidePlayerFilter = false,
  playerCharacters,
  selectedPlayerCharacterId,
  onPlayerCharacterSelect,
  playerFilterAuthStatus,
  onRequestPlayerFilterSignIn,
  priceTarget,
  onPriceTargetChange,
}: FiltersProps) {
  const { currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare } = useCurrency();

  // Convert price range to current currency for display
  const displayMinPrice = useMemo(() => {
    if (minPrice === null) return null;
    const value = convertFromEmeralds(minPrice, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare);
    return Math.round(value * 100) / 100; // Round to 2 decimal places
  }, [minPrice, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare]);

  const displayMaxPrice = useMemo(() => {
    if (maxPrice === null) return null;
    const value = convertFromEmeralds(maxPrice, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare);
    return Math.round(value * 100) / 100; // Round to 2 decimal places
  }, [maxPrice, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare]);

  // Initialize input state from props, but allow local editing
  const [priceMinInput, setPriceMinInput] = useState(() => 
    displayMinPrice !== null ? displayMinPrice.toString() : ""
  );
  const [priceMaxInput, setPriceMaxInput] = useState(() => 
    displayMaxPrice !== null ? displayMaxPrice.toString() : ""
  );
  // Track previous prop values to detect external changes
  const prevDisplayMinPriceRef = useRef(displayMinPrice);
  const prevDisplayMaxPriceRef = useRef(displayMaxPrice);

  // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- Draft inputs preserve in-progress edits while reflecting external filter resets.
  useEffect(() => {
    if (displayMinPrice !== prevDisplayMinPriceRef.current) {
      const prevMin = prevDisplayMinPriceRef.current;
      const expectedValue = displayMinPrice !== null ? displayMinPrice.toString() : "";
      // react-doctor-disable-next-line react-doctor/no-derived-state -- Price text is an editable draft that only mirrors external reset values when unchanged locally.
      setPriceMinInput((current) =>
        current === "" || current === prevMin?.toString() ? expectedValue : current
      );
      prevDisplayMinPriceRef.current = displayMinPrice;
    }
  }, [displayMinPrice]);

  // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- Draft inputs preserve in-progress edits while reflecting external filter resets.
  useEffect(() => {
    if (displayMaxPrice !== prevDisplayMaxPriceRef.current) {
      const prevMax = prevDisplayMaxPriceRef.current;
      const expectedValue = displayMaxPrice !== null ? displayMaxPrice.toString() : "";
      // react-doctor-disable-next-line react-doctor/no-derived-state -- Price text is an editable draft that only mirrors external reset values when unchanged locally.
      setPriceMaxInput((current) =>
        current === "" || current === prevMax?.toString() ? expectedValue : current
      );
      prevDisplayMaxPriceRef.current = displayMaxPrice;
    }
  }, [displayMaxPrice]);

  const categories = useMemo(() => getTradeMarketCategories(), []);

  const levelRangeValue = useMemo<[number, number]>(() => {
    const min = minLevel ?? LEVEL_MIN;
    const max = maxLevel ?? LEVEL_MAX;
    return [
      Math.max(LEVEL_MIN, Math.min(min, LEVEL_MAX)),
      Math.max(LEVEL_MIN, Math.min(max, LEVEL_MAX)),
    ];
  }, [minLevel, maxLevel]);
  const [levelRangeDraft, setLevelRangeDraft] = useState<[number, number]>(levelRangeValue);
  const prevLevelRangeValueRef = useRef(levelRangeValue);

  // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- Slider draft mirrors external level filters after parent resets.
  useEffect(() => {
    if (
      levelRangeValue[0] !== prevLevelRangeValueRef.current[0] ||
      levelRangeValue[1] !== prevLevelRangeValueRef.current[1]
    ) {
      prevLevelRangeValueRef.current = levelRangeValue;
      // react-doctor-disable-next-line react-doctor/no-derived-state -- Slider draft preserves dragging state while reflecting external level filter resets.
      setLevelRangeDraft(levelRangeValue); // eslint-disable-line react-hooks/set-state-in-effect -- Reset local slider draft when parent level filters change externally.
    }
  }, [levelRangeValue]);

  const categoryLabel = useMemo(() => {
    if (!category || category === "all") {
      return "All Categories";
    }

    if (categories.includes(category as (typeof categories)[number])) {
      return getCategoryLabel(category as (typeof categories)[number]);
    }

    return "All Categories";
  }, [category, categories]);

  const resolvePriceInput = (value: string): number | null | undefined => {
    if (value.trim() === "") {
      return null;
    }
    const numValue = parseFloat(value);
    if (Number.isNaN(numValue)) {
      return undefined;
    }
    const roundedValue = Math.round(numValue * 100) / 100; // Round to 2 decimal places
    return convertToEmeralds(roundedValue, currency, emeraldUnit, usdPerEmerald, emeraldsPerSilverbullShare);
  };

  const handleApplyPriceRange = () => {
    const nextMin = resolvePriceInput(priceMinInput);
    const nextMax = resolvePriceInput(priceMaxInput);
    if (nextMin !== undefined) {
      onMinPriceChange(nextMin);
    }
    if (nextMax !== undefined) {
      onMaxPriceChange(nextMax);
    }
  };

  const handleLevelRangeChange = (value: number[]) => {
    const [nextMin = LEVEL_MIN, nextMax = LEVEL_MAX] = value;
    setLevelRangeDraft([nextMin, nextMax]);
  };

  const handleLevelRangeCommit = (value: number[]) => {
    const [nextMin = LEVEL_MIN, nextMax = LEVEL_MAX] = value;
    onMinLevelChange(nextMin <= LEVEL_MIN ? null : nextMin);
    onMaxLevelChange(nextMax >= LEVEL_MAX ? null : nextMax);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Search */}
      {search !== undefined && onSearchChange && (
        <div className="order-10 space-y-2">
          <div>
            <Label htmlFor="search">Search</Label>
          </div>
          <Input
            id="search"
            type="text"
            placeholder="Search by item name..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      )}

      <PriceRangeFilter
        priceMinInput={priceMinInput}
        priceMaxInput={priceMaxInput}
        onPriceMinInputChange={setPriceMinInput}
        onPriceMaxInputChange={setPriceMaxInput}
        onApplyPriceRange={handleApplyPriceRange}
        priceTarget={priceTarget}
        onPriceTargetChange={onPriceTargetChange}
      />

      <LevelRangeFilter
        levelRangeDraft={levelRangeDraft}
        onLevelRangeChange={handleLevelRangeChange}
        onLevelRangeCommit={handleLevelRangeCommit}
      />

      {/* Character Filter */}
      {!hidePlayerFilter && playerFilterAuthStatus && (
        <PlayerCharacterFilter
          className="order-50"
          playerCharacters={playerCharacters}
          selectedPlayerCharacterId={selectedPlayerCharacterId}
          onPlayerCharacterSelect={onPlayerCharacterSelect}
          playerFilterAuthStatus={playerFilterAuthStatus}
          onRequestPlayerFilterSignIn={onRequestPlayerFilterSignIn}
        />
      )}

      {!hideCategory && !hideCategoryControl && category !== undefined && onCategoryChange && (
        <CategoryFilter
          category={category}
          categoryLabel={categoryLabel}
          categories={categories}
          onCategoryChange={onCategoryChange}
        />
      )}

      {category === "crafting-material" && onQualityTierChange && (
        <div className="order-20 space-y-2">
          <Label>Material Quality</Label>
          <Select
            value={qualityTier === null || qualityTier === undefined ? "all" : String(qualityTier)}
            onValueChange={(value) => onQualityTierChange(parseMaterialQualityTier(value))}
          >
            <SelectTrigger aria-label="Material quality" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" sideOffset={6}>
              <SelectItem value="all">All qualities</SelectItem>
              <SelectItem value="1">Tier 1</SelectItem>
              <SelectItem value="2">Tier 2</SelectItem>
              <SelectItem value="3">Tier 3</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <RarityFilter rarity={rarity} onRarityChange={onRarityChange} />

    </div>
  );
}

function PriceRangeFilter({
  priceMinInput,
  priceMaxInput,
  onPriceMinInputChange,
  onPriceMaxInputChange,
  onApplyPriceRange,
  priceTarget,
  onPriceTargetChange,
}: {
  priceMinInput: string;
  priceMaxInput: string;
  onPriceMinInputChange: (value: string) => void;
  onPriceMaxInputChange: (value: string) => void;
  onApplyPriceRange: () => void;
  priceTarget?: PriceFilterTarget;
  onPriceTargetChange?: (target: PriceFilterTarget) => void;
}) {
  return (
    <div className="order-30 space-y-2">
      <div>
        <Label>Price Range</Label>
      </div>
      <div className="space-y-2">
        {priceTarget !== undefined && onPriceTargetChange !== undefined ? (
          <Select
            value={priceTarget}
            onValueChange={(value) => onPriceTargetChange(value as PriceFilterTarget)}
          >
            <SelectTrigger className="w-full" aria-label="Price filter target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(PRICE_FILTER_TARGETS).map(([value, target]) => (
                <SelectItem key={value} value={value}>
                  <span className="inline-flex items-center gap-1">
                    {value === "unid_min" ? <UnidIcon /> : null}
                    {target.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <div className="flex items-end gap-2">
          <div className="flex-1 space-y-1">
            <Input
              id="min-price"
              type="number"
              placeholder="Min"
              value={priceMinInput}
              onChange={(event) => onPriceMinInputChange(event.target.value)}
              step="1"
            />
          </div>
          <div className="flex-1 space-y-1">
            <Input
              id="max-price"
              type="number"
              placeholder="Max"
              value={priceMaxInput}
              onChange={(event) => onPriceMaxInputChange(event.target.value)}
              step="1"
            />
          </div>
          <div className="flex flex-col justify-end">
            <CurrencyToggleIcon />
          </div>
          <div className="flex flex-col justify-end">
            <Button
              type="button"
              size="icon"
              aria-label="Apply price range"
              onClick={onApplyPriceRange}
            >
              <Play className="size-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LevelRangeFilter({
  levelRangeDraft,
  onLevelRangeChange,
  onLevelRangeCommit,
}: {
  levelRangeDraft: [number, number];
  onLevelRangeChange: (value: number[]) => void;
  onLevelRangeCommit: (value: number[]) => void;
}) {
  return (
    <div className="order-40 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-balance">Level Range</Label>
        <span className="text-xs text-muted-foreground tabular-nums">
          {levelRangeDraft[0]}-{levelRangeDraft[1]}
        </span>
      </div>
      <div className="space-y-3 pt-1">
        <Slider
          min={LEVEL_MIN}
          max={LEVEL_MAX}
          step={1}
          minStepsBetweenThumbs={1}
          value={levelRangeDraft}
          onValueChange={onLevelRangeChange}
          onValueCommit={onLevelRangeCommit}
          aria-label="Level range"
        />
        <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
          <span>{LEVEL_MIN}</span>
          <span>{LEVEL_MAX}</span>
        </div>
      </div>
    </div>
  );
}

function CategoryFilter({
  category,
  categoryLabel,
  categories,
  onCategoryChange,
}: {
  category: string;
  categoryLabel: string;
  categories: ReturnType<typeof getTradeMarketCategories>;
  onCategoryChange: (value: string) => void;
}) {
  return (
    <div className="order-20 space-y-2">
      <div>
        <Label htmlFor="category-select">Category</Label>
      </div>
      <div className="lg:hidden">
        <Drawer>
          <DrawerTrigger asChild>
            <Button variant="outline" className="w-full justify-between" aria-label="Select category">
              <span className="truncate">{categoryLabel}</span>
              <span className="text-xs text-muted-foreground">Select</span>
            </Button>
          </DrawerTrigger>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle className="text-balance">Category</DrawerTitle>
            </DrawerHeader>
            <div className="space-y-2 p-4 pt-0">
              <DrawerClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className={cn(
                    "w-full justify-start",
                    category === "all" && "bg-accent text-accent-foreground"
                  )}
                  onClick={() => onCategoryChange("all")}
                >
                  All Categories
                </Button>
              </DrawerClose>
              {categories.map((cat) => (
                <DrawerClose key={cat} asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    className={cn(
                      "w-full justify-start",
                      category === cat && "bg-accent text-accent-foreground"
                    )}
                    onClick={() => onCategoryChange(cat)}
                  >
                    {getCategoryLabel(cat)}
                  </Button>
                </DrawerClose>
              ))}
            </div>
          </DrawerContent>
        </Drawer>
      </div>
      <div className="hidden lg:block">
        <Select value={category} onValueChange={onCategoryChange}>
          <SelectTrigger id="category-select" className="w-full">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {getCategoryLabel(cat)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

function RarityFilter({
  rarity,
  onRarityChange,
}: {
  rarity: string[];
  onRarityChange: (value: string[]) => void;
}) {
  return (
    <div className="order-60 space-y-2">
      <div>
        <Label className="text-balance">Rarity</Label>
      </div>
      <div className="flex flex-wrap gap-2">
        {RARITIES.map((r) => {
          const isChecked = rarity.includes(r);
          return (
            <button
              type="button"
              key={r}
              className={cn(
                "inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm transition-colors",
                isChecked
                  ? getRarityBadgeClass(r)
                  : "border-border bg-background hover:bg-accent hover:text-accent-foreground",
                !isChecked && getRarityTextClass(r)
              )}
              onClick={() => {
                if (isChecked) {
                  onRarityChange(rarity.filter((rar) => rar !== r));
                } else {
                  onRarityChange([...rarity, r]);
                }
              }}
            >
              <span className={cn(isChecked && rarityColors[r] && "font-medium")}>{r}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
