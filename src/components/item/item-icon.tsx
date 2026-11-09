"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { ItemCategory } from "@/lib/item-categories";

const WYNNVENTORY_CDN_BASE = "https://wynnventory.com/cdn/icons/";
const WYNNCRAFT_CDN_BASE = "https://cdn.wynncraft.com/nextgen/itemguide/3.3/";

function getWynncraftFallbackUrl(src: string): string | null {
  if (src.startsWith(WYNNVENTORY_CDN_BASE)) {
    const filename = src.slice(WYNNVENTORY_CDN_BASE.length);
    return `${WYNNCRAFT_CDN_BASE}${filename}`;
  }
  return null;
}

export function getCategoryFallback(category: ItemCategory | undefined, alt: string): string {
  if (category === "mount") return "/category-icons/mounts.png";
  if (category === "emerald-pouch") return "/category-icons/emerald-pouch.svg";
  if (category === "tome") return "/category-icons/tome.svg";
  if (category === "currency") {
    const name = alt.trim().toLowerCase();
    if (name === "emerald") return "/emerald/emerald.png";
    if (name === "emerald block") return "/emerald/block.png";
    if (name === "liquid emerald") return "/emerald/liquid.png";
    return "/category-icons/currency.png";
  }
  return "/wynn.webp";
}

interface ItemIconProps {
  /** Image URL - CDN URL */
  src: string | null;
  /** Item name for alt text */
  alt: string;
  /** CSS classes */
  className?: string;
  /** Size in Tailwind classes (e.g., "size-12") */
  size?: string;
  /** Callback when image fails to load */
  onError?: () => void;
  /** Lazy-load offscreen images (default: false for above-the-fold icons) */
  lazy?: boolean;
  category?: ItemCategory;
}

/**
 * Component that handles item icons with fallback to default icon
 * Prevents infinite retry loops by tracking failed URLs
 */
export function ItemIcon({
  src,
  alt,
  className,
  size = "size-12",
  onError,
  lazy = false,
  category,
}: ItemIconProps) {
  const [failedSrcs, setFailedSrcs] = useState<Set<string>>(new Set());
  const hasErroredRef = useRef(false);
  const categoryFallback = getCategoryFallback(category, alt);
  const currentSrc = src || categoryFallback;
  const wynncraftUrl = getWynncraftFallbackUrl(currentSrc);
  const imageSrc = !failedSrcs.has(currentSrc)
    ? currentSrc
    : wynncraftUrl && !failedSrcs.has(wynncraftUrl)
      ? wynncraftUrl
      : categoryFallback;

  useEffect(() => {
    hasErroredRef.current = false;
  }, [imageSrc]);

  return (
    // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- Dynamic CDN fallback and pixelated rendering are handled by the native image element.
    <img
      key={imageSrc}
      src={imageSrc}
      alt={alt}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      className={cn("shrink-0 object-contain", size, className)}
      style={{ imageRendering: "pixelated" }}
      onError={() => {
        // Only process if this URL hasn't already failed and we haven't errored for this render
        if (!hasErroredRef.current && !failedSrcs.has(imageSrc)) {
          hasErroredRef.current = true;
          setFailedSrcs((prev) => {
            const next = new Set(prev);
            next.add(imageSrc);
            return next;
          });
          onError?.();
        }
      }}
      onLoad={() => {
        // Reset error flag on successful load
        hasErroredRef.current = false;
      }}
    />
  );
}
