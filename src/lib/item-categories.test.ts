import { describe, expect, it } from "vitest";

import {
  getItemCategory,
  getTradeMarketCategories,
  isCommodityCategory,
  isEquipmentCategory,
  isRollBearingCategory,
} from "./item-categories";

describe("Wynnventory item categories", () => {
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
  ])("categorizes %s items", (itemType, type, expected) => {
    expect(getItemCategory({ name: "Example", type, item_type: itemType })).toBe(expected);
  });

  it.each(["ward", "charm", "gathering-tool"] as const)(
    "treats %s as a commodity",
    (category) => {
      expect(isCommodityCategory(category)).toBe(true);
      expect(isRollBearingCategory(category)).toBe(false);
      expect(isEquipmentCategory(category)).toBe(false);
    }
  );

  it("keeps equipment roll-bearing and out of the commodity path", () => {
    expect(isRollBearingCategory("equipment-weapon")).toBe(true);
    expect(isCommodityCategory("equipment-weapon")).toBe(false);
  });

  it("lets structured item types override misleading names", () => {
    expect(getItemCategory({ name: "Ek Rune", type: "", item_type: "MountItem" })).toBe("mount");
  });

  it("exposes only tradeable new categories to market filters", () => {
    expect(getTradeMarketCategories()).toEqual(
      expect.arrayContaining(["ward", "gathering-tool"])
    );
    expect(getTradeMarketCategories()).not.toContain("charm");
    expect(getTradeMarketCategories()).not.toContain("tome");
    expect(getTradeMarketCategories()).toContain("mount");
    expect(getTradeMarketCategories()).not.toContain("emerald-pouch");
    expect(getTradeMarketCategories()).not.toContain("currency");
  });
});
