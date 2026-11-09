import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { type Item } from "@/lib/supabase";
import { getItemByNameTier } from "@/lib/item-cache";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SaveItemButton } from "@/components/saved/save-item-button";
import {
  cn,
  formatItemDisplayName,
  getItemImageUrl,
  getRarityBorderClass,
  getRarityTextClass,
  isNewItem,
  parseItemDisplayName,
} from "@/lib/utils";
import { getCategoryLabel, getItemCategory } from "@/lib/item-categories";
import { getItemReferenceMetadata } from "@/lib/item-reference-metadata";
import { ItemIcon } from "@/components/item/item-icon";
import ItemDetailClient from "./item-detail-client";
import ItemDetailsServer from "./item-details-server";
import { CopyableItemName } from "./copyable-item-name";
import {
  FALLBACK_USD_PER_EMERALD,
  getLatestSilverbullSharePrice,
  usdPerEmeraldFromSharePrice,
} from "@/lib/silverbull";
import {
  detectItemType,
  formatTitleCase,
  type DetectedItemType,
  type OfficialItemData,
  type WikiItemSummary,
} from "./types";
import { isAscendedItemName } from "@/lib/ascended-items";
import {
  fetchOfficialItemData,
  isOfficialItemDataFresh,
  persistOfficialItemData,
} from "@/lib/official-item-data";

export const revalidate = 300;

const getItemByName = (name: string, tier: number | null): Promise<Item | null> =>
  getItemByNameTier(name, tier);

const WIKI_EXTRACT_REVALIDATE_SECONDS = 24 * 60 * 60;

function serializeJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/[<>&]/g, (character) => {
    switch (character) {
      case "<":
        return "\\u003c";
      case ">":
        return "\\u003e";
      case "&":
        return "\\u0026";
      default:
        return character;
    }
  });
}

function normalizeOfficialData(data: OfficialItemData | null): OfficialItemData | null {
  if (!data) return null;

  const subType = data.subType;
  const type = data.type?.toLowerCase();
  const normalizedRequirements = data.requirements
    ? {
        ...data.requirements,
        class_requirement:
          data.requirements.class_requirement ?? data.requirements.classRequirement,
      }
    : data.requirements;

  return {
    ...data,
    rarity: data.rarity ?? (typeof data.tier === "string" ? data.tier : undefined),
    averageDPS: data.averageDPS ?? data.averageDps,
    accessoryType:
      data.accessoryType ?? (type === "accessory" ? subType : undefined),
    armourType: data.armourType ?? (type === "armour" ? subType : undefined),
    toolType: data.toolType ?? (type === "tool" ? subType : undefined),
    weaponType: data.weaponType ?? (type === "weapon" ? subType : undefined),
    requirements: normalizedRequirements,
  };
}

async function resolveOfficialData(
  item: Item | null,
  displayName: string
): Promise<OfficialItemData | null> {
  const cachedOfficialData = normalizeOfficialData(
    (item?.official_data ?? null) as OfficialItemData | null
  );
  const shouldRefresh =
    (item?.tier ?? null) === null &&
    (!cachedOfficialData || !isOfficialItemDataFresh(item?.official_data_updated_at));
  if (!shouldRefresh) {
    return cachedOfficialData;
  }

  const fresh = await fetchOfficialItemData(displayName);
  if (!fresh) {
    return cachedOfficialData;
  }
  if (typeof item?.id === "number") {
    await persistOfficialItemData(item.id, fresh);
  }
  return normalizeOfficialData(fresh) ?? cachedOfficialData;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  let decodedName: string;
  try {
    decodedName = decodeURIComponent(name);
  } catch {
    decodedName = name;
  }
  const { name: itemName, tier } = parseItemDisplayName(decodedName);
  const displayName = formatItemDisplayName(itemName, tier);
  const item = await getItemByName(itemName, tier);

  if (!item) {
    return {
      title: `${displayName} — Not in market`,
      description: `${displayName} is not tracked on Wynncraft Market.`,
      robots: { index: false, follow: false },
    };
  }

  const officialData = await resolveOfficialData(item, displayName);

  const parts: string[] = [];
  if (item?.rarity) parts.push(item.rarity);
  if (officialData?.type) parts.push(formatTitleCase(officialData.type));
  const subType =
    officialData?.accessoryType ||
    officialData?.armourType ||
    officialData?.weaponType ||
    officialData?.toolType;
  if (subType) parts.push(formatTitleCase(subType));
  if (officialData?.requirements?.level) parts.push(`Level ${officialData.requirements.level}`);

  const prefix = parts.length > 0 ? `${parts.join(" ")} — ` : "";
  const description = `${prefix}Price history, listings, and market stats for ${displayName} on Wynncraft Market.`;

  const title = `${displayName} - Wynncraft Market`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
      url: `/items/${name}`,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

function computeImageUrl(
  item: Item | null,
  officialData: OfficialItemData | null,
  displayName: string
): string | null {
  if (item?.icon_format && item?.icon_value) {
    const url = getItemImageUrl(
      { format: item.icon_format, value: item.icon_value },
      displayName,
      item.item_type
    );
    if (url) return url;
  }
  if (officialData?.icon?.value) {
    const iconValue =
      typeof officialData.icon.value === "object"
        ? officialData.icon.value.name ?? null
        : typeof officialData.icon.value === "string"
          ? officialData.icon.value
          : null;
    if (iconValue) {
      return getItemImageUrl(
        { format: officialData.icon.format ?? "webp", value: iconValue },
        displayName,
        item?.item_type
      );
    }
  }
  return null;
}

function computeHeaderMeta(
  item: Item | null,
  officialData: OfficialItemData | null,
  detectedItemType: DetectedItemType
): { text: string; rarity: string | null } {
  const isGear = detectedItemType === "gear";
  if (isGear) {
    const rarity = item?.rarity ?? officialData?.rarity ?? null;
    const level =
      typeof officialData?.requirements?.level === "number"
        ? `Lv. ${officialData.requirements.level}`
        : null;
    const typeName =
      officialData?.armourType ||
      officialData?.accessoryType ||
      officialData?.weaponType ||
      officialData?.toolType ||
      officialData?.type ||
      item?.type ||
      null;
    const typeLabel = typeName ? formatTitleCase(typeName) : null;
    return {
      text: [level, rarity, typeLabel].filter(Boolean).join(" "),
      rarity,
    };
  }
  const category = getItemCategory({
    name: item?.name ?? "",
    type: item?.type ?? "",
    item_type: item?.item_type ?? null,
  });
  return { text: getCategoryLabel(category), rarity: null };
}

async function buildJsonLd(
  item: Item | null,
  officialData: OfficialItemData | null,
  displayName: string
) {
  const properties: Array<{ "@type": string; name: string; value: string }> = [];
  if (item?.rarity) properties.push({ "@type": "PropertyValue", name: "Rarity", value: item.rarity });
  if (officialData?.requirements?.level) {
    properties.push({
      "@type": "PropertyValue",
      name: "Level",
      value: String(officialData.requirements.level),
    });
  }
  const subType =
    officialData?.accessoryType ||
    officialData?.armourType ||
    officialData?.weaponType ||
    officialData?.toolType;
  if (subType) {
    properties.push({ "@type": "PropertyValue", name: "Item Type", value: formatTitleCase(subType) });
  }
  if (officialData?.requirements?.class_requirement) {
    properties.push({
      "@type": "PropertyValue",
      name: "Class",
      value: formatTitleCase(officialData.requirements.class_requirement),
    });
  }

  const typeParts: string[] = [];
  if (officialData?.type) typeParts.push(formatTitleCase(officialData.type));
  if (subType) typeParts.push(formatTitleCase(subType));

  const imageUrl = computeImageUrl(item, officialData, displayName);
  const latestSilverbullSharePrice = await getLatestSilverbullSharePrice();
  const usdPerEmerald = latestSilverbullSharePrice
    ? usdPerEmeraldFromSharePrice(latestSilverbullSharePrice.emeralds_per_share)
    : FALLBACK_USD_PER_EMERALD;

  const offers = (() => {
    const avg = item?.avg_30d;
    const hasValidPrice = typeof avg === "number" && Number.isFinite(avg) && avg > 0;
    const usdPrice = hasValidPrice ? Math.round(avg * usdPerEmerald * 100) / 100 : 0;
    const showPrice = hasValidPrice && usdPrice >= 0.01;

    return {
      "@type": "Offer",
      price: showPrice ? usdPrice.toFixed(2) : "0",
      priceCurrency: "USD",
      availability:
        (item?.listing_count ?? 0) > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      priceValidUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    };
  })();

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: displayName,
    description:
      officialData?.lore || `${item?.rarity ?? ""} ${typeParts.join(" ")} in Wynncraft`.trim(),
    ...(imageUrl ? { image: imageUrl } : {}),
    ...(typeParts.length > 0 ? { category: typeParts.join(" > ") } : {}),
    brand: { "@type": "Brand", name: "Wynncraft" },
    ...(properties.length > 0 ? { additionalProperty: properties } : {}),
    offers,
  };
}

function getBackHref(returnQuery?: string): string {
  if (!returnQuery) return "/";

  const trimmed = returnQuery.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  return `/?${trimmed.replace(/^\?/, "")}`;
}

export default async function ItemDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ return?: string }>;
}) {
  const [{ name: rawName }, { return: returnQuery }] = await Promise.all([
    params,
    searchParams,
  ]);
  let decodedName: string;
  try {
    decodedName = decodeURIComponent(rawName);
  } catch {
    decodedName = rawName;
  }
  const { name: itemName, tier: itemTier } = parseItemDisplayName(decodedName);
  const displayName = formatItemDisplayName(itemName, itemTier);
  const backHref = getBackHref(returnQuery);
  if (decodedName !== displayName) {
    const canonicalHref = `/items/${encodeURIComponent(displayName)}${
      returnQuery ? `?return=${encodeURIComponent(returnQuery)}` : ""
    }`;
    redirect(canonicalHref);
  }

  const item = await getItemByName(itemName, itemTier);
  if (!item) {
    notFound();
  }
  const officialData = await resolveOfficialData(item, displayName);

  const detectedItemType = detectItemType(officialData, item);
  const category = getItemCategory({
    name: item.name,
    type: item.type,
    item_type: item.item_type,
  });
  const referenceMetadata = getItemReferenceMetadata(item.name, item.item_type, item.tier);
  const imageUrl = computeImageUrl(item, officialData, displayName);
  const headerMeta = computeHeaderMeta(item, officialData, detectedItemType);
  const jsonLd = await buildJsonLd(item, officialData, displayName);
  const wikiSummary = await fetchWikiItemSummary(displayName);

  const itemDetailsElement = officialData || referenceMetadata ? (
    <ItemDetailsServer
      officialData={officialData ?? {}}
      detectedItemType={detectedItemType}
      rarity={item?.rarity ?? null}
      displayName={displayName}
      referenceMetadata={referenceMetadata}
    />
  ) : null;

  const itemHeaderElement = (
    <header className="mb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="group/item-header flex min-w-0 items-start gap-2">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="pointer-events-none -ml-2 mt-2 w-0 overflow-hidden p-0 opacity-0 transition-[width,opacity,color,background-color,box-shadow] group-hover/item-header:pointer-events-auto group-hover/item-header:w-8 group-hover/item-header:opacity-100 focus-visible:pointer-events-auto focus-visible:w-8 focus-visible:opacity-100"
            >
              <Link href={backHref} aria-label="Back to previous item list" tabIndex={1}>
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <div
              className={cn("rounded-lg border-2 p-1", getRarityBorderClass(item?.rarity, "border-border"))}
            >
              <ItemIcon
                src={imageUrl}
                alt={displayName}
                size="size-10"
                category={category}
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <CopyableItemName name={displayName} className="text-xl font-semibold" />
                {isNewItem(item.first_seen) && (
                  <Badge className="bg-emerald-500/15 text-emerald-500 text-[10px] px-1.5 py-0 leading-4 font-semibold">
                    NEW
                  </Badge>
                )}
                {detectedItemType === "gear" && isAscendedItemName(displayName) && (
                  <Badge className="bg-fuchsia-500/15 text-fuchsia-400 text-[10px] px-1.5 py-0 leading-4 font-semibold">
                    ASCENDED
                  </Badge>
                )}
              </div>
              {headerMeta.text && (
                <span
                  className={cn(
                    "text-sm",
                    getRarityTextClass(headerMeta.rarity, "text-muted-foreground")
                  )}
                >
                  {headerMeta.text}
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <SaveItemButton itemName={displayName} itemRarity={headerMeta.rarity} />
          </div>
        </div>
      </header>
  );

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <ItemDetailClient
        itemName={itemName}
        tier={itemTier}
        displayName={displayName}
        rarity={item?.rarity ?? null}
        type={item?.type ?? null}
        iconFormat={item?.icon_format ?? null}
        iconValue={item?.icon_value ?? null}
        itemType={item?.item_type ?? null}
        imageUrl={imageUrl}
        headerMetaText={headerMeta.text || null}
        headerMetaRarity={headerMeta.rarity}
        isNewItem={isNewItem(item.first_seen)}
        backHref={backHref}
        officialData={officialData}
        serverHeader={itemHeaderElement}
        serverItemDetails={itemDetailsElement}
        wikiSummary={wikiSummary}
        serverAvg30d={item.avg_30d ?? null}
        serverListingCount={item.listing_count ?? 0}
      />
    </>
  );
}

function getWikiPageUrl(title: string) {
  return `https://wynncraft.wiki.gg/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
}

function getWikiTitleCandidates(displayName: string) {
  return Array.from(
    new Set([
      displayName,
      displayName.replace(/\s+(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/i, ""),
      displayName.replace(/\s+\d+$/, ""),
    ].map((title) => title.trim()).filter(Boolean))
  );
}

async function fetchWikiItemSummary(displayName: string): Promise<WikiItemSummary> {
  const fallback = {
    title: displayName,
    extract: null,
    url: getWikiPageUrl(displayName),
  };

  try {
    const params = new URLSearchParams({
      action: "query",
      prop: "extracts",
      exintro: "1",
      explaintext: "1",
      redirects: "1",
      titles: getWikiTitleCandidates(displayName).join("|"),
      format: "json",
    });
    const response = await fetch(`https://wynncraft.wiki.gg/api.php?${params.toString()}`, {
      headers: {
        Accept: "application/json",
      },
      next: { revalidate: WIKI_EXTRACT_REVALIDATE_SECONDS },
    });

    if (!response.ok) return fallback;

    const payload = (await response.json()) as {
      query?: {
        pages?: Record<string, { title?: string; extract?: string; missing?: string }>;
      };
    };
    const page = Object.values(payload.query?.pages ?? {}).find((entry) => !entry.missing);
    if (!page?.title) return fallback;

    const extract = typeof page.extract === "string"
      ? page.extract.replace(/\s+/g, " ").trim()
      : "";

    return {
      title: page.title,
      extract: extract || null,
      url: getWikiPageUrl(page.title),
    };
  } catch {
    return fallback;
  }
}
