import type { OfficialItemData } from "@/app/items/[name]/types";
import { formatTitleCase } from "@/app/items/[name]/types";
import { formatShinyStat } from "@/lib/shiny-stat";
import {
  formatTradeStatDisplayName,
  inferTradeStatUnit,
  isInvertedStat,
  type TradeStatRoll,
} from "@/lib/trade-board";
import { normalizeRarityClassKey } from "@/lib/utils";
import { getWynncraftClassWeaponType } from "@/lib/wynn-icons";

export const MC_COLORS = {
  green: "#55FF55",
  red: "#FF5555",
  yellow: "#FFFF55",
  aqua: "#55FFFF",
  gold: "#FFAA00",
  gray: "#AAAAAA",
  darkGray: "#555555",
  white: "#FFFFFF",
  darkGreen: "#00AA00",
} as const;

export type WynnTooltipLine =
  | { kind: "name"; text: string; color: string; shiny: boolean }
  | { kind: "shiny"; text: string }
  | { kind: "unidentified" }
  | { kind: "attack-speed"; text: string }
  | {
      kind: "damage";
      glyph: string | null;
      color: string;
      label: string;
      value: string;
      muted: boolean;
    }
  | { kind: "defense"; glyph: string; color: string; label: string; value: string }
  | { kind: "requirement"; text: string }
  | { kind: "spacer" }
  | {
      kind: "identification";
      label: string;
      valueText: string;
      valueColor: string;
      rollText: string | null;
      rollColor: string | null;
      muted: boolean;
    }
  | { kind: "major-id"; name: string; description: string }
  | { kind: "powder-slots"; text: string }
  | { kind: "rarity"; text: string; color: string; rerollText: string | null }
  | { kind: "lore"; text: string };

export type WynnTooltipModel = {
  lines: WynnTooltipLine[];
  displayName: string;
  rarityColor: string;
};

export type WynnTooltipInput = {
  officialData: OfficialItemData | null;
  displayName: string;
  rarity: string | null;
  statRolls?: TradeStatRoll[] | null;
  unidentified?: boolean;
  shinyStat?: string | null;
  rerollCount?: number | null;
  powderCount?: number;
};

const SKILL_POINT_IDS = [
  "rawStrength",
  "rawDexterity",
  "rawIntelligence",
  "rawDefence",
  "rawAgility",
];

const ELEMENTS = [
  { key: "Earth", glyph: "✤", color: MC_COLORS.darkGreen },
  { key: "Thunder", glyph: "✦", color: MC_COLORS.yellow },
  { key: "Water", glyph: "❉", color: MC_COLORS.aqua },
  { key: "Fire", glyph: "✹", color: MC_COLORS.red },
  { key: "Air", glyph: "❋", color: MC_COLORS.white },
] as const;

const CLASS_LABELS: Record<string, string> = {
  archer: "Archer/Hunter",
  assassin: "Assassin/Ninja",
  mage: "Mage/Dark Wizard",
  shaman: "Shaman/Skyseer",
  warrior: "Warrior/Knight",
};

export function getRarityColorVar(rarity: string | null | undefined): string {
  const key = normalizeRarityClassKey(rarity);
  return key ? `var(--rarity-${key.toLowerCase()})` : "var(--foreground)";
}

function getClassLabelForWeaponType(weaponType: string): string | null {
  const normalized = weaponType.toUpperCase();
  for (const classKey of Object.keys(CLASS_LABELS)) {
    if (getWynncraftClassWeaponType(classKey) === normalized) {
      return CLASS_LABELS[classKey];
    }
  }
  return null;
}

type BaseStatValue = { min?: number; max?: number; raw?: number } | number | undefined;

function formatBaseStatValue(value: BaseStatValue): string | null {
  if (typeof value === "number") {
    return String(value);
  }
  if (value && typeof value === "object") {
    if (typeof value.min === "number" && typeof value.max === "number") {
      return `${value.min}-${value.max}`;
    }
    if (typeof value.raw === "number") {
      return String(value.raw);
    }
  }
  return null;
}

function getRollColor(rollPercent: number): string {
  if (rollPercent >= 80) return MC_COLORS.green;
  if (rollPercent >= 50) return MC_COLORS.yellow;
  return MC_COLORS.red;
}

function getStatUnitSuffix(apiName: string, unit: string): string {
  if (apiName === "lifeSteal" || apiName === "manaSteal") return "/3s";
  if (apiName === "manaRegen") return "/5s";
  if (apiName === "rawAttackSpeed" || unit === "TIER") return " tier";
  if (unit === "PERCENT") return "%";
  return "";
}

function formatSignedValue(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function getStatValueColor(apiName: string, value: number): string {
  if (value === 0) return MC_COLORS.gray;
  const beneficial = isInvertedStat(apiName) ? value < 0 : value > 0;
  return beneficial ? MC_COLORS.green : MC_COLORS.red;
}

function formatStatLabel(apiName: string): string {
  const withoutRawPrefix = apiName.replace(/^raw(?=[A-Z0-9])/, "");
  return formatTradeStatDisplayName(withoutRawPrefix);
}

function orderIdentificationKeys(identifications: Record<string, unknown>): string[] {
  const keys = Object.keys(identifications);
  const skillPoints = SKILL_POINT_IDS.filter((key) => keys.includes(key));
  const rest = keys.filter((key) => !SKILL_POINT_IDS.includes(key));
  return [...skillPoints, ...rest];
}

function buildRolledIdentificationLine(roll: TradeStatRoll): WynnTooltipLine | null {
  const { apiName } = roll;
  const label = formatStatLabel(apiName);
  const unit = roll?.unit ?? inferTradeStatUnit(apiName);
  const suffix = getStatUnitSuffix(apiName, unit);

  return {
    kind: "identification",
    label,
    valueText: `${formatSignedValue(roll.value)}${suffix}`,
    valueColor: getStatValueColor(apiName, roll.value),
    rollText:
      roll.rollPercent !== null ? `[${roll.rollPercent.toFixed(1)}%]` : null,
    rollColor: roll.rollPercent !== null ? getRollColor(roll.rollPercent) : null,
    muted: false,
  };
}

export function buildWynnTooltipModel(input: WynnTooltipInput): WynnTooltipModel {
  const {
    officialData,
    displayName,
    rarity,
    statRolls,
    unidentified = false,
    shinyStat = null,
    rerollCount = null,
    powderCount = 0,
  } = input;

  const rarityColor = getRarityColorVar(rarity ?? officialData?.rarity ?? null);
  const lines: WynnTooltipLine[] = [];
  const pushBlock = (block: WynnTooltipLine[]) => {
    if (block.length === 0) return;
    if (lines.length > 0) {
      lines.push({ kind: "spacer" });
    }
    lines.push(...block);
  };

  const formattedShinyStat = shinyStat ? formatShinyStat(shinyStat) : null;
  const header: WynnTooltipLine[] = [
    {
      kind: "name",
      text: displayName,
      color: rarityColor,
      shiny: Boolean(formattedShinyStat),
    },
  ];
  if (formattedShinyStat) {
    header.push({ kind: "shiny", text: `✦ ${formattedShinyStat}` });
  }
  if (unidentified) {
    header.push({ kind: "unidentified" });
  }
  pushBlock(header);

  const base = (officialData?.base ?? {}) as Record<string, BaseStatValue>;
  const combat: WynnTooltipLine[] = [];

  if (officialData?.attackSpeed) {
    combat.push({
      kind: "attack-speed",
      text: `${formatTitleCase(
        officialData.attackSpeed.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      )} Attack Speed`,
    });
  }

  const neutralDamage = formatBaseStatValue(base.baseDamage);
  if (neutralDamage) {
    combat.push({
      kind: "damage",
      glyph: "✤",
      color: MC_COLORS.gold,
      label: "Neutral Damage",
      value: neutralDamage,
      muted: false,
    });
  }

  for (const element of ELEMENTS) {
    const damage = formatBaseStatValue(base[`base${element.key}Damage`]);
    if (damage) {
      combat.push({
        kind: "damage",
        glyph: element.glyph,
        color: element.color,
        label: `${element.key} Damage`,
        value: damage,
        muted: false,
      });
    }
  }

  const averageDps = officialData?.averageDps ?? officialData?.averageDPS;
  if (typeof averageDps === "number") {
    combat.push({
      kind: "damage",
      glyph: null,
      color: MC_COLORS.gray,
      label: "Average DPS",
      value: String(Math.round(averageDps)),
      muted: true,
    });
  }

  const health = base.baseHealth;
  if (typeof health === "number" && health !== 0) {
    combat.push({
      kind: "defense",
      glyph: "❤",
      color: MC_COLORS.red,
      label: "Health",
      value: formatSignedValue(health),
    });
  }

  for (const element of ELEMENTS) {
    const defence = base[`base${element.key}Defence`];
    if (typeof defence === "number" && defence !== 0) {
      combat.push({
        kind: "defense",
        glyph: element.glyph,
        color: element.color,
        label: `${element.key} Defence`,
        value: formatSignedValue(defence),
      });
    }
  }

  pushBlock(combat);

  const requirements = officialData?.requirements;
  const requirementLines: WynnTooltipLine[] = [];
  if (requirements || officialData?.weaponType) {
    const classRequirement =
      requirements?.classRequirement ?? requirements?.class_requirement ?? null;
    const classLabel = classRequirement
      ? CLASS_LABELS[classRequirement.toLowerCase()] ?? formatTitleCase(classRequirement)
      : officialData?.weaponType
        ? getClassLabelForWeaponType(officialData.weaponType)
        : null;
    if (classLabel) {
      requirementLines.push({ kind: "requirement", text: `Class Req: ${classLabel}` });
    }
    if (typeof requirements?.quest === "string" && requirements.quest) {
      requirementLines.push({ kind: "requirement", text: `Quest Req: ${requirements.quest}` });
    }
    if (typeof requirements?.level === "number") {
      requirementLines.push({
        kind: "requirement",
        text: `Combat Lvl Min: ${requirements.level}`,
      });
    }
    const skillRequirements = [
      ["Strength", requirements?.strength],
      ["Dexterity", requirements?.dexterity],
      ["Intelligence", requirements?.intelligence],
      ["Defence", requirements?.defence],
      ["Agility", requirements?.agility],
    ] as const;
    for (const [skill, value] of skillRequirements) {
      if (typeof value === "number" && value !== 0) {
        requirementLines.push({ kind: "requirement", text: `${skill} Min: ${value}` });
      }
    }
  }
  pushBlock(requirementLines);

  const identifications = officialData?.identifications ?? {};
  const providedRolls = unidentified ? [] : (statRolls ?? []);
  const rollsByApiName = new Map(providedRolls.map((roll) => [roll.apiName, roll] as const));
  const orderedRollKeys = orderIdentificationKeys(identifications).filter((apiName) =>
    rollsByApiName.has(apiName)
  );
  const orderedRollKeySet = new Set(orderedRollKeys);
  const orderedRolls = [
    ...orderedRollKeys.map((apiName) => rollsByApiName.get(apiName)).filter(Boolean),
    ...providedRolls.filter((roll) => !orderedRollKeySet.has(roll.apiName)),
  ] as TradeStatRoll[];
  const identificationLines = orderedRolls.flatMap((roll) => {
    const line = buildRolledIdentificationLine(roll);
    return line ? [line] : [];
  });
  pushBlock(identificationLines);

  const powderSlots = officialData?.powderSlots;
  if (typeof powderSlots === "number" && powderSlots > 0) {
    pushBlock([
      {
        kind: "powder-slots",
        text: `[${Math.min(powderCount, powderSlots)}/${powderSlots}] Powder Slots`,
      },
    ]);
  }

  const rarityKey = normalizeRarityClassKey(rarity ?? officialData?.rarity ?? null);
  if (rarityKey) {
    pushBlock([
      {
        kind: "rarity",
        text: `${rarityKey} Item`,
        color: rarityColor,
        rerollText:
          typeof rerollCount === "number" && rerollCount > 0 ? `[×${rerollCount}]` : null,
      },
    ]);
  }

  return { lines, displayName, rarityColor };
}
