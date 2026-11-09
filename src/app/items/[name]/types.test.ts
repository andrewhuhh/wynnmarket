import { describe, expect, it } from "vitest";

import { detectItemType } from "./types";
import type { Listing } from "@/lib/wynnventory";

function listing(itemType: string, type: string): Listing {
  return {
    amount: 1,
    hash_code: 1,
    icon: null,
    item_type: itemType,
    listing_price: 1,
    mod_version: "2.2.5",
    name: "Example",
    overall_roll: null,
    rarity: null,
    reroll_count: null,
    shiny_stat: null,
    stat_rolls: null,
    tier: null,
    timestamp: "2026-09-18T00:00:00Z",
    type,
    unidentified: false,
  };
}

describe("v2 item detail type detection", () => {
  it.each([
    ["WardItem", "YellowWard", "ward"],
    ["ward", "yellowward", "ward"],
    ["CharmItem", "CHARM", "charm"],
    ["charm", "charm", "charm"],
    ["GatheringToolItem", "FISHING_ROD", "gathering-tool"],
    ["gathering_tool", "fishing_rod", "gathering-tool"],
    ["MountItem", "HORSE", "mount"],
    ["EmeraldPouchItem", "EMERALD_POUCH", "emerald-pouch"],
    ["EmeraldItem", "EMERALD", "currency"],
    ["TomeItem", "TOME", "tome"],
  ])("recognizes %s listings", (itemType, type, expected) => {
    expect(detectItemType(null, listing(itemType, type))).toBe(expected);
  });

  it.each([
    ["ward", "ward"],
    ["charm", "charm"],
    ["tool", "gathering-tool"],
    ["gathering_tool", "gathering-tool"],
    ["tome", "tome"],
  ])("recognizes official %s items", (type, expected) => {
    expect(detectItemType({ type }, null)).toBe(expected);
  });
});
