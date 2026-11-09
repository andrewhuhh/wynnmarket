import type { ReactNode } from "react";
import type { MarketplaceView } from "./use-marketplace-view";
import { SortableHeader, type SortColumn } from "@/components/shared/sortable-header";
import {
  MARKET_COLUMN_DEFS,
  getMarketGridStyle,
  type MarketColumnId,
} from "@/components/marketplace/market-columns";
import { UnidIcon } from "@/components/shared/unid-icon";

const SORT_COLUMNS: Record<MarketColumnId, SortColumn> = {
  unidAvg: "price",
  unidMin: "unidMin",
  fairPrice: "avgPrice",
  quantity: "quantity",
};

function UnidLabel({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1"><UnidIcon />{children}</span>;
}

export function MarketplaceListingsHeader({ view }: { view: MarketplaceView }) {
  const newlyListed = view.activeTab === "newly-listed";
  const columns = newlyListed
    ? (["unidAvg", "fairPrice", "quantity"] as MarketColumnId[])
    : view.visibleColumns;

  return (
    <div
      className="sticky top-[var(--announcement-height)] z-10 grid gap-4 border-b border-border bg-background px-4 py-2 md:pt-6"
      style={getMarketGridStyle(columns.length)}
    >
      <SortableHeader
        column="name"
        label="Name"
        currentSort={view.sortColumn}
        currentDirection={view.sortDirection}
        onSort={view.handleSort}
        className="justify-start"
      />
      {newlyListed ? (
        <>
          <SortableHeader
            column="price"
            label="Listing Price"
            currentSort={view.sortColumn}
            currentDirection={view.sortDirection}
            onSort={view.handleSort}
            className="justify-end"
          />
          <div className="flex justify-end text-xs font-semibold uppercase text-muted-foreground">
            Listed
          </div>
          <div className="flex justify-end text-xs font-semibold uppercase text-muted-foreground">
            Roll %
          </div>
        </>
      ) : (
        MARKET_COLUMN_DEFS.filter((column) => columns.includes(column.id)).map((column) => (
          <SortableHeader
            key={column.id}
            column={SORT_COLUMNS[column.id]}
            label={
              "unid" in column ? <UnidLabel>{column.label}</UnidLabel> : column.label
            }
            currentSort={view.sortColumn}
            currentDirection={view.sortDirection}
            onSort={view.handleSort}
            className="justify-end"
          />
        ))
      )}
    </div>
  );
}
