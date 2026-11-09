import type { OfficialItemData } from "@/app/items/[name]/types";
import { parseDisplayedStatValue } from "@/app/items/[name]/components/stat-input-utils";
import { supabase } from "@/lib/supabase";
import { formatItemDisplayName, getItemImageUrl, parseItemDisplayName } from "@/lib/utils";

export const TRADE_MAX_ACTIVE_LISTINGS = 10;
export const TRADE_LISTING_EXPIRY_DAYS = 14;
export const TRADE_NOTE_MAX = 300;
export const TRADE_BUMP_COOLDOWN_HOURS = 24;
export const TRADE_PAGE_SIZE_DEFAULT = 25;
export const TRADE_PAGE_SIZES = [25, 50] as const;
export const TRADE_MAX_AMOUNT = 100_000;
/** 100 stx (1 stx = 262,144 emeralds / 4). Price cap: 100 stx = 26,214,400 emeralds. */
export const TRADE_MAX_PRICE = 26_214_400;
export const TRADE_DISCORD_HANDLE_MAX = 64;
export const TRADE_SHINY_STAT_MAX = 64;
export const TRADE_MAX_STAT_ROLLS = 24;

export type TradeCreateAccessState =
  | "loading"
  | "signed_out"
  | "connection_required"
  | "ready";

export function getTradeCreateAccessState(
  authStatus: "loading" | "signed-in" | "signed-out",
  hasConnection: boolean
): TradeCreateAccessState {
  if (authStatus === "loading") return "loading";
  if (authStatus === "signed-out") return "signed_out";
  return hasConnection ? "ready" : "connection_required";
}

export const TRADE_SIDES = ["sell", "buy"] as const;
export type TradeSide = (typeof TRADE_SIDES)[number];

export const TRADE_PRICE_MODES = ["fixed", "negotiable", "offers"] as const;
export type TradePriceMode = (typeof TRADE_PRICE_MODES)[number];

export const TRADE_LISTING_STATUSES = ["active", "sold", "cancelled", "expired"] as const;
export type TradeListingStatus = (typeof TRADE_LISTING_STATUSES)[number];

export const TRADE_SORTS = ["newest", "price_asc", "price_desc", "roll_desc", "expiring"] as const;
export type TradeSort = (typeof TRADE_SORTS)[number];

const GEAR_TYPES = new Set(["weapon", "armour", "accessory"]);

export type TradeStatRoll = {
  apiName: string;
  displayName: string;
  value: number;
  rollPercent: number | null;
  unit: string;
};

export type TradeListing = {
  id: string;
  user_id: string;
  side: TradeSide;
  item_id: number | null;
  item_name: string;
  item_tier: number | null;
  amount: number;
  unidentified: boolean;
  shiny_stat: string | null;
  reroll_count: number | null;
  stat_rolls: TradeStatRoll[] | null;
  overall_roll: number | null;
  price: number | null;
  price_mode: TradePriceMode;
  contact_ingame: boolean;
  contact_discord: string | null;
  note: string | null;
  status: TradeListingStatus;
  lister_uuid: string;
  lister_username: string;
  lister_rank: string | null;
  created_at: string;
  updated_at: string;
  bumped_at: string | null;
  expires_at: string;
  display_name: string;
  rarity: string | null;
  type: string | null;
  icon_url: string | null;
  avg_30d: number | null;
  suggested_price: number | null;
  suggested_price_source: "calculator" | "market" | null;
};

export type TradeListingInput = {
  side: TradeSide;
  /** Display name, may include a Roman tier suffix (e.g. "Corkian Insulator II"). */
  itemName: string;
  amount: number;
  unidentified: boolean;
  shinyStat: string | null;
  rerollCount: number | null;
  /** Displayed values keyed by identification apiName (e.g. { spellDamage: "18%" }). */
  statValues: Record<string, string>;
  price: number | null;
  priceMode: TradePriceMode;
  contactIngame: boolean;
  contactDiscord: string | null;
  note: string | null;
};

export type TradeItemRow = {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  icon_format: string | null;
  icon_value: string | null;
  avg_30d: number | null;
  official_data: OfficialItemData | null;
  official_data_updated_at?: string | null;
};

export type ResolvedTradeItem = {
  row: TradeItemRow;
  displayName: string;
  iconUrl: string | null;
};

const TRADE_ITEM_COLUMNS =
  "id,name,tier,rarity,type,icon_format,icon_value,avg_30d,official_data,official_data_updated_at";
const ITEM_SEARCH_LIMIT = 5;

export function getTradeItemIconUrl(
  row: Pick<TradeItemRow, "icon_format" | "icon_value">,
  displayName: string
): string | null {
  const icon =
    row.icon_format && row.icon_value ? { format: row.icon_format, value: row.icon_value } : null;
  return getItemImageUrl(icon, displayName);
}

function toResolvedTradeItem(row: TradeItemRow): ResolvedTradeItem {
  const displayName = formatItemDisplayName(row.name, row.tier ?? null);
  return {
    row,
    displayName,
    iconUrl: getTradeItemIconUrl(row, displayName),
  };
}

export async function resolveTradeItem(
  itemInput: string
): Promise<{ item: ResolvedTradeItem | null; suggestions: string[] }> {
  const parsed = parseItemDisplayName(itemInput.trim());
  const normalizedName = parsed.name.trim();
  if (!normalizedName) {
    return { item: null, suggestions: [] };
  }

  let exactQuery = supabase
    .from("items")
    .select(TRADE_ITEM_COLUMNS)
    .ilike("name", normalizedName);
  exactQuery =
    parsed.tier === null ? exactQuery.is("tier", null) : exactQuery.eq("tier", parsed.tier);

  const { data: exactRows, error: exactError } = await exactQuery.limit(2);
  if (exactError) {
    throw exactError;
  }

  if (exactRows?.length === 1) {
    return { item: toResolvedTradeItem(exactRows[0] as TradeItemRow), suggestions: [] };
  }

  const sanitized = normalizedName.replace(/[%_]/g, "\\$&");
  const { data: suggestionRows, error: suggestionError } = await supabase
    .from("items")
    .select(TRADE_ITEM_COLUMNS)
    .ilike("name", `%${sanitized}%`)
    .order("name")
    .limit(ITEM_SEARCH_LIMIT);

  if (suggestionError) {
    throw suggestionError;
  }

  const resolvedSuggestions = ((suggestionRows ?? []) as TradeItemRow[]).map(toResolvedTradeItem);
  return {
    item: resolvedSuggestions.length === 1 ? resolvedSuggestions[0] : null,
    suggestions: resolvedSuggestions.map((suggestion) => suggestion.displayName),
  };
}

export function isGearTypeString(type: string | null | undefined): boolean {
  return GEAR_TYPES.has((type ?? "").toLowerCase());
}

export function isTradeGearItem(item: Pick<TradeItemRow, "type" | "official_data">): boolean {
  return isGearTypeString(item.official_data?.type ?? item.type ?? null);
}

/** Spell costs and similar stats where a more negative value is beneficial. */
export function isInvertedStat(apiName: string): boolean {
  return /cost/i.test(apiName);
}

export function inferTradeStatUnit(apiName: string): string {
  if (apiName === "rawAttackSpeed") return "TIER";
  if (/^raw[A-Z0-9]/.test(apiName) || apiName.endsWith("Raw")) return "RAW";
  return "PERCENT";
}

export function formatTradeStatDisplayName(apiName: string): string {
  return apiName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

type RollableIdentification = { min: number; max: number };
type OfficialIdentificationValue = NonNullable<
  OfficialItemData["identifications"]
>[string];

function getRollableIdentification(
  value: OfficialIdentificationValue | undefined
): RollableIdentification | null {
  if (value === null || typeof value !== "object") return null;
  const { min, max } = value;
  if (typeof min !== "number" || typeof max !== "number") return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return null;
  return { min, max };
}

export function getRollableIdentificationKeys(officialData: OfficialItemData | null): string[] {
  return Object.entries(officialData?.identifications ?? {}).flatMap(([apiName, value]) =>
    getRollableIdentification(value) ? [apiName] : []
  );
}

/** Canonical roll-percent formula shared by validation and live previews. */
export function computeStatRollPercent(value: number, rollMin: number, rollMax: number): number {
  return Math.min(100, Math.max(0, ((value - rollMin) / (rollMax - rollMin)) * 100));
}

export type StatRollsResult =
  | { ok: true; rolls: TradeStatRoll[]; overallRoll: number | null }
  | { ok: false; error: string; validKeys?: string[] };

export function validateAndBuildStatRolls(
  officialData: OfficialItemData | null,
  statValues: Record<string, string>,
  unidentified: boolean
): StatRollsResult {
  const providedEntries = Object.entries(statValues).flatMap(([apiName, rawValue]) => {
    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
    return trimmed ? [[apiName, trimmed] as const] : [];
  });

  if (unidentified || providedEntries.length === 0) {
    return { ok: true, rolls: [], overallRoll: null };
  }

  if (providedEntries.length > TRADE_MAX_STAT_ROLLS) {
    return { ok: false, error: `Provide at most ${TRADE_MAX_STAT_ROLLS} stat values.` };
  }

  const identifications = officialData?.identifications ?? {};
  const validKeys = getRollableIdentificationKeys(officialData);

  const rolls: TradeStatRoll[] = [];
  for (const [apiName, rawValue] of providedEntries) {
    const identification = identifications[apiName];
    if (identification === undefined) {
      return {
        ok: false,
        error: `Unknown identification \`${apiName}\`. Valid keys: ${validKeys.join(", ") || "none"}.`,
        validKeys,
      };
    }

    const range = getRollableIdentification(identification);
    if (!range) {
      return {
        ok: false,
        error: `Identification \`${apiName}\` has a fixed value and cannot be rolled. Valid keys: ${validKeys.join(", ") || "none"}.`,
        validKeys,
      };
    }

    const unit = inferTradeStatUnit(apiName);
    const value = parseDisplayedStatValue(rawValue, { apiName, unit });
    if (value === null) {
      return {
        ok: false,
        error: `Could not parse value \`${rawValue}\` for \`${apiName}\`.`,
        validKeys,
      };
    }

    const low = Math.min(range.min, range.max);
    const high = Math.max(range.min, range.max);
    if (value < low || value > high) {
      return {
        ok: false,
        error: `Value for \`${apiName}\` must be between ${low} and ${high}.`,
        validKeys,
      };
    }

    const rollPercent = computeStatRollPercent(value, range.min, range.max);

    rolls.push({
      apiName,
      displayName: formatTradeStatDisplayName(apiName),
      value,
      rollPercent,
      unit,
    });
  }

  const rollPercents = rolls.flatMap((roll) => (roll.rollPercent !== null ? [roll.rollPercent] : []));
  const overallRoll =
    rollPercents.length > 0 && rolls.length === validKeys.length
      ? rollPercents.reduce((sum, roll) => sum + roll, 0) / rollPercents.length
      : null;

  return { ok: true, rolls, overallRoll };
}

/**
 * Validates a Discord handle. Returns the normalized (lowercased) handle,
 * or null when invalid.
 */
export function validateDiscordHandle(value: string): string | null {
  const normalized = value.trim().toLowerCase().replace(/^@/, "");
  if (normalized.length < 2 || normalized.length > 37) return null;
  if (!/^[a-z0-9._]+$/.test(normalized)) return null;
  return normalized;
}

export function sanitizeNote(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TRADE_NOTE_MAX);
}

export type TradeListingItemJoin = {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  icon_format: string | null;
  icon_value: string | null;
  avg_30d: number | null;
  official_data: OfficialItemData | null;
  official_data_updated_at: string | null;
} | null;

export type TradeListingRow = Omit<
  TradeListing,
  "display_name" | "rarity" | "type" | "icon_url" | "avg_30d" | "stat_rolls"
> & {
  stat_rolls: TradeStatRoll[] | null;
  item: TradeListingItemJoin;
};

export const TRADE_LISTING_ITEM_JOIN =
  "item:items(id,name,tier,rarity,type,icon_format,icon_value,avg_30d,official_data,official_data_updated_at)";
export const TRADE_LISTING_SELECT = `*, ${TRADE_LISTING_ITEM_JOIN}`;

export function recalculateTradeListingRolls(
  statRolls: TradeStatRoll[] | null,
  officialData: OfficialItemData | null
): { statRolls: TradeStatRoll[] | null; overallRoll: number | null } | null {
  if (!statRolls?.length || !officialData) return null;

  const result = validateAndBuildStatRolls(
    officialData,
    Object.fromEntries(statRolls.map((roll) => [roll.apiName, String(roll.value)])),
    false
  );
  if (!result.ok || result.rolls.length !== statRolls.length) return null;

  return {
    statRolls: result.rolls,
    overallRoll: result.overallRoll,
  };
}

export function mapTradeListingRow(row: TradeListingRow): TradeListing {
  const { item, ...listing } = row;
  const displayName = item
    ? formatItemDisplayName(item.name, item.tier ?? null)
    : formatItemDisplayName(listing.item_name, listing.item_tier ?? null);
  const iconUrl = item ? getTradeItemIconUrl(item, displayName) : null;
  const recalculated = recalculateTradeListingRolls(
    listing.stat_rolls,
    item?.official_data ?? null
  );

  return {
    ...listing,
    stat_rolls: recalculated ? recalculated.statRolls : listing.stat_rolls,
    overall_roll: recalculated ? recalculated.overallRoll : listing.overall_roll,
    display_name: displayName,
    rarity: item?.rarity ?? null,
    type: item?.type ?? null,
    icon_url: iconUrl,
    avg_30d: item?.avg_30d ?? null,
    suggested_price: null,
    suggested_price_source: null,
  };
}
