"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react";

export type SortColumn =
  | "name"
  | "quantity"
  | "price"
  | "avgPrice"
  | "unidMin"
  | "value"
  | "stats"
  | "roll"
  | "status"
  | "avgPercent"
  | "qty"
  | "time";
export type SortDirection = "asc" | "desc" | null;

interface SortableHeaderProps {
  column: SortColumn;
  label: ReactNode;
  currentSort: SortColumn | null;
  currentDirection: SortDirection;
  onSort: (column: SortColumn) => void;
  className?: string;
}

export function SortableHeader({
  column,
  label,
  currentSort,
  currentDirection,
  onSort,
  className,
}: SortableHeaderProps) {
  const isActive = currentSort === column;
  const isAsc = isActive && currentDirection === "asc";
  const isDesc = isActive && currentDirection === "desc";

  return (
    <Button
      variant="ghost"
      size="column"
      onClick={() => onSort(column)}
      className={cn(
        "h-auto flex items-center gap-1.5 px-0 py-0 text-xs font-semibold uppercase text-muted-foreground transition-colors hover:text-foreground",
        isActive && "text-foreground",
        className
      )}
    >
      <span>{label}</span>
      {isAsc ? (
        <ArrowUp className="size-3" />
      ) : isDesc ? (
        <ArrowDown className="size-3" />
      ) : (
        <ArrowUpDown className="size-3 opacity-50" />
      )}
    </Button>
  );
}
