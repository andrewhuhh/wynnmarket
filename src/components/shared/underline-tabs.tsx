"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SCROLL_EDGE_THRESHOLD = 1;

export interface UnderlineTabItem {
  id: string;
  label: ReactNode;
  shortLabel?: ReactNode;
}

interface UnderlineTabsProps {
  tabs: UnderlineTabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  className?: string;
  ariaLabel?: string;
  /** Place scroll arrows outside the tab strip so borders/underlines do not extend under them. */
  arrowsOutside?: boolean;
}

export function UnderlineTabs({
  tabs,
  activeTab,
  onTabChange,
  className,
  ariaLabel,
  arrowsOutside = false,
}: UnderlineTabsProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const tabRefs = useMemo(() => new Map<string, HTMLButtonElement>(), []);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }

    const { scrollLeft, clientWidth, scrollWidth } = el;
    const overflow = scrollWidth > clientWidth + SCROLL_EDGE_THRESHOLD;

    setHasOverflow(overflow);
    setCanScrollLeft(overflow && scrollLeft > SCROLL_EDGE_THRESHOLD);
    setCanScrollRight(overflow && scrollLeft + clientWidth < scrollWidth - SCROLL_EDGE_THRESHOLD);
  }, []);
  const updateScrollStateRef = useRef(updateScrollState);

  useEffect(() => {
    updateScrollStateRef.current = updateScrollState;
  }, [updateScrollState]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }

    const handleScrollStateChange = () => updateScrollStateRef.current();

    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- Scroll affordances are measured from DOM layout after the tab list renders.
    handleScrollStateChange();

    el.addEventListener("scroll", handleScrollStateChange, { passive: true });
    const resizeObserver = new ResizeObserver(handleScrollStateChange);
    resizeObserver.observe(el);

    return () => {
      el.removeEventListener("scroll", handleScrollStateChange);
      resizeObserver.disconnect();
    };
  }, [tabs]);

  useEffect(() => {
    const tab = tabRefs.get(activeTab);
    const scroller = scrollRef.current;
    if (!tab || !scroller) return;

    const tabLeft = tab.offsetLeft;
    const tabRight = tabLeft + tab.offsetWidth;
    const visibleLeft = scroller.scrollLeft;
    const visibleRight = visibleLeft + scroller.clientWidth;

    if (tabLeft < visibleLeft) {
      scroller.scrollTo({ left: tabLeft, behavior: "smooth" });
    } else if (tabRight > visibleRight) {
      scroller.scrollTo({
        left: tabRight - scroller.clientWidth,
        behavior: "smooth",
      });
    }
  }, [activeTab, tabRefs]);

  function scrollTabs(direction: "left" | "right") {
    const el = scrollRef.current;
    if (!el) {
      return;
    }

    const amount = el.clientWidth * 0.8;
    el.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  }

  const leftArrow = hasOverflow ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="shrink-0 self-center rounded-none text-muted-foreground"
      onClick={() => scrollTabs("left")}
      disabled={!canScrollLeft}
      aria-label="Scroll tabs left"
    >
      <ChevronLeft className="size-4" />
    </Button>
  ) : null;

  const rightArrow = hasOverflow ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="shrink-0 self-center rounded-none text-muted-foreground"
      onClick={() => scrollTabs("right")}
      disabled={!canScrollRight}
      aria-label="Scroll tabs right"
    >
      <ChevronRight className="size-4" />
    </Button>
  ) : null;

  const tabList = (
    <div
      ref={scrollRef}
      role="tablist"
      aria-label={ariaLabel}
      className="flex min-w-0 flex-1 flex-nowrap justify-start gap-1 overflow-x-auto scrollbar-hide"
    >
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          ref={(element) => {
            if (element) {
              tabRefs.set(tab.id, element);
            } else {
              tabRefs.delete(tab.id);
            }
          }}
          role="tab"
          aria-selected={activeTab === tab.id}
          variant="ghost"
          onClick={() => onTabChange(tab.id)}
          className={cn(
            "shrink-0 rounded-none px-4 py-2 text-sm font-medium transition-colors",
            activeTab === tab.id
              ? "border-b-2 border-primary text-primary"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {tab.shortLabel ? (
            <>
              <span className="hidden md:inline">{tab.label}</span>
              <span className="md:hidden">{tab.shortLabel}</span>
            </>
          ) : (
            tab.label
          )}
        </Button>
      ))}
    </div>
  );

  if (arrowsOutside) {
    return (
      <div className={cn("flex items-stretch", className)}>
        {leftArrow}
        <div className="flex min-w-0 flex-1 flex-col border-b border-border">{tabList}</div>
        {rightArrow}
      </div>
    );
  }

  return (
    <div className={cn("flex items-stretch border-b border-border", className)}>
      {leftArrow}
      {tabList}
      {rightArrow}
    </div>
  );
}
