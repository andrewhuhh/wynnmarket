const WYNNBUILDER_HASH_PATTERN = /^[\t ]*([0-9A-Za-z+-]+)/;

export function extractWynnbuilderHash(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const hashIndex = trimmed.indexOf("#");
  const candidate = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed;
  return candidate.match(WYNNBUILDER_HASH_PATTERN)?.[1] ?? "";
}
