import { describe, expect, it } from "vitest";

import {
  emeraldsToUSDWithRate,
  formatCompositeEmeralds,
  formatPriceShorthand,
  formatPriceWithCurrency,
  getCompositeEmeraldBreakdown,
  getRoundedCompositeEmeraldBreakdown,
  parseCompositeEmeralds,
} from "./currency-utils";

describe("currency utilities", () => {
  it("converts emeralds to USD using the supplied rate", () => {
    expect(emeraldsToUSDWithRate(4096, 0.0001)).toBe(0.4096);
  });

  it("breaks emerald totals into composite units", () => {
    expect(getCompositeEmeraldBreakdown(266_305)).toEqual([
      { value: 1, unit: "STK" },
      { value: 1, unit: "LE" },
      { value: 1, unit: "EB" },
      { value: 1, unit: "E" },
    ]);
    expect(getCompositeEmeraldBreakdown(0)).toEqual([{ value: 0, unit: "E" }]);
  });

  it("rounds composite displays to the requested number of parts", () => {
    expect(getRoundedCompositeEmeraldBreakdown(262_144 + 4_096 + 40, 2)).toEqual([
      { value: 1, unit: "STK" },
      { value: 1, unit: "LE" },
    ]);
    expect(formatCompositeEmeralds(4_096 + 96)).toBe("1le 1eb");
  });

  it("formats prices in shorthand and selected currencies", () => {
    expect(formatPriceShorthand(4_096 + 128 + 3)).toBe("1le 2eb 3e");
    expect(formatPriceWithCurrency(4_096, "emeralds", "LE")).toBe("1.00 LE");
    expect(formatPriceWithCurrency(64, "usd", "E", { usdPerEmerald: 0.5 })).toBe("$32.00");
    expect(formatPriceWithCurrency(null, "emeralds", "E")).toBe("-");
  });

  it("parses composite emerald input with separators and aliases", () => {
    expect(parseCompositeEmeralds("1 stx 2 le, 3 eb + 4 e")).toBe(
      262_144 + 2 * 4_096 + 3 * 64 + 4
    );
    expect(parseCompositeEmeralds("1 stk")).toBe(262_144);
    expect(parseCompositeEmeralds("")).toBeNull();
    expect(parseCompositeEmeralds("2eb 1le")).toBeNull();
    expect(parseCompositeEmeralds("1le 1le")).toBeNull();
    expect(parseCompositeEmeralds("1 le and 2 eb")).toBeNull();
  });
});
