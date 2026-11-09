"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getNextWeek,
  getPreviousWeek,
  type WeekReference,
} from "@/lib/pool-week";

interface PoolWeekControlsProps {
  weekLabel: string | null;
  isRefreshing: boolean;
  displayedWeekRef: WeekReference | null;
  isCurrentView: boolean;
  selectedWeekRef: WeekReference | null;
  onGoToWeek: (reference: WeekReference) => void;
  onGoToCurrent: () => void;
  onPrefetchWeek: (reference: WeekReference) => void;
}

export function PoolWeekControls({
  weekLabel,
  isRefreshing,
  displayedWeekRef,
  isCurrentView,
  selectedWeekRef,
  onGoToWeek,
  onGoToCurrent,
  onPrefetchWeek,
}: PoolWeekControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => displayedWeekRef && onGoToWeek(getPreviousWeek(displayedWeekRef))}
        onMouseEnter={() => displayedWeekRef && onPrefetchWeek(getPreviousWeek(displayedWeekRef))}
        onFocus={() => displayedWeekRef && onPrefetchWeek(getPreviousWeek(displayedWeekRef))}
        disabled={!displayedWeekRef}
        aria-label="View previous week"
      >
        <ChevronLeft className="size-3" />
      </Button>
      {weekLabel ? (
        <p className="text-sm text-muted-foreground tabular-nums">
          {weekLabel}
          {isRefreshing ? " · Updating…" : null}
        </p>
      ) : (
        <Skeleton className="h-4 w-28" />
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => displayedWeekRef && onGoToWeek(getNextWeek(displayedWeekRef))}
        onMouseEnter={() => displayedWeekRef && onPrefetchWeek(getNextWeek(displayedWeekRef))}
        onFocus={() => displayedWeekRef && onPrefetchWeek(getNextWeek(displayedWeekRef))}
        disabled={!displayedWeekRef || isCurrentView}
        aria-label="View next week"
      >
        <ChevronRight className="size-3" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onGoToCurrent}
        disabled={selectedWeekRef === null}
      >
        Current
      </Button>
    </div>
  );
}
