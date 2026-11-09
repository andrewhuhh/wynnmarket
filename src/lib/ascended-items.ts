import type { OfficialItemData } from "@/app/items/[name]/types";

/**
 * Ascended (2.2 Fruma "Mythic Ascension") items are stored by Wynncraft and
 * reported by Wynntils/Wynnventory under a "Masterwork " internal-name prefix
 * (e.g. "Masterwork Idol"), while their official displayName stays the base
 * item's name ("Idol"). The prefix is the only explicit ascension marker in
 * listing data.
 */
const ASCENDED_PREFIX_PATTERN = /^masterwork\s+/i;

export function isAscendedItemName(name: string | null | undefined): boolean {
  return typeof name === "string" && ASCENDED_PREFIX_PATTERN.test(name.trim());
}

/** Strips the "Masterwork " prefix: "Masterwork Idol" -> "Idol". */
export function getAscendedBaseItemName(name: string): string {
  return name.trim().replace(ASCENDED_PREFIX_PATTERN, "");
}

/**
 * Picks the entry matching `itemName` from Wynncraft v3 item search results.
 * Ascended items share a displayName with their base item and are only
 * distinguishable by internalName, so internalName matches always win and
 * displayName matches prefer non-ascended entries.
 */
export function pickOfficialItemMatch(
  results: OfficialItemData[],
  itemName: string
): OfficialItemData | null {
  const candidates = results.filter(
    (entry): entry is OfficialItemData => Boolean(entry) && typeof entry === "object"
  );
  return (
    candidates.find((entry) => entry.internalName === itemName) ??
    candidates.find(
      (entry) => entry.displayName === itemName && !isAscendedItemName(entry.internalName)
    ) ??
    candidates.find((entry) => entry.displayName === itemName) ??
    null
  );
}
