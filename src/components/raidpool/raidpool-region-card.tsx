"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PoolGroupSection } from "@/components/pool/pool-group-section";
import { PoolItemsDisplay } from "@/components/pool/pool-mythic-row";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { regionSlug } from "@/components/pool/pool-region-utils";
import type { RaidpoolRegionCard } from "@/lib/pool-data";
import { cn } from "@/lib/utils";

interface RaidpoolRegionCardViewProps {
  region: RaidpoolRegionCard;
  isRefreshing?: boolean;
  compact?: boolean;
  itemColumns?: "single" | "triple";
}

function isPriorityGroup(label: string) {
  const normalized = label.trim().toLowerCase();
  return normalized === "aspects" || normalized === "aspect";
}

function getGroupItemColumns(label: string, defaultColumns: "single" | "triple") {
  return label.trim().toLowerCase() === "shiny" ? "single" : defaultColumns;
}

function formatGroupLabel(group: string) {
  return group
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const RaidpoolRegionCardView = memo(function RaidpoolRegionCardView({
  region,
  isRefreshing = false,
  compact = false,
  itemColumns = "triple",
}: RaidpoolRegionCardViewProps) {
  const [open, setOpen] = useState(true);
  const [groupResetVersion, setGroupResetVersion] = useState(0);
  const groups = useMemo(() => region.groups ?? [], [region.groups]);
  const regionId = regionSlug(region.region);

  const itemCount = useMemo(
    () => groups.reduce((total, group) => total + group.items.length, 0),
    [groups]
  );

  useEffect(() => {
    function expandIfTargeted(targetId: string) {
      if (targetId === regionId) {
        setOpen(true);
        setGroupResetVersion((current) => current + 1);
      }
    }

    function handleNavigate(event: Event) {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (detail?.id) {
        expandIfTargeted(detail.id);
      }
    }

    function handleHashChange() {
      expandIfTargeted(window.location.hash.slice(1));
    }

    handleHashChange();
    window.addEventListener("pool-region:navigate", handleNavigate);
    window.addEventListener("hashchange", handleHashChange);

    return () => {
      window.removeEventListener("pool-region:navigate", handleNavigate);
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [regionId]);

  return (
    <Card
      id={regionId}
      tabIndex={-1}
      className={cn(
        "scroll-mt-[calc(var(--announcement-height)+8rem)] gap-0 py-0 transition-opacity",
        open ? "overflow-visible" : "overflow-hidden",
        isRefreshing && "opacity-70"
      )}
    >
      <Collapsible
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) {
            setGroupResetVersion((current) => current + 1);
          }
        }}
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex w-full items-start justify-between gap-3 border-b bg-card px-4 text-left transition-colors hover:bg-border",
              compact ? "py-3" : "py-4",
              open ? "rounded-t-lg" : "rounded-lg"
            )}
          >
            <div className="min-w-0">
              <h2 className={cn("font-semibold leading-tight", compact ? "text-base" : "text-lg")}>
                {region.region}
              </h2>
            </div>
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-180"
              )}
              aria-hidden="true"
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {itemCount === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">No items in this rotation.</p>
          ) : (
            <div className="rounded-b-lg">
              {groups.map((group) => (
                <PoolGroupSection
                  key={`${group.group}-${groupResetVersion}`}
                  label={formatGroupLabel(group.group)}
                  itemCount={group.items.length}
                  defaultOpen={isPriorityGroup(group.group)}
                >
                  <PoolItemsDisplay
                    items={group.items}
                    showPrice={false}
                    columns={getGroupItemColumns(group.group, itemColumns)}
                    pool="raid"
                    region={region.region}
                  />
                </PoolGroupSection>
              ))}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
});
