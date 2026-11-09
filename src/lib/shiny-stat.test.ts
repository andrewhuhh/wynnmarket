import { describe, expect, it } from "vitest";

import { formatShinyStat } from "./shiny-stat";

describe("formatShinyStat", () => {
  it("humanizes string identifiers", () => {
    expect(formatShinyStat("lootBonus")).toBe("loot Bonus");
    expect(formatShinyStat("main-attack_damage")).toBe("main attack damage");
    expect(formatShinyStat("")).toBeNull();
  });

  it("parses JSON strings before formatting", () => {
    expect(formatShinyStat('{"displayName":"Walk Speed"}')).toBe("Walk Speed");
    expect(formatShinyStat('{"statType":{"key":"spellDamageRaw"}}')).toBe("spell Damage Raw");
  });

  it("prefers statType labels before top-level labels", () => {
    expect(
      formatShinyStat({
        displayName: "Outer Name",
        statType: { name: "innerStatName" },
      })
    ).toBe("inner Stat Name");
  });

  it("falls back through top-level label fields", () => {
    expect(formatShinyStat({ key: "healthRegenRaw" })).toBe("health Regen Raw");
    expect(formatShinyStat({ apiName: "walk-speed" })).toBe("walk speed");
    expect(formatShinyStat(123)).toBeNull();
    expect(formatShinyStat(null)).toBeNull();
  });
});
