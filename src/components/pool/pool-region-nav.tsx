"use client";

import { useEffect, useMemo, useState } from "react";
import { UnderlineTabs } from "@/components/shared/underline-tabs";
import { regionSlug } from "@/components/pool/pool-region-utils";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

export interface PoolRegionNavItem {
  region: string;
  itemCount: number;
}

interface PoolRegionNavProps {
  regions: PoolRegionNavItem[];
  ariaLabel?: string;
  variant?: "tabs" | "sidebar";
  pool?: "loot" | "raid";
  className?: string;
}

export function PoolRegionNav({
  regions,
  ariaLabel = "Regions",
  variant = "tabs",
  pool,
  className,
}: PoolRegionNavProps) {
  const [activeRegion, setActiveRegion] = useState(() => regions[0]?.region ?? "");

  const tabs = useMemo(
    () =>
      regions.map(({ region, itemCount }) => ({
        id: regionSlug(region),
        label: (
          <>
            {region}
            <span className="ml-1 text-[10px] font-medium tabular-nums text-muted-foreground">
              {itemCount}
            </span>
          </>
        ),
      })),
    [regions]
  );

  useEffect(() => {
    if (regions.length === 0) {
      return;
    }

    const elements = regions
      .map(({ region }) => document.getElementById(regionSlug(region)))
      .filter((element): element is HTMLElement => element !== null);

    if (elements.length === 0) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length === 0) {
          return;
        }

        const nextActive = visible[0].target.id;
        setActiveRegion((current) => {
          const currentSlug = regionSlug(current);
          return currentSlug === nextActive
            ? current
            : (regions.find(({ region }) => regionSlug(region) === nextActive)?.region ?? current);
        });
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: 0 }
    );

    for (const element of elements) {
      observer.observe(element);
    }

    return () => observer.disconnect();
  }, [regions]);

  if (regions.length === 0) {
    return null;
  }

  function focusAndScrollToRegion(tabId: string) {
    const target = document.getElementById(tabId);
    if (!target) return;

    target.focus({ preventScroll: true });
    const announcementHeight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--announcement-height")
    );
    const scrollOffset = (Number.isFinite(announcementHeight) ? announcementHeight : 0) + 12;
    const top = target.getBoundingClientRect().top + window.scrollY - scrollOffset;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  function scrollToRegion(tabId: string) {
    const regionName = regions.find(({ region }) => regionSlug(region) === tabId)?.region;
    if (regionName) {
      setActiveRegion(regionName);
      trackEvent("pool_region_selected", {
        pool: pool ?? "unknown",
        region: regionName,
        source: variant,
      });
    }
    window.dispatchEvent(new CustomEvent("pool-region:navigate", { detail: { id: tabId } }));

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => focusAndScrollToRegion(tabId));
    });
  }

  if (variant === "sidebar") {
    return (
      <nav aria-label={ariaLabel} className={cn("space-y-1", className)}>
        {regions.map(({ region, itemCount }) => {
          const tabId = regionSlug(region);
          const active = regionSlug(activeRegion) === tabId;

          return (
            <button
              key={region}
              type="button"
              onClick={() => scrollToRegion(tabId)}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-border",
                active && "bg-border/70 text-primary"
              )}
            >
              <span className="min-w-0 truncate">{region}</span>
              <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                {itemCount}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        "sticky top-[var(--announcement-height)] z-20 -mx-4 mb-4 border-y border-border bg-background/95 px-4 py-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/85 xl:static",
        className
      )}
    >
      <UnderlineTabs
        tabs={tabs}
        activeTab={regionSlug(activeRegion)}
        onTabChange={scrollToRegion}
        ariaLabel={ariaLabel}
        arrowsOutside
      />
    </nav>
  );
}
