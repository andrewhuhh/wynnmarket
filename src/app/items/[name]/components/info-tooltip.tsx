"use client";

import { useSyncExternalStore } from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const infoTriggerClassName =
  "inline-flex size-4 items-center justify-center text-muted-foreground transition-colors hover:text-foreground";

const coarsePointerQuery = "(hover: none) and (pointer: coarse)";

function subscribeToCoarsePointer(callback: () => void) {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const mediaQuery = window.matchMedia(coarsePointerQuery);
  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener("change", callback);
    return () => mediaQuery.removeEventListener("change", callback);
  }

  mediaQuery.addListener(callback);
  return () => mediaQuery.removeListener(callback);
}

function getCoarsePointerSnapshot() {
  return typeof window !== "undefined" && window.matchMedia(coarsePointerQuery).matches;
}

function getServerCoarsePointerSnapshot() {
  return false;
}

const useIsCoarsePointer = () =>
  useSyncExternalStore(
    subscribeToCoarsePointer,
    getCoarsePointerSnapshot,
    getServerCoarsePointerSnapshot
  );

interface InfoTooltipProps {
  label: string;
  content: React.ReactNode;
  contentClassName?: string;
  sideOffset?: number;
}

export const InfoTooltip = ({
  label,
  content,
  contentClassName,
  sideOffset = 4,
}: InfoTooltipProps) => {
  const isCoarsePointer = useIsCoarsePointer();
  const trigger = (
    <button type="button" aria-label={`${label} info`} className={infoTriggerClassName}>
      <Info className="size-4" />
    </button>
  );

  if (isCoarsePointer) {
    return (
      <Popover>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          sideOffset={sideOffset}
          className={cn("w-auto max-w-sm text-pretty p-2.5 text-xs", contentClassName)}
        >
          {content}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent sideOffset={sideOffset} className={contentClassName}>
        {content}
      </TooltipContent>
    </Tooltip>
  );
};
