export const FALLBACK_EMERALDS_PER_SILVERBULL_SHARE = 114_688;
// Cheapest Wynncraft store purchase level works out to $1.20 per share.
export const USD_PER_SILVERBULL_SHARE = 1.2;
export const FALLBACK_USD_PER_EMERALD =
  USD_PER_SILVERBULL_SHARE / FALLBACK_EMERALDS_PER_SILVERBULL_SHARE;

export function usdPerEmeraldFromSharePrice(emeraldsPerShare: number): number {
  return USD_PER_SILVERBULL_SHARE / emeraldsPerShare;
}
