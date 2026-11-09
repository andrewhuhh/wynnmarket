import { describe, expect, it } from "vitest";

import {
  FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
  FALLBACK_USD_PER_EMERALD,
  USD_PER_SILVERBULL_SHARE,
  usdPerEmeraldFromSharePrice,
} from "./silverbull-rates";

describe("silverbull rates", () => {
  it("values one share at $1.20 regardless of the market share price", () => {
    const emeraldsPerShare = 90_000;
    const usdPerEmerald = usdPerEmeraldFromSharePrice(emeraldsPerShare);
    expect(usdPerEmerald * emeraldsPerShare).toBeCloseTo(USD_PER_SILVERBULL_SHARE, 10);
  });

  it("prices an item worth 16 shares at $19.20", () => {
    const emeraldsPerShare = 114_688;
    const itemEmeralds = 16 * emeraldsPerShare;
    expect(itemEmeralds * usdPerEmeraldFromSharePrice(emeraldsPerShare)).toBeCloseTo(19.2, 10);
  });

  it("derives the fallback rate from the same $1.20 anchor", () => {
    expect(FALLBACK_USD_PER_EMERALD).toBeCloseTo(
      USD_PER_SILVERBULL_SHARE / FALLBACK_EMERALDS_PER_SILVERBULL_SHARE,
      15
    );
  });
});
