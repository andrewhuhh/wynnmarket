"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface PoolGroupSectionProps {
  label: string;
  itemCount: number;
  defaultOpen?: boolean;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}

export function PoolGroupSection({
  label,
  itemCount,
  defaultOpen = true,
  className,
  contentClassName,
  children,
}: PoolGroupSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className={className}>
      <CollapsibleTrigger className="block w-full p-1 text-left">
        <div
          className={cn(
            "flex w-full items-center justify-between bg-muted/80 px-4 py-2 transition-colors hover:bg-muted/90",
            open ? "rounded-t-md" : "rounded-md"
          )}
        >
          <span className="text-xs font-semibold uppercase tracking-wide text-foreground/90">
            {label}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <span className="text-[10px] font-medium tabular-nums">
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </span>
            <ChevronDown
              className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")}
              aria-hidden="true"
            />
          </span>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent className={contentClassName}>{children}</CollapsibleContent>
    </Collapsible>
  );
}
