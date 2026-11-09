"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PoolGroupSection } from "@/components/pool/pool-group-section";
import { PoolItemsDisplay } from "@/components/pool/pool-mythic-row";
import { regionSlug } from "@/components/pool/pool-region-utils";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { getLootpoolItemPrice, type LootpoolPriceEntry, type LootpoolRegionCard } from "@/lib/pool-data";
import { cn } from "@/lib/utils";

interface LootpoolRegionCardViewProps {
  region: LootpoolRegionCard;
  prices: Record<string, LootpoolPriceEntry>;
  avgMythicValue: number | null;
  isRefreshing?: boolean;
  compact?: boolean;
  itemColumns?: "single" | "triple";
}

function isPriorityGroup(label: string) {
  const normalized = label.trim().toLowerCase();
  return normalized === "mythic" || normalized === "shiny" || normalized === "wards";
}

function getGroupItemColumns(label: string, defaultColumns: "single" | "triple") {
  return label.trim().toLowerCase() === "shiny" ? "single" : defaultColumns;
}

export const LootpoolRegionCardView = memo(function LootpoolRegionCardView({
  region,
  prices,
  avgMythicValue,
  isRefreshing = false,
  compact = false,
  itemColumns = "triple",
}: LootpoolRegionCardViewProps) {
  const [open, setOpen] = useState(true);
  const [groupResetVersion, setGroupResetVersion] = useState(0);
  const groups = useMemo(() => region.groups ?? [], [region.groups]);
  const regionId = regionSlug(region.region);
  const priceValues = useMemo(() => {
    const values: Record<string, number | null> = {};
    for (const group of groups) {
      for (const item of group.items) {
        const key = item.priceKey ?? item.name;
        values[key] = getLootpoolItemPrice(item, prices[key]);
      }
    }
    return values;
  }, [groups, prices]);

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
              "flex w-full items-start justify-between gap-3 border-b bg-card px-4 text-left transition-colors hover:bg-border sm:gap-4",
              compact ? "py-3" : "py-4",
              open ? "rounded-t-lg" : "rounded-lg"
            )}
          >
            <div className="min-w-0 flex-1 md:space-y-1.5">
              <h2 className={cn("font-semibold leading-tight", compact ? "text-base" : "text-lg")}>
                {region.region}
              </h2>
              <div className="hidden items-center gap-1.5 text-xs font-medium text-muted-foreground md:flex">
                <span>Mythic Avg:</span>
                <PriceDisplay
                  price={avgMythicValue}
                  className={cn("font-semibold text-foreground", compact && "text-sm")}
                  iconSize={compact ? 13 : 15}
                />
              </div>
            </div>
            <div className={cn("flex shrink-0 items-start gap-3", !compact && "sm:gap-4")}>
              <div className="text-right md:hidden">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Avg mythic value
                </p>
                <PriceDisplay
                  price={avgMythicValue}
                  className={cn(
                    "mt-0.5 flex flex-wrap justify-end gap-x-1 gap-y-0.5 font-semibold",
                    compact && "text-sm"
                  )}
                  iconSize={compact ? 13 : 15}
                />
              </div>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform",
                  open && "rotate-180"
                )}
                aria-hidden="true"
              />
            </div>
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
                  label={group.group}
                  itemCount={group.items.length}
                  defaultOpen={isPriorityGroup(group.group)}
                >
                  <PoolItemsDisplay
                    items={group.items}
                    prices={priceValues}
                    columns={getGroupItemColumns(group.group, itemColumns)}
                    pool="loot"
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
