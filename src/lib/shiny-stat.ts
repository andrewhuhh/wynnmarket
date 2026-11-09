function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function humanizeIdentifier(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseJsonString(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return value;

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

export function formatShinyStat(value: unknown): string | null {
  if (value == null) return null;

  if (typeof value === "string") {
    if (value.length === 0) return null;
    const parsed = parseJsonString(value);
    if (parsed !== value) return formatShinyStat(parsed);
    return humanizeIdentifier(value);
  }

  if (!isRecord(value)) return null;

  const statType = value.statType;
  if (isRecord(statType)) {
    const statTypeLabel = formatShinyStat(statType.displayName ?? statType.name ?? statType.key);
    if (statTypeLabel) return statTypeLabel;
  }

  return formatShinyStat(value.displayName ?? value.name ?? value.key ?? value.apiName);
}
