export const MARKET_COLUMN_DEFS = [
  { id: "unidAvg", label: "Unid Avg", unid: true },
  { id: "unidMin", label: "Min Unid", unid: true },
  { id: "fairPrice", label: "Fair Price" },
  { id: "quantity", label: "List/Quant" },
] as const;

export type MarketColumnId = (typeof MARKET_COLUMN_DEFS)[number]["id"];

export const DEFAULT_VISIBLE_COLUMNS: MarketColumnId[] = [
  "unidAvg",
  "unidMin",
  "fairPrice",
  "quantity",
];

export function getMarketGridStyle(visibleCount: number) {
  return {
    gridTemplateColumns: `1fr ${Array.from(
      { length: visibleCount },
      () => "minmax(100px,auto)"
    ).join(" ")}`.trim(),
    minWidth: `${360 + 100 * visibleCount}px`,
  };
}
