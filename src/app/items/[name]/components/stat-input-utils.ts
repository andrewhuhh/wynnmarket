export type StatRange = {
  low: number;
  high: number;
  fixed?: boolean;
};

const PER_SECOND_STAT_NAMES = new Set(["manaRegen", "manaSteal", "lifeSteal"]);
const PERCENT_UNIT = "PERCENT";

export function acceptsPerSecondInput(apiName: string) {
  return PER_SECOND_STAT_NAMES.has(apiName);
}

export function getPerSecondInputSuffix(apiName: string) {
  if (apiName === "manaSteal" || apiName === "lifeSteal") return "/3s";
  if (apiName === "manaRegen") return "/5s";
  return "";
}

export function acceptsPercentInput(unit?: string) {
  return unit === PERCENT_UNIT;
}

export function parseDisplayedStatValue(
  value: string,
  options: { apiName?: string; unit?: string } = {}
) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/,/g, "");
  const perSecondMatch = normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*(?:\d+\s*)?s$/i);
  if (perSecondMatch && (!options.apiName || acceptsPerSecondInput(options.apiName))) {
    const parsed = Number(perSecondMatch[1]);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const percentMatch = normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*%$/);
  if (percentMatch) {
    if (!acceptsPercentInput(options.unit)) return null;
    const parsed = Number(percentMatch[1]);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const plainNumberMatch = normalized.match(/^[+-]?\d+(?:\.\d+)?$/);
  if (!plainNumberMatch) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function convertDisplayedValueToRollPercent(
  value: string,
  range?: StatRange | null,
  apiName?: string,
  unit?: string
) {
  if (!value || !range || range.fixed || range.high === range.low) return null;
  const parsed = parseDisplayedStatValue(value, { apiName, unit });
  if (parsed === null) return null;
  const min = Math.min(range.low, range.high);
  const max = Math.max(range.low, range.high);
  if (parsed < min || parsed > max) return null;
  const percent = ((parsed - range.low) / (range.high - range.low)) * 100;
  if (!Number.isFinite(percent)) return null;
  return Math.min(100, Math.max(0, percent));
}
