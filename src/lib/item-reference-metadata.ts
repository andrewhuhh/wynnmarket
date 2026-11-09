export type ItemReferenceMetadata = {
  heading: string;
  details: Array<{ label: string; value: string }>;
  sourceUrl: string;
  sourceLabel: string;
};

const EMERALD_POUCH_SOURCE_URL = "https://wynncraft.wiki.gg/wiki/Emerald_Pouch";
const EMERALDS_SOURCE_URL = "https://wynncraft.wiki.gg/wiki/Emeralds";
const SOURCE_LABEL = "Official Wynncraft Wiki";

const pouch = (heading: string, capacity: string, conversion: string): ItemReferenceMetadata => ({
  heading,
  details: [{ label: "Capacity", value: capacity }, { label: "Conversion", value: conversion }],
  sourceUrl: EMERALD_POUCH_SOURCE_URL,
  sourceLabel: SOURCE_LABEL,
});

const EMERALD_POUCHES: Record<string, ItemReferenceMetadata> = {
  "1": pouch("Emerald Pouch I", "9 Emerald Blocks (576 Emeralds)", "None"),
  "2": pouch("Emerald Pouch II", "27 Emerald Blocks (1,728 Emeralds)", "None"),
  "3": pouch("Emerald Pouch III", "54 Emerald Blocks (3,456 Emeralds)", "None"),
  "4": pouch("Emerald Pouch IV", "9 Liquid Emeralds (36,864 Emeralds)", "Up to Emerald Blocks"),
  "5": pouch("Emerald Pouch V", "27 Liquid Emeralds (110,592 Emeralds)", "Up to Emerald Blocks"),
  "6": pouch("Emerald Pouch VI", "54 Liquid Emeralds (221,184 Emeralds)", "Up to Emerald Blocks"),
  "7": pouch("Emerald Pouch VII", "1 Stack (262,144 Emeralds)", "Up to Liquid Emeralds"),
  "8": pouch("Emerald Pouch VIII", "2 Stacks (524,288 Emeralds)", "Up to Liquid Emeralds"),
  "9": pouch("Emerald Pouch IX", "3 Stacks (786,432 Emeralds)", "Up to Liquid Emeralds"),
  "10": pouch("Emerald Pouch X", "4 Stacks (1,048,576 Emeralds)", "Up to Liquid Emeralds"),
};

const EMERALD_DENOMINATIONS: Record<string, ItemReferenceMetadata> = {
  emerald: { heading: "Emerald", details: [{ label: "Value", value: "1 Emerald" }], sourceUrl: EMERALDS_SOURCE_URL, sourceLabel: SOURCE_LABEL },
  "emerald block": { heading: "Emerald Block", details: [{ label: "Value", value: "64 Emeralds" }], sourceUrl: EMERALDS_SOURCE_URL, sourceLabel: SOURCE_LABEL },
  "liquid emerald": { heading: "Liquid Emerald", details: [{ label: "Value", value: "4,096 Emeralds" }], sourceUrl: EMERALDS_SOURCE_URL, sourceLabel: SOURCE_LABEL },
};

const ROMAN_TIERS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export function getItemReferenceMetadata(
  name: string,
  itemType: string | null | undefined,
  tier: number | null | undefined
): ItemReferenceMetadata | null {
  if (itemType === "EmeraldPouchItem" || itemType === "emerald_pouch") {
    const suffix = name.match(/(?:tier\s*)?(\d+|[IVX]+)$/i)?.[1]?.toUpperCase();
    const tierKey = tier === null || tier === undefined
      ? suffix && (ROMAN_TIERS.indexOf(suffix) + 1 || Number(suffix)).toString()
      : String(tier);
    return tierKey ? EMERALD_POUCHES[tierKey] ?? null : null;
  }
  if (itemType === "EmeraldItem" || itemType === "emerald") {
    return EMERALD_DENOMINATIONS[name.trim().toLowerCase()] ?? null;
  }
  return null;
}
