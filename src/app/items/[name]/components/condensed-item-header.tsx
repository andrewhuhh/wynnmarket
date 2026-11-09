"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { cn, getRarityBorderClass, getRarityTextClass } from "@/lib/utils";
import { ItemIcon } from "@/components/item/item-icon";
import { PAGE_SHELL_CLASS_NAME } from "@/components/layout/page-shell";
import { trackEvent } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import { UnidIcon } from "@/components/shared/unid-icon";

function getStickyTopOffset() {
  const value = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue("--announcement-height")
    .trim();
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const CONDENSED_HEADER_TRIGGER_LEAD_PX = 72;

export function useCondensedHeaderVisibility(priceSectionRef: React.RefObject<HTMLElement | null>) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    let animationFrame = 0;

    const updateVisibility = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        const priceSection = priceSectionRef.current;
        if (!priceSection) {
          setIsVisible(false);
          return;
        }

        setIsVisible(
          priceSection.getBoundingClientRect().bottom <=
            getStickyTopOffset() + CONDENSED_HEADER_TRIGGER_LEAD_PX
        );
      });
    };

    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("resize", updateVisibility);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("resize", updateVisibility);
    };
  }, [priceSectionRef]);

  return isVisible;
}

export function CondensedItemHeader({
  itemName,
  imageUrl,
  metaText,
  metaRarity,
  isNew,
  backHref,
  latestAvg80,
  latestSecondaryPrice,
  avg80DiffPercent,
  secondaryPriceLabel,
  secondaryDiffPercent,
  statsRangeLabel,
  isHistoryLoading,
  isListingsLoading,
  visible,
}: {
  itemName: string;
  imageUrl: string | null;
  metaText: string | null;
  metaRarity: string | null;
  isNew: boolean;
  backHref: string;
  latestAvg80: number | null;
  latestSecondaryPrice: number | null;
  avg80DiffPercent: number | null;
  secondaryPriceLabel: string;
  secondaryDiffPercent: number | null;
  statsRangeLabel: string;
  isHistoryLoading: boolean;
  isListingsLoading: boolean;
  visible: boolean;
}) {
  const priceItems = [
    {
      label: "Daily Avg",
      price: latestAvg80,
      diff: avg80DiffPercent,
      loading: isHistoryLoading && latestAvg80 === null,
      priceClassName: "",
    },
    {
      label: secondaryPriceLabel,
      price: latestSecondaryPrice,
      diff: secondaryDiffPercent,
      loading: (isHistoryLoading || isListingsLoading) && latestSecondaryPrice === null,
      priceClassName: "text-price-primary",
    },
  ];

  return (
    <div
      className={cn(
        "fixed inset-x-0 top-[var(--announcement-height)] z-30 border-b border-border/70 bg-background/95 shadow-[0_8px_30px_rgba(0,0,0,0.18)] backdrop-blur transition-[opacity,transform] duration-200 supports-[backdrop-filter]:bg-background/85",
        visible
          ? "visible translate-y-0 opacity-100"
          : "invisible pointer-events-none -translate-y-3 opacity-0"
      )}
      aria-hidden={!visible}
    >
      <div className={`${PAGE_SHELL_CLASS_NAME} py-2`}>
        <div className="grid items-center gap-3 xl:grid-cols-[minmax(0,56rem)_320px] xl:justify-center xl:gap-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="-ml-2 shrink-0 text-muted-foreground hover:text-foreground"
              tabIndex={visible ? 0 : -1}
            >
              <Link href={backHref} aria-label="Back to previous item list">
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <div
              className={cn(
                "shrink-0 rounded-md border-2 p-0.5",
                getRarityBorderClass(metaRarity, "border-border")
              )}
            >
              <ItemIcon src={imageUrl} alt={itemName} size="size-8" />
            </div>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  className="min-w-0 truncate text-left text-base font-semibold leading-tight transition-opacity hover:opacity-70 sm:text-lg"
                  onClick={() => {
                    trackEvent("item_name_copied", {
                      item_name: itemName,
                      source: "condensed_header",
                    });
                    copyToClipboard(itemName);
                  }}
                  tabIndex={visible ? 0 : -1}
                >
                  {itemName}
                </button>
                {isNew && (
                  <Badge className="hidden bg-emerald-500/15 px-1.5 py-0 text-[10px] font-semibold leading-4 text-emerald-500 sm:inline-flex">
                    NEW
                  </Badge>
                )}
              </div>
              {metaText && (
                <span
                  className={cn(
                    "block truncate text-xs",
                    getRarityTextClass(metaRarity, "text-muted-foreground")
                  )}
                >
                  {metaText}
                </span>
              )}
            </div>
            <div className="ml-auto hidden shrink-0 items-center gap-2 sm:flex">
              {priceItems.map((item) => (
                <div key={item.label} className="min-w-[8.5rem] border-l border-border/60 pl-3">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
                      {item.label === "Unid Avg" ? <UnidIcon /> : null}
                      {item.label}
                    </div>
                    <PriceDisplay
                      price={item.price ?? 0}
                      className={cn("text-lg font-semibold leading-5 tracking-tight", item.priceClassName)}
                      iconSize={16}
                      isLoading={item.loading}
                      copyable={item.price !== null}
                    />
                  </div>
                  {item.diff !== null && (
                    <div
                      className={cn(
                        "mt-0.5 truncate text-[11px] font-medium leading-4",
                        item.diff < -5
                          ? "text-price-negative"
                          : item.diff > 5
                            ? "text-price-positive"
                            : "text-muted-foreground"
                      )}
                    >
                      {item.diff === 0
                        ? `Equal to ${statsRangeLabel} avg`
                        : `${item.diff > 0 ? "+" : ""}${item.diff.toFixed(2)}% ${statsRangeLabel} avg`}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:hidden">
              <PriceDisplay
                price={latestAvg80 ?? latestSecondaryPrice ?? 0}
                className="text-base font-semibold tracking-tight"
                iconSize={14}
                isLoading={isHistoryLoading && latestAvg80 === null}
                copyable={latestAvg80 !== null || latestSecondaryPrice !== null}
                roundedComposite
              />
            </div>
          </div>
          <div className="hidden xl:block" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
