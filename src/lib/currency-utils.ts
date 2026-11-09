import {
  FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  FALLBACK_USD_PER_EMERALD,
} from "@/lib/silverbull-rates";

export type CurrencyType = "usd" | "emeralds";
export type EmeraldUnit = "STK" | "LE" | "EB" | "E" | "SBS" | "COMP";
export type CompositeEmeraldUnit = "STK" | "LE" | "EB" | "E";
export type CompositeEmeraldPart = { value: number; unit: CompositeEmeraldUnit };

const COMPOSITE_UNIT_VALUES: Record<CompositeEmeraldUnit, number> = {
  STK: 262_144,
  LE: 4_096,
  EB: 64,
  E: 1,
};

const COMPOSITE_UNIT_ORDER: CompositeEmeraldUnit[] = ["STK", "LE", "EB", "E"];

export function emeraldsToUSDWithRate(emeralds: number, usdPerEmerald: number): number {
  return emeralds * usdPerEmerald;
}

function formatWithCommas(value: number, decimals: number = 0): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function getCompositeEmeraldBreakdown(
  emeralds: number
): CompositeEmeraldPart[] {
  const STK_VALUE = 262_144;
  const LE_VALUE = 4_096;
  const EB_VALUE = 64;

  let remaining = Math.round(emeralds);
  const parts: CompositeEmeraldPart[] = [];

  const stk = Math.floor(remaining / STK_VALUE);
  if (stk > 0) {
    parts.push({ value: stk, unit: "STK" });
    remaining -= stk * STK_VALUE;
  }

  const le = Math.floor(remaining / LE_VALUE);
  if (le > 0) {
    parts.push({ value: le, unit: "LE" });
    remaining -= le * LE_VALUE;
  }

  const eb = Math.floor(remaining / EB_VALUE);
  if (eb > 0) {
    parts.push({ value: eb, unit: "EB" });
    remaining -= eb * EB_VALUE;
  }

  if (remaining > 0) {
    parts.push({ value: remaining, unit: "E" });
  }

  return parts.length > 0 ? parts : [{ value: 0, unit: "E" }];
}

export function getRoundedCompositeEmeraldBreakdown(
  emeralds: number,
  maxParts = 2
): CompositeEmeraldPart[] {
  return getRoundedCompositeEmeraldDisplay(emeralds, maxParts).parts;
}

export function getRoundedCompositeEmeraldDisplay(
  emeralds: number,
  maxParts = 2
): { parts: CompositeEmeraldPart[] } {
  if (maxParts < 1) return { parts: [] };

  const STK_VALUE = 262_144;
  const LE_VALUE = 4_096;
  const EB_VALUE = 64;
  const unitValues = [STK_VALUE, LE_VALUE, EB_VALUE, 1];
  const roundedEmeralds = Math.max(0, Math.round(emeralds));

  const stk = Math.floor(roundedEmeralds / STK_VALUE);
  const afterStk = roundedEmeralds - stk * STK_VALUE;
  const le = Math.floor(afterStk / LE_VALUE);
  const afterLe = afterStk - le * LE_VALUE;
  const eb = Math.floor(afterLe / EB_VALUE);
  const e = afterLe - eb * EB_VALUE;

  const fullParts = [
    { value: stk, unit: "STK" as const },
    { value: le, unit: "LE" as const },
    { value: eb, unit: "EB" as const },
    { value: e, unit: "E" as const },
  ];
  const firstNonZeroIndex = fullParts.findIndex((part) => part.value > 0);

  if (firstNonZeroIndex === -1) {
    return { parts: [{ value: 0, unit: "E" }] };
  }

  const lastUnitIndex = Math.min(firstNonZeroIndex + maxParts - 1, fullParts.length - 1);
  const lastUnitValue = unitValues[lastUnitIndex];
  const lowerRemainder = roundedEmeralds % lastUnitValue;
  const roundedTotal =
    lowerRemainder > lastUnitValue / 2
      ? roundedEmeralds + (lastUnitValue - lowerRemainder)
      : roundedEmeralds - lowerRemainder;

  const roundedFullParts = getFullCompositeEmeraldParts(roundedTotal);
  const roundedFirstNonZeroIndex = roundedFullParts.findIndex((part) => part.value > 0);

  if (roundedFirstNonZeroIndex === -1) {
    return { parts: [{ value: 0, unit: "E" }] };
  }

  const roundedLastUnitIndex = Math.min(
    roundedFirstNonZeroIndex + maxParts - 1,
    roundedFullParts.length - 1
  );
  const parts = roundedFullParts.slice(roundedFirstNonZeroIndex, roundedLastUnitIndex + 1);

  if (
    parts.length > 1 &&
    parts[parts.length - 1].value === 0 &&
    fullParts[roundedLastUnitIndex]?.value === 0 &&
    lowerRemainder > 0
  ) {
    parts[parts.length - 1] = {
      ...parts[parts.length - 1],
      value: Math.round((lowerRemainder / unitValues[roundedLastUnitIndex]) * 10) / 10,
    };
  }

  return { parts };
}

function getFullCompositeEmeraldParts(emeralds: number): CompositeEmeraldPart[] {
  const STK_VALUE = 262_144;
  const LE_VALUE = 4_096;
  const EB_VALUE = 64;
  const roundedEmeralds = Math.max(0, Math.round(emeralds));
  const stk = Math.floor(roundedEmeralds / STK_VALUE);
  const afterStk = roundedEmeralds - stk * STK_VALUE;
  const le = Math.floor(afterStk / LE_VALUE);
  const afterLe = afterStk - le * LE_VALUE;
  const eb = Math.floor(afterLe / EB_VALUE);
  const e = afterLe - eb * EB_VALUE;

  return [
    { value: stk, unit: "STK" },
    { value: le, unit: "LE" },
    { value: eb, unit: "EB" },
    { value: e, unit: "E" },
  ];
}

export function formatPriceShorthand(price: number): string {
  const unitMap: Record<"STK" | "LE" | "EB" | "E", string> = {
    STK: "stx",
    LE: "le",
    EB: "eb",
    E: "e",
  };

  return getCompositeEmeraldBreakdown(price)
    .map(({ value, unit }) => `${value}${unitMap[unit]}`)
    .join(" ");
}

export function formatCompositeEmeralds(emeralds: number): string {
  const { parts } = getRoundedCompositeEmeraldDisplay(emeralds);
  const unitMap: Record<CompositeEmeraldUnit, string> = {
    STK: "stx",
    LE: "le",
    EB: "eb",
    E: "e",
  };

  return parts.map(({ value, unit }) => `${value}${unitMap[unit]}`).join(" ");
}

function normalizeCompositeUnit(unit: string): CompositeEmeraldUnit | null {
  const normalized = unit.toLowerCase();
  if (normalized === "stx" || normalized === "stk") return "STK";
  if (normalized === "le") return "LE";
  if (normalized === "eb") return "EB";
  if (normalized === "e") return "E";
  return null;
}

export function parseCompositeEmeralds(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  const tokenPattern = /(\d+(?:,\d{3})*(?:\.\d+)?|\d*\.?\d+)\s*-?\s*(stx|stk|le|eb|e)\b/gi;
  const separatorsPattern = /^[\s,;/|+_-]*$/;
  let total = 0;
  let lastEnd = 0;
  let lastUnitIndex = -1;
  const seenUnits = new Set<CompositeEmeraldUnit>();
  let matched = false;

  for (const match of trimmed.matchAll(tokenPattern)) {
    const [rawToken, rawValue, rawUnit] = match;
    const start = match.index ?? 0;
    const separator = trimmed.slice(lastEnd, start);

    if (!separatorsPattern.test(separator)) {
      return null;
    }

    const unit = normalizeCompositeUnit(rawUnit);
    const value = Number.parseFloat(rawValue.replace(/,/g, ""));
    if (!unit || !Number.isFinite(value) || value < 0 || seenUnits.has(unit)) {
      return null;
    }

    const unitIndex = COMPOSITE_UNIT_ORDER.indexOf(unit);
    if (unitIndex <= lastUnitIndex) {
      return null;
    }

    total += value * COMPOSITE_UNIT_VALUES[unit];
    seenUnits.add(unit);
    lastUnitIndex = unitIndex;
    lastEnd = start + rawToken.length;
    matched = true;
  }

  if (!matched || !separatorsPattern.test(trimmed.slice(lastEnd))) {
    return null;
  }

  return total;
}

export function formatPriceWithCurrency(
  price: number | null | undefined,
  currency: CurrencyType,
  emeraldUnit: EmeraldUnit,
  options: {
    usdPerEmerald?: number;
    emeraldsPerSilverbullShare?: number;
  } = {}
): string {
  if (price === null || price === undefined) return "-";

  if (currency === "usd") {
    const usd = emeraldsToUSDWithRate(price, options.usdPerEmerald ?? FALLBACK_USD_PER_EMERALD);
    const rounded = Math.round(usd * 100) / 100;
    if (rounded < 0.01) {
      return "< $0.01";
    }
    return `$${formatWithCommas(rounded, 2)}`;
  }

  switch (emeraldUnit) {
    case "STK":
      return formatWithCommas(price / 262_144, 2) + " STK";
    case "LE":
      return formatWithCommas(price / 4_096, 2) + " LE";
    case "EB":
      return formatWithCommas(price / 64, 1) + " EB";
    case "SBS":
      return (
        formatWithCommas(
          price / (options.emeraldsPerSilverbullShare ?? FALLBACK_EMERALDS_PER_SILVERBULL_SHARE),
          2
        ) + " SBS"
      );
    case "COMP":
      return formatCompositeEmeralds(price);
    case "E":
    default:
      return formatWithCommas(Math.round(price)) + " E";
  }
}
