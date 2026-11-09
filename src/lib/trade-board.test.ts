import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import {
  getTradeCreateAccessState,
  recalculateTradeListingRolls,
  validateAndBuildStatRolls,
} from "./trade-board";
import type { OfficialItemData } from "@/app/items/[name]/types";

// Mirrors real Wynncraft v3 API data: identification min/max are ordered by
// roll quality, so for cost stats max is the most-negative (best) value.
const officialData: OfficialItemData = {
  identifications: {
    manaRegen: { min: 5, raw: 18, max: 23 },
    raw2ndSpellCost: { min: -18, raw: -60, max: -78 },
    healthRegen: { min: -195, raw: -150, max: -105 },
  },
};

describe("validateAndBuildStatRolls", () => {
  it("computes roll percent for positive stats", () => {
    const result = validateAndBuildStatRolls(officialData, { manaRegen: "22" }, false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rolls[0].rollPercent).toBeCloseTo(94.44, 1);
  });

  it("treats more-negative spell cost rolls as better, not worse", () => {
    const result = validateAndBuildStatRolls(
      officialData,
      { raw2ndSpellCost: "-76" },
      false
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rolls[0].rollPercent).toBeCloseTo(96.67, 1);
  });

  it("treats less-negative penalty rolls as better", () => {
    const result = validateAndBuildStatRolls(officialData, { healthRegen: "-133" }, false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rolls[0].rollPercent).toBeCloseTo(68.89, 1);
  });

  it("rejects values outside the numeric range", () => {
    const result = validateAndBuildStatRolls(
      officialData,
      { raw2ndSpellCost: "-90" },
      false
    );
    expect(result.ok).toBe(false);
  });

  it("recalculates stored rolls after an item's ranges change", () => {
    const result = recalculateTradeListingRolls(
      [
        {
          apiName: "healthRegen",
          displayName: "Health Regen",
          value: -133,
          rollPercent: 100,
          unit: "PERCENT",
        },
      ],
      {
        identifications: {
          healthRegen: { min: -195, raw: -150, max: -105 },
        },
      }
    );

    expect(result?.statRolls?.[0].rollPercent).toBeCloseTo(68.89, 1);
    expect(result?.overallRoll).toBeCloseTo(68.89, 1);
  });

  it("does not claim an overall roll when stats are omitted", () => {
    const result = validateAndBuildStatRolls(officialData, { manaRegen: "22" }, false);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.overallRoll).toBeNull();
  });
});

describe("getTradeCreateAccessState", () => {
  it.each([
    ["loading", false, "loading"],
    ["signed-out", false, "signed_out"],
    ["signed-in", false, "connection_required"],
    ["signed-in", true, "ready"],
  ] as const)("maps %s with connection=%s to %s", (authStatus, hasConnection, expected) => {
    expect(getTradeCreateAccessState(authStatus, hasConnection)).toBe(expected);
  });
});
