import { describe, expect, it } from "vitest";
import { normalizeOfficialItemData } from "./normalize-official-item-data";

describe("normalizeOfficialItemData", () => {
  it("restores the processed V2 weapon metadata and nested stat shapes", () => {
    const result = normalizeOfficialItemData({
      name: "Divzer",
      rarity: "Mythic",
      item_type: "weapon",
      item_subtype: "bow",
      powder_slots: 3,
      drop_restriction: "normal",
      attack_speed: "Superfast",
      class_req: "Archer/Hunter",
      icon: "bow.png",
      lore: "Keep_this_text",
      base: {
        health: null,
        base_damage: { min: 23, raw: 23, max: 24 },
        thunder_damage: { min: 199, raw: 199, max: 199 },
        average_dps: 957,
      },
      requirements: { Level: 97, Classrequirement: "archer", Dexterity: 115 },
      identifications: {
        lifeSteal: {
          name: "lifeSteal",
          readable_name: "Life Steal",
          min_value: 274,
          raw: 912,
          max_value: 1186,
          min_value_readable: "274/3s",
          max_value_readable: "1186/3s",
          raw_readable: "912/3s",
        },
        rawAgility: { min_value: null, max_value: null, raw: -550 },
        rawAttackSpeed: { min_value: null, max_value: null, raw: 0 },
        raw2ndSpellCost: { min_value: -18, raw: -60, max_value: -78 },
        custom_ID: { min_value: 0, raw: 1, max_value: 2 },
      },
      drop_meta: { name: "Some_NPC", coordinates: [1, 2, 3], type: "loot_chest" },
    });

    expect(result).toEqual([{
      displayName: "Divzer",
      type: "weapon",
      subType: "bow",
      tier: "mythic",
      powderSlots: 3,
      dropRestriction: "normal",
      attackSpeed: "superFast",
      averageDps: 957,
      lore: "Keep_this_text",
      base: {
        baseDamage: { min: 23, raw: 23, max: 24 },
        baseThunderDamage: { min: 199, raw: 199, max: 199 },
      },
      requirements: { level: 97, classRequirement: "archer", dexterity: 115 },
      identifications: {
        lifeSteal: { min: 274, raw: 912, max: 1186 },
        rawAgility: -550,
        rawAttackSpeed: 0,
        raw2ndSpellCost: { min: -18, raw: -60, max: -78 },
        custom_ID: { min: 0, raw: 1, max: 2 },
      },
      dropMeta: { name: "Some_NPC", coordinates: [1, 2, 3], type: "loot_chest" },
    }]);
    expect(result[0]).not.toHaveProperty("internalName");
    expect(result[0]).not.toHaveProperty("icon");
  });

  it("restores armour base stats, materials, and its rewritten class requirement", () => {
    const [result] = normalizeOfficialItemData({
      name: "Test Armour",
      item_type: "armour",
      item_subtype: "chestplate",
      armor_material: "diamond",
      base: {
        health: 4200,
        air_defence: 0,
        thunder_defence: -100,
        earth_defence: 200,
        fire_defence: 50,
        water_defence: 75,
        fire_damage: { min: 1, max: 2 },
        water_damage: { min: 3, max: 4 },
        air_damage: { min: 5, max: 6 },
        earth_damage: { min: 7, max: 8 },
        average_dps: null,
      },
      requirements: {
        Level: 100,
        Strength: 30,
        Intelligence: 20,
        Defence: 10,
        Agility: 0,
        Quest: "Some_Quest",
        Levelrange: { min: 90, max: 100 },
        Skills: ["armouring"],
        class_req: "Mage/Dark Wizard",
      },
    });

    expect(result).toEqual({
      displayName: "Test Armour",
      type: "armour",
      subType: "chestplate",
      armourMaterial: "diamond",
      base: {
        baseHealth: 4200,
        baseAirDefence: 0,
        baseThunderDefence: -100,
        baseEarthDefence: 200,
        baseFireDefence: 50,
        baseWaterDefence: 75,
        baseFireDamage: { min: 1, max: 2 },
        baseWaterDamage: { min: 3, max: 4 },
        baseAirDamage: { min: 5, max: 6 },
        baseEarthDamage: { min: 7, max: 8 },
      },
      requirements: {
        level: 100,
        strength: 30,
        intelligence: 20,
        defence: 10,
        agility: 0,
        quest: "Some_Quest",
        levelRange: { min: 90, max: 100 },
        skills: ["armouring"],
        classRequirement: "mage",
      },
    });
  });

  it.each(["accessory", "tome"])("normalizes the supported %s proxy type", (type) => {
    expect(normalizeOfficialItemData({
      name: "Test Item", item_type: type, item_subtype: "test", rarity: "Rare",
      powder_slots: 0, base: {}, identifications: {}, requirements: {},
    })).toEqual([{
      displayName: "Test Item", type, subType: "test", tier: "rare", powderSlots: 0,
      base: {}, identifications: {}, requirements: {},
    }]);
  });

  it.each([
    ["Super Slow", "superSlow"], ["Veryslow", "verySlow"], ["Slow", "slow"],
    ["Normal", "normal"], ["Fast", "fast"], ["Very Fast", "veryFast"],
    ["Super_fast", "superFast"],
  ])("restores attack speed %s to %s", (speed, expected) => {
    expect(normalizeOfficialItemData({
      name: "Test", item_type: "weapon", attack_speed: speed,
      class_req: "Archer/Hunter",
    })[0]).toMatchObject({ attackSpeed: expected, requirements: { classRequirement: "archer" } });
  });

  it.each(["weapon", "armour", "accessory", "tome", "ingredient", "material", "tool", "charm", "ward"])(
    "preserves native %s metadata and arbitrary map keys without camelizing them",
    (type) => {
      const nativeItem = {
        displayName: "Test_Item", internalName: "Masterwork Test_Item", type,
        subType: "test", tier: "mythic", averageDps: 957, allow_craftsman: false,
        icon: { format: "attribute", value: { name: "bow.thunder3", customModelData: { rangeDispatch: [384] } } },
        identifications: { raw2ndSpellCost: { min: -18, raw: -60, max: -78 }, custom_ID: 3 },
        majorIds: { SOME_MAJOR_ID: "Do_not_modify" },
        consumableOnlyIDs: { duration: 10, charges: 3 },
        ingredientPositionModifiers: { not_touching: 5 },
        requirements: { classRequirement: "archer", levelRange: { min: 1, max: 10 } },
      };
      expect(normalizeOfficialItemData(nativeItem)).toEqual([nativeItem]);
      expect(normalizeOfficialItemData([nativeItem])).toEqual([nativeItem]);
    }
  );

  it.each([null, undefined, false, "invalid", {}, [], { error: "not found" }, { data: {} },
    { name: "Test", item_type: "ingredient" }, { name: "Test", item_type: "unknown" }])(
    "rejects unusable metadata: %j", (value) => {
      expect(normalizeOfficialItemData(value)).toEqual([]);
    }
  );
});
