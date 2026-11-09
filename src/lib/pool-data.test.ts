import { describe, expect, it } from "vitest";

import {
  buildLootpoolRegionCards,
  getLootpoolItemPrice,
  normalizeLootpoolData,
  normalizeLootpoolResponse,
  normalizeRaidpoolResponse,
} from "./pool-data";

describe("Wynnventory v2 pool normalization", () => {
  it.each(["processed", "raw"])("sums consumable quantities in %s pools without inflating shiny gear", (format) => {
    const items = [
      { name: "Green Ward", item_type: "ward", amount: 2 },
      { name: "Green Ward", item_type: "ward", amount: 3 },
      { name: "Corkian Simulator", item_type: "simulator", rarity: "mythic", amount: 4 },
      { name: "Corkian Simulator", item_type: "simulator", rarity: "mythic", amount: 1 },
      { name: "Corkian Insulator", item_type: "insulator", rarity: "mythic", amount: 2 },
      { name: "Idol", item_type: "gear", rarity: "mythic", amount: 1, shiny: true },
      { name: "Idol", item_type: "gear", rarity: "mythic", amount: 1 },
    ];
    const payload = format === "processed"
      ? [{ region: "Corkus", year: 2026, week: 40, groups: [{ name: "Items", items }] }]
      : { year: 2026, week: 40, groups: [{ name: "Corkus", type: "LOOTRUN", items }] };
    const cards = buildLootpoolRegionCards(normalizeLootpoolResponse(payload));
    const allItems = cards[0].groups.flatMap((group) => group.items);

    expect(allItems.find((item) => item.name === "Green Ward")).toMatchObject({ amount: 5 });
    expect(allItems.find((item) => item.name === "Corkian Simulator")).toMatchObject({ amount: 5 });
    expect(allItems.find((item) => item.name === "Corkian Insulator")).toMatchObject({ amount: 2 });
    expect(allItems.filter((item) => item.name === "Idol")).toHaveLength(2);
    expect(allItems.filter((item) => item.name === "Idol").map((item) => item.amount)).toEqual([1, 1]);
    expect(normalizeLootpoolData({ regions: cards })?.regions).toEqual(cards);
  });

  it.each(["ward", "WardItem", "simulator", "insulator"])("uses tracked unit prices for %s instead of unidentified prices", (itemType) => {
    const item = { name: "Consumable", type: "", itemType, amount: 5, shiny: false, icon: null };
    const price = { emaPrice: 100, avg80: 80, unidMedian: 50, unidAvg: 40, avgPrice: null };

    expect(getLootpoolItemPrice(item, price)).toBe(100);
    expect(getLootpoolItemPrice(item, { ...price, emaPrice: null })).toBe(80);
    expect(getLootpoolItemPrice(item, { ...price, emaPrice: null, avg80: null })).toBeNull();
    expect(getLootpoolItemPrice(item)).toBeNull();
    expect(getLootpoolItemPrice({ ...item, itemType: "gear" }, price)).toBe(50);
  });

  it.each(["ward", "WardItem"])("separates %s items from common rewards", (itemType) => {
    const ward = {
      name: "Green Ward",
      rarity: "common",
      item_type: itemType,
      subtype: "greenward",
      icon: { format: "attribute", value: "ward.green" },
    };
    const regions = normalizeLootpoolResponse([
      {
        region: "Corkus",
        year: 2026,
        week: 40,
        groups: [
          { name: "Common", items: [ward, ward, { name: "Nii Rune", rarity: "common", item_type: "rune" }] },
          { name: "Mythic", items: [{ name: "Crusade Sabatons", rarity: "mythic", item_type: "gear" }] },
        ],
      },
    ]);

    const [card] = buildLootpoolRegionCards(regions);
    expect(card.groups.map((group) => group.group)).toEqual(["Mythic", "Wards", "Common"]);
    expect(card.groups[1].items).toEqual([
      expect.objectContaining({
        name: "Green Ward",
        type: "greenward",
        rarity: "Common",
        icon: { format: "attribute", value: "ward.green" },
      }),
    ]);
    expect(card.groups[2].items.map((item) => item.name)).toEqual(["Nii Rune"]);
  });

  it("groups wards from historical raw pools without adding empty sections", () => {
    const regions = normalizeLootpoolResponse({
      year: 2026,
      week: 39,
      groups: [
        { name: "Corkus", type: "LOOTRUN", items: [{ name: "Pink Ward", item_type: "ward", subtype: "pinkward" }] },
        { name: "Sky Islands", type: "LOOTRUN", items: [{ name: "Nii Rune", rarity: "common", item_type: "rune" }] },
      ],
    });

    const cards = buildLootpoolRegionCards(regions);
    expect(cards[0].groups).toEqual([
      { group: "Wards", items: [expect.objectContaining({ name: "Pink Ward", type: "pinkward" })] },
    ]);
    expect(cards[1].groups.map((group) => group.group)).toEqual(["Common"]);
  });

  it("normalizes processed groups and snake_case item fields", () => {
    const regions = normalizeLootpoolResponse([
      {
        region: "Canyon of the Lost",
        year: 2026,
        week: 37,
        timestamp: "2026-09-18T12:00:00Z",
        groups: [
          {
            name: "Mythic",
            items: [
              {
                name: "Charm of the Stone",
                amount: 1,
                rarity: "mythic",
                item_type: "charm",
                subtype: "charm",
                shiny: true,
                shiny_stat: { statType: { displayName: "Raids Won" } },
                tier: null,
                icon: { format: "attribute", value: "charm.stone" },
              },
            ],
          },
        ],
      },
    ]);

    expect(regions).toHaveLength(1);
    expect(regions[0].region_items[0].group).toBe("Mythic");
    expect(regions[0].region_items[0].loot_items[0]).toMatchObject({
      name: "Charm of the Stone",
      rarity: "Mythic",
      itemType: "charm",
      type: "charm",
      shiny: true,
      shinyStat: { statType: { displayName: "Raids Won" } },
    });
  });

  it("normalizes raw pool groups used by historical weeks", () => {
    const regions = normalizeRaidpoolResponse({
      year: 2026,
      week: 37,
      groups: [
        {
          name: "Nest of the Grootslangs",
          type: "RAID",
          timestamp: "2026-09-18T12:00:00Z",
          items: [
            {
              name: "Red Ward",
              amount: 1,
              rarity: "common",
              item_type: "ward",
              subtype: "redward",
              shiny: false,
              shiny_stat: null,
              tier: null,
              icon: { format: "attribute", value: "ward.red" },
            },
          ],
        },
      ],
    });

    expect(regions[0]).toMatchObject({
      region: "Nest of the Grootslangs",
      year: 2026,
      week: 37,
      group_items: [
        {
          group: "RAID",
          loot_items: [
            {
              name: "Red Ward",
              rarity: "Common",
              itemType: "ward",
              type: "redward",
            },
          ],
        },
      ],
    });
  });
});
