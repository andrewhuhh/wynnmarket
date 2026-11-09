"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AppNavigation } from "@/components/layout/app-navigation";
import { ToolsList } from "@/components/layout/tools-list";
import { AppCommandDialog } from "@/components/layout/app-command-dialog";
import { AppMenu } from "@/components/layout/app-menu";
import { CurrencyToggleIcon } from "@/components/layout/currency-toggle";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

type SidebarMode = "expanded" | "collapsed";

const SIDEBAR_MODE_STORAGE_KEY = "wynnmarket:sidebar-mode";

function readStoredMode(): SidebarMode {
  if (typeof window === "undefined") {
    return "collapsed";
  }

  const stored = window.localStorage.getItem(SIDEBAR_MODE_STORAGE_KEY);
  if (stored === "hover") {
    return "expanded";
  }

  return stored === "expanded" || stored === "collapsed" ? stored : "collapsed";
}

export function AppRail() {
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("collapsed");
  const hasLoadedSidebarModeRef = useRef(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandOpenSource, setCommandOpenSource] = useState("unknown");

  useEffect(() => {
    document.documentElement.dataset.sidebarMode = sidebarMode;
    if (hasLoadedSidebarModeRef.current) {
      window.localStorage.setItem(SIDEBAR_MODE_STORAGE_KEY, sidebarMode);
    }

    return () => {
      delete document.documentElement.dataset.sidebarMode;
    };
  }, [sidebarMode]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      hasLoadedSidebarModeRef.current = true;
      setSidebarMode(readStoredMode());
    });

    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }

      const tagName = target.tagName.toLowerCase();
      return (
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target.isContentEditable ||
        target.closest('[contenteditable="true"], [role="textbox"]') !== null
      );
    };

    const handleShortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key.length !== 1) {
        return;
      }

      const target = document.querySelector<HTMLElement>(`[data-rail-shortcut="${key}"]`);
      if (!target) {
        return;
      }

      event.preventDefault();
      target.click();
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const isExpanded = sidebarMode === "expanded";
  const railHoverEnabled = false;
  const showRailTooltips = sidebarMode === "collapsed";
  const controlLabel =
    sidebarMode === "expanded"
      ? "Sidebar expanded"
      : "Sidebar collapsed";
  const closeHoverRail = useCallback(() => {
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement) {
      activeElement.blur();
    }
  }, []);

  const toggleSidebarMode = () => {
    setSidebarMode((mode) => (mode === "expanded" ? "collapsed" : "expanded"));
  };

  const setCommandOpenWithSource = useCallback((open: boolean, source = "unknown") => {
    if (open) {
      setCommandOpenSource(source);
      trackEvent("command_menu_opened", { source }, { createPersonProfile: true });
    }
    setCommandOpen(open);
  }, []);

  return (
    <>
      <aside
        className={cn(
          "group/app-rail fixed left-0 top-[var(--announcement-height)] z-40 hidden h-[calc(100dvh-var(--announcement-height))] w-12 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar px-2 py-3 text-sidebar-foreground shadow-none transition-[width] duration-200 ease-out xl:flex",
          isExpanded && "w-56"
        )}
        aria-label="Primary"
        data-app-rail
        data-sidebar-mode={sidebarMode}
      >
        <div className="flex flex-col items-stretch gap-1">
          <Tooltip
            key={showRailTooltips ? "search-tooltip-enabled" : "search-tooltip-disabled"}
            open={showRailTooltips ? undefined : false}
          >
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Open command search"
                className={cn(
                  "h-8 w-8 max-w-full justify-start gap-2 overflow-hidden rounded-md px-0 text-sm text-muted-foreground transition-[background-color,color,width] duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50",
                  isExpanded && "w-full",
                  railHoverEnabled && "group-hover/app-rail:w-full group-focus-within/app-rail:w-full"
                )}
                onClick={() => {
                  closeHoverRail();
                  setCommandOpenWithSource(true, "rail_button");
                }}
              >
                <span className="flex size-8 shrink-0 items-center justify-center">
                  <Image
                    src="/category-icons/search.png"
                    alt=""
                    width={20}
                    height={20}
                    className="size-5 object-contain [image-rendering:pixelated]"
                    aria-hidden="true"
                  />
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "min-w-0 flex-1 truncate text-left opacity-0 transition-opacity duration-150",
                    isExpanded && "opacity-100",
                    railHoverEnabled && "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
                  )}
                >
                  Search
                </span>
                <kbd
                  className={cn(
                    "mr-2 hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground opacity-0",
                    isExpanded && "inline-block opacity-100",
                    railHoverEnabled &&
                      "group-hover/app-rail:inline-block group-hover/app-rail:opacity-100 group-focus-within/app-rail:inline-block group-focus-within/app-rail:opacity-100"
                  )}
                >
                  Ctrl K
                </kbd>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10} className="flex items-center gap-3">
              <span>Search</span>
              <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                Ctrl K
              </kbd>
            </TooltipContent>
          </Tooltip>
          <AppNavigation
            showTitle={false}
            variant="rail"
            itemGroup="main"
            railExpanded={isExpanded}
            railHoverEnabled={railHoverEnabled}
            railTooltips={showRailTooltips}
            onActionStart={closeHoverRail}
          />
        </div>

        <div className="my-2 h-px bg-sidebar-border" />

        <AppNavigation
          showTitle={false}
          variant="rail"
          itemGroup="pools"
          railExpanded={isExpanded}
          railHoverEnabled={railHoverEnabled}
          railTooltips={showRailTooltips}
          onActionStart={closeHoverRail}
        />

        <div className="my-2 h-px bg-sidebar-border" />

        <ToolsList
          compact
          className="flex flex-col items-stretch gap-1 space-y-0"
          railExpanded={isExpanded}
          railHoverEnabled={railHoverEnabled}
          railTooltips={showRailTooltips}
          onActionStart={closeHoverRail}
        />
        <CurrencyToggleIcon
          contentSide="bottom"
          triggerText="Currency"
          railExpanded={isExpanded}
          railHoverEnabled={railHoverEnabled}
        />

        <div className="mt-auto flex flex-col items-stretch gap-1">
          <Suspense fallback={null}>
            <AppMenu
              triggerShortcut="A"
              contentSide="top"
              contentAlign="start"
              railExpanded={isExpanded}
              railHoverEnabled={railHoverEnabled}
            />
          </Suspense>
          <button
            type="button"
            aria-label={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
            title={controlLabel}
            className="flex h-8 w-8 max-w-full items-center justify-center overflow-hidden rounded-md px-0 text-sm text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
            onClick={toggleSidebarMode}
          >
            <span className="flex size-8 shrink-0 items-center justify-center">
              {isExpanded ? (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              )}
            </span>
          </button>
        </div>
      </aside>
      <AppCommandDialog
        open={commandOpen}
        openSource={commandOpenSource}
        onOpenChange={setCommandOpenWithSource}
      />
    </>
  );
}
