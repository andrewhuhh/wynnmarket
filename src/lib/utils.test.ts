import { describe, expect, it } from "vitest";

import {
  filterShadowTierZeroItems,
  formatItemDisplayName,
  getItemImageUrl,
  normalizeItemNameInput,
  parseItemDisplayName,
  timeAgo,
} from "./utils";

describe("item name helpers", () => {
  it("uses Wynnventory's CDN for item icons", () => {
    expect(getItemImageUrl({ format: "webp", value: "helmet" })).toBe(
      "https://wynnventory.com/cdn/icons/helmet.webp"
    );
  });

  it("uses the local fallback for mount icons unavailable on the CDN", () => {
    expect(
      getItemImageUrl(
        { format: "webp", value: "mount.azrosewyvern" },
        "AzRoseWyvern",
        "MountItem"
      )
    ).toBeNull();
  });

  it("formats display names with roman tier suffixes", () => {
    expect(formatItemDisplayName("Powder", 4)).toBe("Powder IV");
    expect(formatItemDisplayName("Powder", 0)).toBe("Powder");
    expect(formatItemDisplayName("Powder", null)).toBe("Powder");
    expect(formatItemDisplayName("Powder", 12)).toBe("Powder 12");
  });

  it("normalizes Turkish dotted and dotless i characters", () => {
    expect(normalizeItemNameInput("Pıercıng İtem")).toBe("Piercing Item");
  });

  it("parses roman tier suffixes from display names", () => {
    expect(parseItemDisplayName("Thunder Powder VII")).toEqual({
      name: "Thunder Powder",
      tier: 7,
    });
    expect(parseItemDisplayName("Pıercıng İtem II")).toEqual({
      name: "Piercing Item",
      tier: 2,
    });
    expect(parseItemDisplayName("Thunder Powder 7")).toEqual({
      name: "Thunder Powder 7",
      tier: null,
    });
  });

  it("filters tier-zero shadow entries only when positive tiers exist", () => {
    const items = [
      { name: "Thunder Powder", tier: 0, id: "shadow" },
      { name: " thunder powder ", tier: 3, id: "real" },
      { name: "Earth Powder", tier: 0, id: "only-zero" },
      { name: "Rune", tier: null, id: "null-tier" },
    ];

    expect(filterShadowTierZeroItems(items)).toEqual([
      { name: " thunder powder ", tier: 3, id: "real" },
      { name: "Earth Powder", tier: 0, id: "only-zero" },
      { name: "Rune", tier: null, id: "null-tier" },
    ]);
  });
});

describe("timeAgo", () => {
  const timestampAgo = (milliseconds: number) =>
    new Date(Date.now() - milliseconds).toISOString();

  it.each([
    [0, "just now"],
    [5 * 60_000, "5m ago"],
    [90 * 60_000, "1h ago"],
    [18 * 3_600_000, "18h ago"],
    [27 * 3_600_000, "27h ago"],
    [47 * 3_600_000, "47h ago"],
    [49 * 3_600_000, "2d ago"],
    [3 * 86_400_000, "3d ago"],
  ])("formats %i milliseconds ago as %s", (milliseconds, expected) => {
    expect(timeAgo(timestampAgo(milliseconds))).toBe(expected);
  });
});
