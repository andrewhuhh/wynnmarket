import { unstable_cache } from "next/cache";
import { fetchBatchPriceStats } from "@/lib/batch-price-stats";
import { formatShinyStat as formatShinyStatValue } from "@/lib/shiny-stat";
import {
  fetchLootpoolByWeek,
  fetchLootpoolItems,
  fetchRaidpoolByWeek,
  fetchRaidpoolGambitsCurrent,
  fetchRaidpoolItems,
  type LootpoolItem,
  type LootpoolItemIcon,
  type LootpoolRegion,
  type RaidpoolGambitsResponse,
  type RaidpoolGroup,
  type RaidpoolItem,
  type RaidpoolRegion,
} from "@/lib/wynnventory";

const POOL_CACHE_REVALIDATE_SECONDS = 300;

export interface PoolMythicItem {
  name: string;
  type: string;
  itemType?: string;
  amount?: number;
  shiny: boolean;
  icon: LootpoolItemIcon | null;
  rarity?: string | null;
  shinyStat?: string | null;
  priceKey?: string;
}

export interface RaidpoolItemGroup {
  group: string;
  items: PoolMythicItem[];
}

export interface LootpoolRegionCard {
  region: string;
  week: number;
  year: number;
  groups: RaidpoolItemGroup[];
}

export interface RaidpoolRegionCard {
  region: string;
  week: number;
  year: number;
  groups: RaidpoolItemGroup[];
}

export interface LootpoolPriceEntry {
  avg80: number | null;
  unidMedian: number | null;
  unidAvg: number | null;
  avgPrice: number | null;
  emaPrice: number | null;
}

export interface LootpoolData {
  regions: LootpoolRegionCard[];
  prices: Record<string, LootpoolPriceEntry>;
}

export function isPoolConsumable(item: { itemType?: string }) {
  return ["ward", "warditem", "simulator", "insulator"].includes(
    item.itemType?.trim().toLowerCase() ?? ""
  );
}

export function getLootpoolItemPrice(item: PoolMythicItem, price?: LootpoolPriceEntry) {
  if (!price) return null;
  return isPoolConsumable(item)
    ? price.emaPrice ?? price.avg80 ?? null
    : price.unidMedian ?? price.unidAvg ?? null;
}

export function formatShinyStat(value: unknown): string | null {
  return formatShinyStatValue(value);
}

function normalizePoolMythicItem(value: unknown): PoolMythicItem | null {
  if (!isRecord(value)) return null;
  const name = typeof value.name === "string" ? value.name : null;
  if (!name) return null;

  const shiny = value.shiny === true;
  const shinyStat =
    typeof value.shinyStat === "string"
      ? formatShinyStat(value.shinyStat)
      : shiny
        ? formatShinyStat(value.shinyStat)
        : null;

  return {
    name,
    type: typeof value.type === "string" ? value.type : "",
    itemType: typeof value.itemType === "string" ? value.itemType : "",
    amount: typeof value.amount === "number" && value.amount > 0 ? value.amount : undefined,
    shiny,
    icon: isLootpoolIcon(value.icon) ? value.icon : null,
    rarity: typeof value.rarity === "string" ? value.rarity : null,
    shinyStat,
    priceKey: typeof value.priceKey === "string" ? value.priceKey : undefined,
  };
}

function normalizePoolItemGroup(group: unknown): RaidpoolItemGroup {
  if (!isRecord(group)) {
    return { group: "Items", items: [] };
  }

  const items = Array.isArray(group.items)
    ? group.items
        .map(normalizePoolMythicItem)
        .filter((item): item is PoolMythicItem => item !== null)
    : [];

  return {
    group: typeof group.group === "string" ? group.group : "Items",
    items,
  };
}

function normalizeLootpoolRegionCard(
  region: Partial<LootpoolRegionCard> & { mythics?: PoolMythicItem[] }
): LootpoolRegionCard {
  let groups = region.groups;
  if (!Array.isArray(groups) && Array.isArray(region.mythics)) {
    groups =
      region.mythics.length > 0
        ? [
            {
              group: "Mythic",
              items: region.mythics
                .map(normalizePoolMythicItem)
                .filter((item): item is PoolMythicItem => item !== null),
            },
          ]
        : [];
  }

  return {
    region: region.region ?? "",
    week: region.week ?? 0,
    year: region.year ?? 0,
    groups: (groups ?? []).map(normalizePoolItemGroup),
  };
}

function normalizeRaidpoolRegionCard(
  region: Partial<RaidpoolRegionCard> & { mythics?: PoolMythicItem[] }
): RaidpoolRegionCard {
  let groups = region.groups;
  if (!Array.isArray(groups) && Array.isArray(region.mythics)) {
    groups =
      region.mythics.length > 0
        ? [
            {
              group: "Items",
              items: region.mythics
                .map(normalizePoolMythicItem)
                .filter((item): item is PoolMythicItem => item !== null),
            },
          ]
        : [];
  }

  return {
    region: region.region ?? "",
    week: region.week ?? 0,
    year: region.year ?? 0,
    groups: (groups ?? []).map(normalizePoolItemGroup),
  };
}

export function normalizeLootpoolData(
  data: Partial<LootpoolData> | null | undefined
): LootpoolData | null {
  if (!data || !Array.isArray(data.regions)) {
    return null;
  }

  return {
    regions: data.regions.map((region) => normalizeLootpoolRegionCard(region)),
    prices: data.prices ?? {},
  };
}

export function normalizeRaidpoolData(
  data: Partial<RaidpoolData> | null | undefined
): RaidpoolData | null {
  if (!data || !Array.isArray(data.regions)) {
    return null;
  }

  return {
    regions: data.regions.map((region) => normalizeRaidpoolRegionCard(region)),
    gambits: data.gambits ?? null,
  };
}

export interface RaidpoolData {
  regions: RaidpoolRegionCard[];
  gambits: RaidpoolGambitsResponse | null;
}

export type PoolWeekScope = {
  year: number;
  week: number;
};

const CURRENT_POOL_WEEK_SCOPE: PoolWeekScope = { year: 0, week: 0 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLootpoolRegion(value: unknown): value is LootpoolRegion {
  return (
    isRecord(value) &&
    typeof value.region === "string" &&
    typeof value.week === "number" &&
    typeof value.year === "number" &&
    Array.isArray(value.region_items)
  );
}

function isLootpoolIcon(value: unknown): value is LootpoolItemIcon {
  return (
    isRecord(value) &&
    typeof value.format === "string" &&
    typeof value.value === "string"
  );
}

function normalizePoolRarity(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

function getPoolItemType(raw: Record<string, unknown>) {
  return typeof raw.itemType === "string"
    ? raw.itemType
    : typeof raw.item_type === "string"
      ? raw.item_type
      : "";
}

function getPoolShinyStat(raw: Record<string, unknown>) {
  return raw.shinyStat ?? raw.shiny_stat ?? null;
}

function coerceItem(raw: unknown): LootpoolItem | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name : null;
  if (!name) return null;
  const typeValue =
    typeof raw.type === "string"
      ? raw.type
      : typeof raw.subtype === "string"
        ? raw.subtype
        : "";
  return {
    amount: typeof raw.amount === "number" ? raw.amount : 0,
    icon: isLootpoolIcon(raw.icon) ? raw.icon : null,
    itemType: getPoolItemType(raw),
    name,
    rarity: normalizePoolRarity(raw.rarity),
    shiny: raw.shiny === true,
    shinyStat: getPoolShinyStat(raw),
    type: typeValue,
    tier: typeof raw.tier === "number" ? raw.tier : null,
  };
}

function coerceWeeklyEntry(
  entry: unknown,
  fallbackWeek: number,
  fallbackYear: number
): LootpoolRegion | null {
  if (!isRecord(entry)) return null;
  const region =
    typeof entry.region === "string"
      ? entry.region
      : typeof entry.name === "string"
        ? entry.name
        : null;
  if (!region) return null;

  const week = typeof entry.week === "number" ? entry.week : fallbackWeek;
  const year = typeof entry.year === "number" ? entry.year : fallbackYear;
  const timestamp = typeof entry.timestamp === "string" ? entry.timestamp : "";
  const groupLabel = typeof entry.type === "string" ? entry.type : "all";

  if (Array.isArray(entry.region_items)) {
    return {
      region,
      week,
      year,
      timestamp,
      region_items: entry.region_items as LootpoolRegion["region_items"],
    };
  }

  if (Array.isArray(entry.groups)) {
    const groups = entry.groups.flatMap((group) => {
      if (!isRecord(group) || !Array.isArray(group.items)) return [];
      const lootItems = group.items
        .map(coerceItem)
        .filter((item): item is LootpoolItem => item !== null);
      return [{
        group: typeof group.name === "string" ? group.name : "Items",
        loot_items: lootItems,
      }];
    });

    return {
      region,
      week,
      year,
      timestamp,
      region_items: groups,
    };
  }

  if (Array.isArray(entry.items)) {
    const lootItems = entry.items
      .map(coerceItem)
      .filter((item): item is LootpoolItem => item !== null);

    return {
      region,
      week,
      year,
      timestamp,
      region_items: [{ group: groupLabel, loot_items: lootItems }],
    };
  }

  return null;
}

export function normalizeLootpoolResponse(data: unknown): LootpoolRegion[] {
  if (Array.isArray(data)) {
    return data
      .map((entry) => coerceWeeklyEntry(entry, 0, 0))
      .filter((entry): entry is LootpoolRegion => entry !== null);
  }

  if (!isRecord(data)) {
    return [];
  }

  if (isLootpoolRegion(data)) {
    return [data];
  }

  const fallbackWeek = typeof data.week === "number" ? data.week : 0;
  const fallbackYear = typeof data.year === "number" ? data.year : 0;

  const candidateKeys = ["regions", "groups", "items", "data", "lootpool"];
  for (const key of candidateKeys) {
    const value = data[key];
    if (Array.isArray(value)) {
      const normalized = value
        .map((entry) => coerceWeeklyEntry(entry, fallbackWeek, fallbackYear))
        .filter((entry): entry is LootpoolRegion => entry !== null);
      if (normalized.length > 0) {
        return normalized;
      }
    }
  }

  return [];
}

function isRaidpoolRegion(value: unknown): value is RaidpoolRegion {
  return (
    isRecord(value) &&
    typeof value.region === "string" &&
    typeof value.week === "number" &&
    typeof value.year === "number" &&
    (Array.isArray(value.region_items) || Array.isArray(value.group_items))
  );
}

function coerceRaidpoolItem(raw: unknown): RaidpoolItem | null {
  if (!isRecord(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name : null;
  if (!name) return null;
  const typeValue =
    typeof raw.type === "string"
      ? raw.type
      : typeof raw.subtype === "string"
        ? raw.subtype
        : "";

  return {
    amount: typeof raw.amount === "number" ? raw.amount : 0,
    icon: isLootpoolIcon(raw.icon) ? raw.icon : null,
    itemType: getPoolItemType(raw),
    name,
    rarity: normalizePoolRarity(raw.rarity),
    shiny: raw.shiny === true,
    shinyStat: getPoolShinyStat(raw),
    type: typeValue,
    tier: typeof raw.tier === "number" ? raw.tier : null,
  };
}

function coerceRaidpoolEntry(
  entry: unknown,
  fallbackWeek: number,
  fallbackYear: number
): RaidpoolRegion | null {
  if (!isRecord(entry)) return null;
  const region =
    typeof entry.region === "string"
      ? entry.region
      : typeof entry.name === "string"
        ? entry.name
        : null;
  if (!region) return null;

  const week = typeof entry.week === "number" ? entry.week : fallbackWeek;
  const year = typeof entry.year === "number" ? entry.year : fallbackYear;
  const timestamp = typeof entry.timestamp === "string" ? entry.timestamp : "";

  if (Array.isArray(entry.group_items) || Array.isArray(entry.region_items)) {
    const groups = (entry.group_items ?? entry.region_items) as RaidpoolGroup[];
    return {
      region,
      week,
      year,
      timestamp,
      group_items: groups,
      region_items: Array.isArray(entry.region_items) ? entry.region_items : undefined,
    };
  }

  if (Array.isArray(entry.groups)) {
    const groups = entry.groups.flatMap((group) => {
      if (!isRecord(group) || !Array.isArray(group.items)) return [];
      const lootItems = group.items
        .map(coerceRaidpoolItem)
        .filter((item): item is RaidpoolItem => item !== null);
      return [{
        group: typeof group.name === "string" ? group.name : "Items",
        loot_items: lootItems,
      }];
    });

    return {
      region,
      week,
      year,
      timestamp,
      group_items: groups,
    };
  }

  if (Array.isArray(entry.items)) {
    const lootItems = entry.items
      .map(coerceRaidpoolItem)
      .filter((item): item is RaidpoolItem => item !== null);

    return {
      region,
      week,
      year,
      timestamp,
      group_items: [{
        group: typeof entry.type === "string" ? entry.type : "Items",
        loot_items: lootItems,
      }],
    };
  }

  return null;
}

export function normalizeRaidpoolResponse(data: unknown): RaidpoolRegion[] {
  if (Array.isArray(data)) {
    return data
      .map((entry) => coerceRaidpoolEntry(entry, 0, 0))
      .filter((entry): entry is RaidpoolRegion => entry !== null);
  }

  if (!isRecord(data)) {
    return [];
  }

  if (isRaidpoolRegion(data)) {
    const normalized = coerceRaidpoolEntry(data, 0, 0);
    return normalized ? [normalized] : [];
  }

  const fallbackWeek = typeof data.week === "number" ? data.week : 0;
  const fallbackYear = typeof data.year === "number" ? data.year : 0;

  const candidateKeys = ["regions", "groups", "items", "data", "raidpool"];
  for (const key of candidateKeys) {
    const value = data[key];
    if (Array.isArray(value)) {
      const normalized = value
        .map((entry) => coerceRaidpoolEntry(entry, fallbackWeek, fallbackYear))
        .filter((entry): entry is RaidpoolRegion => entry !== null);
      if (normalized.length > 0) {
        return normalized;
      }
    }
  }

  return [];
}

const LOOTPOOL_SECTION_ORDER = ["Shiny", "Mythic", "Wards", "Fabled", "Legendary", "Rare", "Unique"];

function lootpoolPriceKey(name: string, shiny: boolean) {
  return shiny ? `${name}::shiny` : name;
}

function toPoolMythicItem(
  item: LootpoolItem | RaidpoolItem,
  overrides?: Partial<PoolMythicItem>
): PoolMythicItem {
  const shiny = overrides?.shiny ?? item.shiny === true;
  const shinyStat =
    overrides?.shinyStat !== undefined
      ? formatShinyStat(overrides.shinyStat)
      : shiny
        ? formatShinyStat(item.shinyStat)
        : null;

  return {
    name: item.name,
    type: item.type,
    itemType: item.itemType,
    amount: item.amount > 0 ? item.amount : undefined,
    shiny,
    icon: item.icon,
    rarity: item.rarity,
    shinyStat,
    priceKey: overrides?.priceKey ?? lootpoolPriceKey(item.name, shiny),
  };
}

function extractLootpoolGroups(region: LootpoolRegion): RaidpoolItemGroup[] {
  const sections = new Map<string, PoolMythicItem[]>();
  const sectionSeen = new Map<string, Map<string, PoolMythicItem>>();

  const pushItem = (section: string, item: PoolMythicItem) => {
    if (!sections.has(section)) {
      sections.set(section, []);
      sectionSeen.set(section, new Map());
    }

    const seen = sectionSeen.get(section)!;
    const key = `${item.name}:${item.shiny}:${item.priceKey ?? item.name}`;
    const existing = seen.get(key);
    if (existing) {
      if (isPoolConsumable(item)) {
        existing.amount = (existing.amount ?? 1) + (item.amount ?? 1);
      }
      return;
    }
    seen.set(key, item);
    sections.get(section)!.push(item);
  };

  for (const group of region.region_items) {
    for (const item of group.loot_items) {
      if (["ward", "warditem"].includes(item.itemType.trim().toLowerCase())) {
        pushItem("Wards", toPoolMythicItem(item));
        continue;
      }

      const rarity = item.rarity ?? "Unknown";

      if (rarity === "Mythic") {
        pushItem("Mythic", toPoolMythicItem(item, { shiny: false, shinyStat: null }));
        if (item.shiny) {
          pushItem("Shiny", toPoolMythicItem(item, { shiny: true }));
        }
        continue;
      }

      pushItem(rarity, toPoolMythicItem(item));
    }
  }

  const orderedLootpoolSections = new Set(LOOTPOOL_SECTION_ORDER);
  const orderedSections = [
    ...LOOTPOOL_SECTION_ORDER.filter((name) => sections.has(name)),
    ...Array.from(sections.keys()).filter((name) => !orderedLootpoolSections.has(name)),
  ];

  return orderedSections.flatMap((name) => {
    const items = sections.get(name) ?? [];
    return items.length > 0 ? [{ group: name, items }] : [];
  });
}

function getRaidpoolGroups(region: RaidpoolRegion) {
  return region.region_items ?? region.group_items ?? [];
}

function extractRaidpoolGroups(region: RaidpoolRegion): RaidpoolItemGroup[] {
  return getRaidpoolGroups(region).flatMap((group) => {
    const seen = new Set<string>();
    const items: PoolMythicItem[] = [];

    for (const item of group.loot_items) {
      const key = `${item.name}:${item.shiny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(toPoolMythicItem(item));
    }

    return items.length > 0 ? [{ group: group.group, items }] : [];
  });
}

export function buildLootpoolRegionCards(regions: LootpoolRegion[]): LootpoolRegionCard[] {
  return regions.map((region) => ({
    region: region.region,
    week: region.week,
    year: region.year,
    groups: extractLootpoolGroups(region),
  }));
}

function buildRaidpoolRegionCards(regions: RaidpoolRegion[]): RaidpoolRegionCard[] {
  return regions.map((region) => ({
    region: region.region,
    week: region.week,
    year: region.year,
    groups: extractRaidpoolGroups(region),
  }));
}

function isCurrentWeekScope(scope: PoolWeekScope) {
  return scope.year === 0 && scope.week === 0;
}

function scopeCacheKey(scope: PoolWeekScope) {
  return isCurrentWeekScope(scope) ? "current" : `${scope.year}:${scope.week}`;
}

async function fetchLootpoolRegionsRaw(scope: PoolWeekScope): Promise<LootpoolRegion[]> {
  if (isCurrentWeekScope(scope)) {
    return normalizeLootpoolResponse(await fetchLootpoolItems());
  }
  return normalizeLootpoolResponse(await fetchLootpoolByWeek(scope.year, scope.week));
}

function collectLootpoolPriceEntries(
  cards: LootpoolRegionCard[]
): Array<{ name: string; tier: number | null; displayName: string; shiny?: boolean }> {
  const entries = new Map<
    string,
    { name: string; tier: number | null; displayName: string; shiny?: boolean }
  >();

  for (const region of cards) {
    for (const group of region.groups ?? []) {
      for (const item of group.items) {
        const displayName = item.priceKey ?? item.name;
        entries.set(displayName, {
          name: item.name,
          tier: null,
          displayName,
          shiny: item.shiny,
        });
      }
    }
  }

  return Array.from(entries.values());
}

async function fetchLootpoolPricesForCards(
  cards: LootpoolRegionCard[]
): Promise<Record<string, LootpoolPriceEntry>> {
  const priceEntries = collectLootpoolPriceEntries(cards);
  if (priceEntries.length === 0) {
    return {};
  }

  const batchStats = await fetchBatchPriceStats(priceEntries);

  const priceMap: Record<string, LootpoolPriceEntry> = {};
  for (const entry of priceEntries) {
    const stats = batchStats[entry.displayName];
    priceMap[entry.displayName] = {
      avg80: stats?.avg80 ?? null,
      unidMedian: stats?.unidMedian ?? null,
      unidAvg: stats?.unidAvg ?? null,
      avgPrice: null,
      emaPrice: stats?.emaPrice ?? null,
    };
  }

  return priceMap;
}

async function fetchLootpoolDataUncached(scope: PoolWeekScope): Promise<LootpoolData> {
  const regions = buildLootpoolRegionCards(await fetchLootpoolRegionsRaw(scope));
  const prices = await fetchLootpoolPricesForCards(regions);
  return { regions, prices };
}

async function fetchLootpoolPricesUncached(
  scope: PoolWeekScope
): Promise<Record<string, LootpoolPriceEntry>> {
  const regions = buildLootpoolRegionCards(await fetchLootpoolRegionsRaw(scope));
  return fetchLootpoolPricesForCards(regions);
}

async function fetchRaidpoolDataUncached(scope: PoolWeekScope): Promise<RaidpoolData> {
  if (isCurrentWeekScope(scope)) {
    const [regionsRaw, gambitsResult] = await Promise.all([
      fetchRaidpoolItems(),
      fetchRaidpoolGambitsCurrent().catch(() => null),
    ]);

    return {
      regions: buildRaidpoolRegionCards(normalizeRaidpoolResponse(regionsRaw)),
      gambits: gambitsResult,
    };
  }

  const regions = buildRaidpoolRegionCards(
    normalizeRaidpoolResponse(await fetchRaidpoolByWeek(scope.year, scope.week))
  );
  return { regions, gambits: null };
}

const fetchLootpoolPricesCached = unstable_cache(
  async (scopeKey: string) => {
    const scope = scopeKey === "current" ? CURRENT_POOL_WEEK_SCOPE : parseScopeKey(scopeKey);
    return fetchLootpoolPricesUncached(scope);
  },
  ["lootpool-prices"],
  { revalidate: POOL_CACHE_REVALIDATE_SECONDS, tags: ["lootpool-prices"] }
);

const fetchLootpoolDataCached = unstable_cache(
  async (scopeKey: string) => {
    const scope = scopeKey === "current" ? CURRENT_POOL_WEEK_SCOPE : parseScopeKey(scopeKey);
    return fetchLootpoolDataUncached(scope);
  },
  ["lootpool-data"],
  { revalidate: POOL_CACHE_REVALIDATE_SECONDS, tags: ["lootpool"] }
);

const fetchRaidpoolDataCached = unstable_cache(
  async (scopeKey: string) => {
    const scope = scopeKey === "current" ? CURRENT_POOL_WEEK_SCOPE : parseScopeKey(scopeKey);
    return fetchRaidpoolDataUncached(scope);
  },
  ["raidpool-data"],
  { revalidate: POOL_CACHE_REVALIDATE_SECONDS, tags: ["raidpool"] }
);

function parseScopeKey(scopeKey: string): PoolWeekScope {
  const [year, week] = scopeKey.split(":").map(Number);
  return { year, week };
}

export function scopeFromQuery(year: number | null, week: number | null): PoolWeekScope {
  const hasSpecificWeek =
    year !== null &&
    week !== null &&
    Number.isInteger(year) &&
    Number.isInteger(week) &&
    year > 0 &&
    week > 0;

  return hasSpecificWeek ? { year, week } : CURRENT_POOL_WEEK_SCOPE;
}

export async function fetchLootpoolPrices(
  options?: { year?: number; week?: number }
): Promise<Record<string, LootpoolPriceEntry>> {
  const scope = scopeFromQuery(options?.year ?? null, options?.week ?? null);
  return fetchLootpoolPricesCached(scopeCacheKey(scope));
}

export async function fetchLootpoolData(
  options?: { year?: number; week?: number }
): Promise<LootpoolData> {
  const scope = scopeFromQuery(options?.year ?? null, options?.week ?? null);
  return fetchLootpoolDataCached(scopeCacheKey(scope));
}

export async function fetchRaidpoolData(
  options?: { year?: number; week?: number }
): Promise<RaidpoolData> {
  const scope = scopeFromQuery(options?.year ?? null, options?.week ?? null);
  return fetchRaidpoolDataCached(scopeCacheKey(scope));
}
