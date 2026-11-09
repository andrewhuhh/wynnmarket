import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isNewItem(firstSeen: string | null | undefined): boolean {
  if (!firstSeen) return false;
  const sixtyDaysAgo = Date.now() - 60 * 24 * 60 * 60 * 1000;
  return new Date(firstSeen).getTime() > sixtyDaysAgo;
}

const ROMAN_NUMERALS = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const ROMAN_TO_TIER: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
};

export function formatTierLabel(tier: number | null | undefined): string | null {
  if (!tier || tier <= 0) return null;
  if (tier < ROMAN_NUMERALS.length) return ROMAN_NUMERALS[tier];
  return String(tier);
}

export function formatItemDisplayName(name: string, tier: number | null | undefined): string {
  const tierLabel = formatTierLabel(tier);
  return tierLabel ? `${name} ${tierLabel}` : name;
}

export function normalizeItemNameInput(value: string): string {
  return value.replace(/\u0131/g, "i").replace(/\u0130/g, "I");
}

export function filterShadowTierZeroItems<T extends { name: string; tier?: number | null }>(
  items: T[]
): T[] {
  const namesWithPositiveTiers = new Set(
    items.flatMap((item) =>
      typeof item.tier === "number" && item.tier > 0
        ? [item.name.trim().toLowerCase()]
        : []
    )
  );

  return items.filter((item) => {
    if ((item.tier ?? null) === 0 && namesWithPositiveTiers.has(item.name.trim().toLowerCase())) {
      return false;
    }

    return true;
  });
}

export function parseItemDisplayName(rawName: string): { name: string; tier: number | null } {
  const normalizedName = normalizeItemNameInput(rawName);
  const match = normalizedName.match(/^(.*)\s+(I|II|III|IV|V|VI|VII|VIII|IX|X)$/);
  if (!match) {
    return { name: normalizedName, tier: null };
  }
  const [, name, romanTier] = match;
  return {
    name,
    tier: ROMAN_TO_TIER[romanTier] ?? null,
  };
}

/**
 * Format emerald prices with appropriate units
 * Conversion rates: STK=64LE, LE=64EB, EB=64E
 * @deprecated Use formatPriceWithCurrency from @/lib/currency instead
 */
export function formatPrice(price: number | null | undefined): string {
  if (price === null || price === undefined) return "-";
  // STK = 262,144 E, LE = 4,096 E, EB = 64 E
  if (price >= 262_144) return (price / 262_144).toFixed(2) + " stx";
  if (price >= 4_096) return (price / 4_096).toFixed(2) + " le";
  if (price >= 64) return (price / 64).toFixed(1) + " eb";
  return Math.round(price) + " e";
}

/**
 * Format timestamp in minutes under 1 hour, hours under 48 hours, then days.
 */
export function timeAgo(timestamp: string): string {
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now.getTime() - then.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return diffMins + "m ago";
  if (diffHours < 48) return diffHours + "h ago";
  return diffDays + "d ago";
}

/**
 * Get CSS class for roll percentage quality
 */
export function getRollClass(roll: number): string {
  if (roll >= 80) return "text-[var(--roll-high)]";
  if (roll >= 50) return "text-[var(--roll-medium)]";
  return "text-[var(--roll-low)]";
}

/**
 * Get powder image path based on item name
 * Maps powder names to the correct image file in /powder directory
 */
function getPowderImagePath(itemName: string): string | null {
  const nameLower = itemName.toLowerCase();
  
  // Check if it's a powder
  if (!nameLower.includes("powder")) return null;
  
  // Check if it's a large powder
  const isLarge = nameLower.includes("large");
  
  // Extract powder type
  let powderType: string | null = null;
  if (nameLower.includes("air")) powderType = "Air";
  else if (nameLower.includes("earth")) powderType = "Earth";
  else if (nameLower.includes("fire")) powderType = "Fire";
  else if (nameLower.includes("thunder")) powderType = "Thunder";
  else if (nameLower.includes("water")) powderType = "Water";
  
  if (!powderType) return null;
  
  const prefix = isLarge ? "Large" : "";
  const filename = `120px-${prefix}${powderType}Powder.png`;
  return `/powder/${filename}`;
}

/**
 * Get rune image path based on item name
 * Maps rune names to the correct image file in /rune directory
 */
function getRuneImagePath(itemName: string): string | null {
  const nameLower = itemName.toLowerCase();
  
  // Check if it's a rune
  if (!nameLower.includes("rune")) return null;
  
  // Extract rune type
  let runeType: string | null = null;
  if (nameLower.includes("az")) runeType = "az";
  else if (nameLower.includes("ek")) runeType = "ek";
  else if (nameLower.includes("nii")) runeType = "nii";
  else if (nameLower.includes("tol")) runeType = "tol";
  else if (nameLower.includes("uth")) runeType = "uth";
  
  if (!runeType) return null;
  
  return `/rune/${runeType}.png`;
}

/**
 * Get Corkian item image path based on item name
 * Maps Corkian item names to the correct image file in /corkian directory
 */
function getCorkianImagePath(itemName: string): string | null {
  const nameLower = itemName.toLowerCase();
  
  // Check if it's a Corkian item
  if (!nameLower.includes("corkian")) return null;
  
  // Extract Corkian item type
  let corkianType: string | null = null;
  if (nameLower.includes("amplifier")) corkianType = "Amplifier";
  else if (nameLower.includes("insulator")) corkianType = "Insulator";
  else if (nameLower.includes("simulator")) corkianType = "Simulator";
  
  if (!corkianType) return null;
  
  return `/corkian/Corkian${corkianType}.webp`;
}

/**
 * Get dungeon key image path based on item name
 * Maps any dungeon key to the key.png image
 */
function getKeyImagePath(itemName: string): string | null {
  const nameLower = itemName.toLowerCase();
  
  // Check if it's a key
  if (!nameLower.includes("key")) return null;
  
  return "/key.png";
}

/**
 * Get item image URL from Wynnventory CDN or special item fallbacks
 * Pattern: https://wynnventory.com/cdn/icons/{value}.webp
 * Returns null if no icon data, which will trigger fallback in ItemIcon component
 */
export function getItemImageUrl(
  icon: { format: string; value: string } | null,
  itemName?: string,
  itemType?: string | null
): string | null {
  if (itemType === "MountItem" || itemType === "mount") return null;

  if (icon?.value) {
    const rawValue = icon.value.trim();
    if (/^https?:\/\//i.test(rawValue)) return rawValue;
    if (rawValue.startsWith("/")) return rawValue;

    const cdnBase = "https://wynnventory.com/cdn/icons/";
    const normalizedFormat = icon.format?.replace(/^\./, "").toLowerCase() || "";
    const allowedExts = new Set(["webp", "png", "jpg", "jpeg", "gif"]);
    const extensionMatch = rawValue.match(/\.([a-z0-9]+)$/i);
    const rawExtension = extensionMatch ? extensionMatch[1].toLowerCase() : null;
    if (rawExtension && allowedExts.has(rawExtension)) return `${cdnBase}${rawValue}`;
    const ext = allowedExts.has(normalizedFormat) ? normalizedFormat : "webp";
    return `${cdnBase}${rawValue}.${ext}`;
  }

  if (itemName && !["MountItem", "EmeraldPouchItem", "EmeraldItem", "TomeItem", "mount", "emerald_pouch", "emerald", "tome"].includes(itemType ?? "")) {
    const powderPath = getPowderImagePath(itemName);
    if (powderPath) return powderPath;
    
    const runePath = getRuneImagePath(itemName);
    if (runePath) return runePath;
    
    const corkianPath = getCorkianImagePath(itemName);
    if (corkianPath) return corkianPath;
    
    const keyPath = getKeyImagePath(itemName);
    if (keyPath) return keyPath;

  }
  
  return null;
}

/**
 * Rarity color mapping for badges
 */
export const rarityColors: Record<string, string> = {
  Common: "bg-[var(--rarity-common)] text-[var(--rarity-common-foreground)]",
  Unique: "bg-[var(--rarity-unique)] text-[var(--rarity-unique-foreground)]",
  Rare: "bg-[var(--rarity-rare)] text-[var(--rarity-rare-foreground)]",
  Legendary: "bg-[var(--rarity-legendary)] text-[var(--rarity-legendary-foreground)]",
  Fabled: "bg-[var(--rarity-fabled)] text-[var(--rarity-fabled-foreground)]",
  Mythic: "bg-[var(--rarity-mythic)] text-[var(--rarity-mythic-foreground)]",
  Set: "bg-[var(--rarity-set)] text-[var(--rarity-set-foreground)]",
};

/**
 * Rarity text color mapping (text-only, no background)
 */
export const rarityTextColors: Record<string, string> = {
  Common: "text-[var(--rarity-common)]",
  Unique: "text-[var(--rarity-unique)]",
  Rare: "text-[var(--rarity-rare)]",
  Legendary: "text-[var(--rarity-legendary)]",
  Fabled: "text-[var(--rarity-fabled)]",
  Mythic: "text-[var(--rarity-mythic)]",
  Set: "text-[var(--rarity-set)]",
};

/**
 * Rarity border color mapping
 */
export const rarityBorderColors: Record<string, string> = {
  Common: "border-[var(--rarity-common)]",
  Unique: "border-[var(--rarity-unique)]",
  Rare: "border-[var(--rarity-rare)]",
  Legendary: "border-[var(--rarity-legendary)]",
  Fabled: "border-[var(--rarity-fabled)]",
  Mythic: "border-[var(--rarity-mythic)]",
  Set: "border-[var(--rarity-set)]",
};

export function normalizeRarityClassKey(rarity: string | null | undefined): string | null {
  if (!rarity) return null;

  const normalized = rarity.trim();
  if (!normalized) return null;

  if (normalized.toLowerCase() === "normal") return "Common";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1).toLowerCase();
}

export function getRarityTextClass(
  rarity: string | null | undefined,
  fallback = "text-foreground"
): string {
  const key = normalizeRarityClassKey(rarity);
  return key ? rarityTextColors[key] ?? fallback : fallback;
}

export function getRarityBorderClass(
  rarity: string | null | undefined,
  fallback = "border-border/60"
): string {
  const key = normalizeRarityClassKey(rarity);
  return key ? rarityBorderColors[key] ?? fallback : fallback;
}

export function getRarityBadgeClass(
  rarity: string | null | undefined,
  fallback = "bg-primary text-primary-foreground"
): string {
  const key = normalizeRarityClassKey(rarity);
  return key ? rarityColors[key] ?? fallback : fallback;
}
