export const PRICE_FILTER_TARGETS = {
  fair: { label: "Fair Price", description: "30-day fair price" },
  unid_min: { label: "Min Unid", description: "Lowest current unidentified listing" },
} as const;

export type PriceFilterTarget = keyof typeof PRICE_FILTER_TARGETS;

export const DEFAULT_PRICE_FILTER_TARGET: PriceFilterTarget = "fair";

export function parsePriceFilterTarget(
  value: string | null | undefined
): PriceFilterTarget {
  return value && value in PRICE_FILTER_TARGETS
    ? (value as PriceFilterTarget)
    : DEFAULT_PRICE_FILTER_TARGET;
}
