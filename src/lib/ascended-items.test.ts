import { describe, expect, it } from "vitest";

import {
  getAscendedBaseItemName,
  isAscendedItemName,
  pickOfficialItemMatch,
} from "./ascended-items";

describe("isAscendedItemName", () => {
  it("detects the Masterwork prefix", () => {
    expect(isAscendedItemName("Masterwork Idol")).toBe(true);
    expect(isAscendedItemName("masterwork idol")).toBe(true);
    expect(isAscendedItemName("  Masterwork Idol  ")).toBe(true);
  });

  it("rejects non-ascended names", () => {
    expect(isAscendedItemName("Idol")).toBe(false);
    expect(isAscendedItemName("False Idol")).toBe(false);
    expect(isAscendedItemName("Masterworker")).toBe(false);
    expect(isAscendedItemName(null)).toBe(false);
    expect(isAscendedItemName(undefined)).toBe(false);
  });
});

describe("getAscendedBaseItemName", () => {
  it("strips the Masterwork prefix", () => {
    expect(getAscendedBaseItemName("Masterwork Idol")).toBe("Idol");
    expect(getAscendedBaseItemName("Masterwork Light Cherry Bow")).toBe(
      "Light Cherry Bow"
    );
  });

  it("leaves non-ascended names untouched", () => {
    expect(getAscendedBaseItemName("Idol")).toBe("Idol");
  });
});

describe("pickOfficialItemMatch", () => {
  const baseIdol = { displayName: "Idol", internalName: "Idol" };
  const ascendedIdol = { displayName: "Idol", internalName: "Masterwork Idol" };
  const pareidolia = { displayName: "Pareidolia", internalName: "Pareidolia" };

  it("resolves an ascended item by internalName from base-name search results", () => {
    expect(
      pickOfficialItemMatch([pareidolia, baseIdol, ascendedIdol], "Masterwork Idol")
    ).toBe(ascendedIdol);
  });

  it("prefers the non-ascended entry when resolving the base name", () => {
    // Ascended variants share the base displayName; ordering must not matter.
    expect(pickOfficialItemMatch([ascendedIdol, baseIdol], "Idol")).toBe(baseIdol);
  });

  it("falls back to a displayName match when no internalName matches", () => {
    expect(pickOfficialItemMatch([ascendedIdol], "Idol")).toBe(ascendedIdol);
  });

  it("returns null when nothing matches", () => {
    expect(pickOfficialItemMatch([pareidolia], "Masterwork Idol")).toBeNull();
    expect(pickOfficialItemMatch([], "Idol")).toBeNull();
  });
});
