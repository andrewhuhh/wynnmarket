"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/use-media-query";

interface MobileFiltersTriggerProps {
  active?: boolean;
  children: ReactNode;
}

/**
 * Mobile-only floating button (bottom-right, above the global auth/currency controls) that
 * opens the existing filter UI in a drawer. Rendered only on the home page —
 * filters in the desktop sidebar handle the xl+ breakpoint.
 */
export function MobileFiltersTrigger({ active, children }: MobileFiltersTriggerProps) {
  const [open, setOpen] = useState(false);
  const isTablet = useMediaQuery("(min-width: 768px)");

  return (
    <Drawer open={open} onOpenChange={setOpen} direction={isTablet ? "right" : "bottom"}>
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label={active ? "Open filters (filters active)" : "Open filters"}
          className={cn(
            "fixed bottom-[var(--mobile-filter-action-bottom)] right-4 z-50 size-9 border shadow xl:hidden",
            active && "border-primary text-primary"
          )}
        >
          <SlidersHorizontal className="size-4" />
          {active && (
            <span
              className="absolute right-1 top-1 size-2 rounded-full bg-primary"
              aria-hidden="true"
            />
          )}
        </Button>
      </DrawerTrigger>
      <DrawerContent className={cn(isTablet && "w-[360px] max-w-[calc(100vw-2rem)]")}>
        <DrawerHeader className="text-left">
          <DrawerTitle>Filters</DrawerTitle>
          <DrawerDescription>
            Narrow listings by rarity, price, level, or player.
          </DrawerDescription>
        </DrawerHeader>
        <div
          className={cn(
            "overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]",
            isTablet ? "min-h-0 flex-1" : "max-h-[75vh]"
          )}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
