import { describe, expect, it } from "vitest";

import { getCategoryFallback } from "./item-icon";

describe("item icon category fallbacks", () => {
  it("uses local category assets when an item icon is unavailable", () => {
    expect(getCategoryFallback("mount", "EkRune")).toBe("/category-icons/mounts.png");
    expect(getCategoryFallback("emerald-pouch", "Emerald Pouch I")).toBe(
      "/category-icons/emerald-pouch.svg"
    );
    expect(getCategoryFallback("tome", "Syndicate's Tome of Care I")).toBe(
      "/category-icons/tome.svg"
    );
  });

  it("uses exact denomination assets for currency", () => {
    expect(getCategoryFallback("currency", "Emerald")).toBe("/emerald/emerald.png");
    expect(getCategoryFallback("currency", "Emerald Block")).toBe("/emerald/block.png");
    expect(getCategoryFallback("currency", "Liquid Emerald")).toBe("/emerald/liquid.png");
  });
});
