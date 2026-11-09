"use client";

import { usePathname } from "next/navigation";
import { NotFoundPage } from "@/components/layout/not-found-page";
import { parseItemDisplayName, formatItemDisplayName } from "@/lib/utils";

function getItemDisplayNameFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/items\/(.+)$/);
  if (!match?.[1]) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(match[1]);
    const { name, tier } = parseItemDisplayName(decoded);
    return formatItemDisplayName(name, tier);
  } catch {
    return match[1];
  }
}

export function ItemNotFoundPage() {
  const pathname = usePathname();
  const displayName = getItemDisplayNameFromPath(pathname);

  return (
    <NotFoundPage
      title="Item not in market"
      subjectLabel={displayName}
      description={
        <>
          <p>
            We only track items that appear on the Wynncraft trade market. This page is not
            available for that item.
          </p>
          <p>
            Mythics shown in loot or raid pools are often untradeable, quest-bound, or otherwise
            not listed on the market — so they will not have price history or listings here.
          </p>
        </>
      }
    />
  );
}
