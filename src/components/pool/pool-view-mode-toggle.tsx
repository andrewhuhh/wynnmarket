"use client";

import { Grid2X2, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PoolViewMode = "list" | "grid";

interface PoolViewModeToggleProps {
  value: PoolViewMode;
  onChange: (value: PoolViewMode) => void;
  className?: string;
}

export function PoolViewModeToggle({
  value,
  onChange,
  className,
}: PoolViewModeToggleProps) {
  return (
    <div
      className={cn(
        "inline-flex items-center rounded-md border border-border bg-card p-1",
        className
      )}
      aria-label="Pool item view"
    >
      <Button
        type="button"
        variant={value === "list" ? "secondary" : "ghost"}
        size="icon-sm"
        onClick={() => onChange("list")}
        aria-label="List view"
        aria-pressed={value === "list"}
        title="List view"
      >
        <List className="size-4" />
      </Button>
      <Button
        type="button"
        variant={value === "grid" ? "secondary" : "ghost"}
        size="icon-sm"
        onClick={() => onChange("grid")}
        aria-label="Grid view"
        aria-pressed={value === "grid"}
        title="Grid view"
      >
        <Grid2X2 className="size-4" />
      </Button>
    </div>
  );
}
