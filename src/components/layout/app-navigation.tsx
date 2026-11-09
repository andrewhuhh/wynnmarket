"use client";

import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";
import { trackEvent } from "@/lib/analytics";
import { prefetchJson } from "@/lib/client-cache";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const APP_NAV_TOTAL = 4;
export const APP_NAV_BASE_TOTAL = 3;

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  group: "main" | "pools";
  isActive: (pathname: string) => boolean;
  onPrefetch?: () => void;
  hideOnMobile?: boolean;
  shortcut?: string;
  beta?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Market",
    icon: (
      <Image
        src="/category-icons/market.png"
        alt=""
        width={20}
        height={20}
        className="size-5 object-contain [image-rendering:pixelated]"
        aria-hidden="true"
      />
    ),
    group: "main",
    isActive: (pathname) => pathname === "/",
    shortcut: "M",
  },
  {
    href: "/trade",
    label: "Trade Board",
    icon: (
      <Image
        src="/category-icons/emerald_search.png"
        alt=""
        width={20}
        height={20}
        className="size-5 object-contain [image-rendering:pixelated]"
        aria-hidden="true"
      />
    ),
    group: "main",
    isActive: (pathname) => pathname.startsWith("/trade"),
    shortcut: "T",
  },
  {
    href: "/lootpools",
    label: "Loot Run Pools",
    icon: (
      <Image
        src="/category-icons/lootrun.png"
        alt=""
        width={20}
        height={20}
        className="size-5 object-contain [image-rendering:pixelated]"
        aria-hidden="true"
      />
    ),
    group: "pools",
    isActive: (pathname) => pathname.startsWith("/lootpools"),
    shortcut: "L",
    onPrefetch: () => {
      prefetchJson("/api/lootpool", {
        cacheKey: "lootpool:weekly",
        maxAgeMs: 5 * 60 * 1000,
      });
      prefetchJson("/api/lootpool/prices", {
        cacheKey: "lootpool:prices:weekly",
        maxAgeMs: 5 * 60 * 1000,
      });
    },
  },
  {
    href: "/raidpools",
    label: "Raid Pools",
    icon: (
      <Image
        src="/category-icons/raid.webp"
        alt=""
        width={20}
        height={20}
        className="size-5 object-contain [image-rendering:pixelated]"
        aria-hidden="true"
      />
    ),
    group: "pools",
    isActive: (pathname) => pathname.startsWith("/raidpools"),
    shortcut: "R",
    onPrefetch: () =>
      prefetchJson("/api/raidpool", {
        cacheKey: "raidpool:weekly",
        maxAgeMs: 5 * 60 * 1000,
      }),
  },
];

interface AppNavigationProps {
  onActionStart?: () => void;
  className?: string;
  showTitle?: boolean;
  showMobileHiddenItems?: boolean;
  stackedOnDesktop?: boolean;
  variant?: "default" | "rail";
  itemGroup?: NavItem["group"];
  railExpanded?: boolean;
  railHoverEnabled?: boolean;
  railTooltips?: boolean;
}

export function AppNavigation({
  onActionStart,
  className,
  showTitle = true,
  showMobileHiddenItems = false,
  stackedOnDesktop = false,
  variant = "default",
  itemGroup,
  railExpanded = false,
  railHoverEnabled = false,
  railTooltips = false,
}: AppNavigationProps) {
  const pathname = usePathname();
  const isRail = variant === "rail";
  const items = itemGroup
    ? NAV_ITEMS.filter((item) => item.group === itemGroup)
    : NAV_ITEMS;

  return (
    <nav className={cn(isRail ? "w-full" : "space-y-3", className)} aria-label="Site navigation">
      {showTitle ? (
        <div className="hidden text-sm font-semibold text-muted-foreground xl:block">Navigate</div>
      ) : null}
      <div
        className={cn(
          isRail
            ? "flex flex-col items-stretch gap-1"
            : "flex flex-nowrap gap-2 overflow-x-auto scrollbar-hide",
          stackedOnDesktop && !isRail && "xl:flex-col xl:space-y-1 xl:gap-0"
        )}
      >
        {items.map((item) => {
          const active = item.isActive(pathname);
          const href = item.href;
          const link = (
            <Link
              key={item.href}
              href={href}
              aria-current={active ? "page" : undefined}
              aria-label={isRail ? item.label : undefined}
              data-rail-shortcut={isRail ? item.shortcut?.toLowerCase() : undefined}
              className={cn(
                isRail
                  ? "flex h-8 w-8 max-w-full shrink-0 items-center gap-2 overflow-hidden rounded-md px-0 text-sm text-muted-foreground transition-[background-color,color,width] duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
                  : buttonVariants({ variant: active ? "default" : "outline" }),
                isRail && railExpanded && "w-full",
                isRail && railHoverEnabled && "group-hover/app-rail:w-full group-focus-within/app-rail:w-full",
                !isRail && "shrink-0 whitespace-nowrap",
                stackedOnDesktop && !isRail && "xl:w-full xl:justify-start",
                item.hideOnMobile && !showMobileHiddenItems && "hidden xl:inline-flex",
                active &&
                  (isRail
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "border-primary bg-primary text-primary-foreground")
              )}
              onClick={() => {
                trackEvent("navigation_clicked", {
                  destination: item.href,
                  label: item.label,
                  source: "app_navigation",
                  beta: item.beta ?? false,
                });
                onActionStart?.();
              }}
              onMouseEnter={() => item.onPrefetch?.()}
              onFocus={() => item.onPrefetch?.()}
            >
              <span
                className={cn(
                  "flex shrink-0 items-center justify-center",
                  isRail ? "size-8" : "size-4"
                )}
              >
                {item.icon}
              </span>
              <span
                aria-hidden={isRail ? "true" : undefined}
                className={cn(
                  isRail
                    ? cn(
                        "min-w-0 truncate opacity-0 transition-opacity duration-150",
                        railExpanded && "opacity-100",
                        railHoverEnabled && "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
                      )
                    : undefined
                )}
              >
                {item.label}
              </span>
              {item.beta ? (
                <span
                  className={cn(
                    "rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none text-primary",
                    isRail &&
                      cn(
                        "mr-2 opacity-0 transition-opacity duration-150",
                        railExpanded && "opacity-100",
                        railHoverEnabled &&
                          "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
                      )
                  )}
                >
                  Beta
                </span>
              ) : null}
            </Link>
          );

          if (!isRail || !railTooltips) {
            return link;
          }

          return (
            <Tooltip key={item.href}>
              <TooltipTrigger asChild>{link}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={10} className="flex items-center gap-3">
                <span>{item.label}</span>
                {item.shortcut ? (
                  <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {item.shortcut}
                  </kbd>
                ) : null}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </nav>
  );
}
