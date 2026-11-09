"use client";

import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DEFAULT_VISIBLE_COLUMNS,
  MARKET_COLUMN_DEFS,
  type MarketColumnId,
} from "@/components/marketplace/market-columns";
import { UnidIcon } from "@/components/shared/unid-icon";

export function MarketColumnSettings({
  visibleColumns,
  onVisibleColumnsChange,
}: {
  visibleColumns: MarketColumnId[];
  onVisibleColumnsChange: (columns: MarketColumnId[]) => void;
}) {
  const toggleColumn = (id: MarketColumnId) => {
    if (visibleColumns.includes(id)) {
      if (visibleColumns.length === 1) return;
      onVisibleColumnsChange(visibleColumns.filter((column) => column !== id));
      return;
    }
    onVisibleColumnsChange(
      MARKET_COLUMN_DEFS.flatMap((column) =>
        column.id === id || visibleColumns.includes(column.id) ? [column.id] : []
      )
    );
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Configure columns">
          <Settings2 className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-2">
        <div className="space-y-1">
          {MARKET_COLUMN_DEFS.map((column) => (
            <label
              key={column.id}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
            >
              <Checkbox
                checked={visibleColumns.includes(column.id)}
                onCheckedChange={() => toggleColumn(column.id)}
              />
              <span className="inline-flex items-center gap-1">
                {"unid" in column ? <UnidIcon /> : null}
                {column.label}
              </span>
            </label>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => onVisibleColumnsChange([...DEFAULT_VISIBLE_COLUMNS])}
          >
            Reset
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
