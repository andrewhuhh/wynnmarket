import { ChevronDown } from "lucide-react";
import { formatIdentificationLabel, formatTitleCase, type DetectedItemType, type OfficialItemData } from "./types";
import type { ItemReferenceMetadata } from "@/lib/item-reference-metadata";

interface ItemDetailsServerProps {
  officialData: OfficialItemData;
  detectedItemType: DetectedItemType;
  rarity: string | null;
  displayName: string;
  referenceMetadata?: ItemReferenceMetadata | null;
}

function processMinecraftHtml(html: string): string {
  if (!html) return "";
  let processed = html;
  processed = processed.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  processed = processed.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  processed = processed.replace(/\s*data-[a-z-]+=["'][^"']*["']/gi, "");
  processed = processed.replace(
    /<span[^>]*class=['"]font-common['"][^>]*>\s*[\uE000-\uF8FF\u200B-\u200D\uFEFF]*\s*<\/span>/gi,
    ""
  );
  processed = processed.replace(/[\uE000-\uF8FF\u200B-\u200D\uFEFF]/g, "");
  processed = processed.replace(/<span[^>]*>\s*<\/span>/gi, "");
  const COLORS: Record<string, string> = {
    aqua: "#55FFFF",
    darkAqua: "#00AAAA",
    blue: "#5555FF",
    darkBlue: "#0000AA",
    green: "#55FF55",
    darkGreen: "#00AA00",
    red: "#FF5555",
    darkRed: "#AA0000",
    yellow: "#FFFF55",
    gold: "#FFAA00",
    gray: "#AAAAAA",
    darkGray: "#555555",
    lightPurple: "#FF55FF",
    darkPurple: "#AA00AA",
    white: "#FFFFFF",
    black: "#000000",
  };
  Object.entries(COLORS).forEach(([code, color]) => {
    processed = processed.replace(new RegExp(`<${code}>`, "gi"), `<span style="color: ${color}">`);
    processed = processed.replace(new RegExp(`</${code}>`, "gi"), "</span>");
  });
  processed = processed.replace(/<span[^>]*>\s+<\/span>/gi, "");
  processed = processed.replace(/<span\b([^>]*)>/gi, (_match, attributes: string) => {
    const colorMatch = attributes.match(/color\s*:\s*(#[0-9a-f]{3,8}|[a-z]+)\b/i);
    return colorMatch ? `<span style="color: ${colorMatch[1]}">` : "<span>";
  });
  processed = processed.replace(/<br\b[^>]*\/?>/gi, "<br>");
  processed = processed.replace(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi, (match, tag: string) => {
    const normalizedTag = tag.toLowerCase();
    if (normalizedTag === "span" || normalizedTag === "br") return match;
    return "";
  });
  return processed;
}

export default function ItemDetailsServer({
  officialData,
  detectedItemType,
  rarity,
  displayName,
  referenceMetadata,
}: ItemDetailsServerProps) {
  const type = officialData.type;
  const subType =
    officialData.accessoryType ||
    officialData.armourType ||
    officialData.toolType ||
    officialData.weaponType;
  const officialTypeLabel = type && subType ? `${formatTitleCase(type)} · ${formatTitleCase(subType)}` : type ? formatTitleCase(type) : subType ? formatTitleCase(subType) : null;

  const requirements = (() => {
    const req = officialData.requirements;
    if (!req) return [] as Array<{ label: string; value: string }>;
    const base: Array<{ label: string; value: string }> = [];
    if (typeof req.level === "number") {
      base.push({ label: "Level", value: req.level.toString() });
    }
    if (req.class_requirement) {
      base.push({ label: "Class", value: formatTitleCase(req.class_requirement) });
    }
    if (req.levelRange?.min !== undefined && req.levelRange?.max !== undefined) {
      base.push({ label: "Level Range", value: `${req.levelRange.min}-${req.levelRange.max}` });
    }

    const statEntries: Array<{ key: keyof typeof req; label: string }> = [
      { key: "strength", label: "Strength" },
      { key: "dexterity", label: "Dexterity" },
      { key: "intelligence", label: "Intelligence" },
      { key: "defence", label: "Defence" },
      { key: "agility", label: "Agility" },
    ];

    statEntries.forEach(({ key, label }) => {
      const value = req[key];
      if (typeof value === "number" && value > 0) {
        base.push({ label, value: value.toString() });
      }
    });

    if (req.quest) {
      base.push({ label: "Quest", value: req.quest });
    }

    if (Array.isArray(req.skills) && req.skills.length > 0) {
      base.push({ label: "Skills", value: req.skills.map(formatTitleCase).join(", ") });
    }

    return base;
  })();

  const identifications = (() => {
    const ids = officialData.identifications;
    if (!ids) return [] as Array<{ name: string; value: string }>;
    return Object.entries(ids)
      .filter(([key, value]) => key !== "rawIdentification" && value !== null)
      .slice(0, 6)
      .map(([key, value]) => {
        if (typeof value === "number") {
          return { name: formatIdentificationLabel(key), value: value.toString() };
        }
        if (value && typeof value === "object") {
          const min = value.min ?? value.raw;
          const max = value.max ?? value.raw;
          if (min !== undefined && max !== undefined && min !== max) {
            return { name: formatIdentificationLabel(key), value: `${min}-${max}` };
          }
          if (min !== undefined) {
            return { name: formatIdentificationLabel(key), value: `${min}` };
          }
        }
        return { name: formatIdentificationLabel(key), value: "-" };
      });
  })();

  const majorIds = officialData.majorIds
    ? Object.entries(officialData.majorIds).map(([name, description]) => ({ name, description }))
    : [];

  return (
    <details open className="group mb-8" aria-label={`Item details for ${displayName}`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 group-open:mb-4 [&::-webkit-details-marker]:hidden">
        <h2 className="text-lg font-semibold text-balance">Item details</h2>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
          {officialTypeLabel && (
            <div>
              <p className="text-sm text-muted-foreground">Type</p>
              <p className="text-base font-medium tabular-nums">{officialTypeLabel}</p>
            </div>
          )}
          {(officialData.rarity || officialData.tier || rarity) && (
            <div>
              <p className="text-sm text-muted-foreground">Rarity / Tier</p>
              <p className="text-base font-medium tabular-nums">
                {formatTitleCase(officialData.rarity ?? rarity ?? String(officialData.tier))}
              </p>
            </div>
          )}
          {detectedItemType === "gear" && officialData.attackSpeed && (
            <div>
              <p className="text-sm text-muted-foreground">Attack Speed</p>
              <p className="text-base font-medium tabular-nums">
                {formatTitleCase(officialData.attackSpeed)}
              </p>
            </div>
          )}
          {detectedItemType === "gear" && typeof officialData.averageDPS === "number" && (
            <div>
              <p className="text-sm text-muted-foreground">Avg DPS</p>
              <p className="text-base font-medium tabular-nums">
                {officialData.averageDPS.toLocaleString()}
              </p>
            </div>
          )}
          {detectedItemType === "gear" &&
            (officialData.base?.baseDamage?.min !== undefined ||
              officialData.base?.baseDamage?.max !== undefined ||
              officialData.base?.baseDamage?.raw !== undefined) && (
              <div>
                <p className="text-sm text-muted-foreground">Base Damage</p>
                <p className="text-base font-medium tabular-nums">
                  {officialData.base?.baseDamage?.min !== undefined &&
                  officialData.base?.baseDamage?.max !== undefined
                    ? `${officialData.base.baseDamage.min}-${officialData.base.baseDamage.max}`
                    : officialData.base?.baseDamage?.raw ?? "-"}
                </p>
              </div>
            )}
          {detectedItemType === "gear" && officialData.armourMaterial && (
            <div>
              <p className="text-sm text-muted-foreground">Material</p>
              <p className="text-base font-medium tabular-nums">
                {formatTitleCase(officialData.armourMaterial)}
              </p>
            </div>
          )}
          {detectedItemType === "gear" && typeof officialData.powderSlots === "number" && (
            <div>
              <p className="text-sm text-muted-foreground">Powder Slots</p>
              <p className="text-base font-medium tabular-nums">{officialData.powderSlots}</p>
            </div>
          )}
          {detectedItemType === "gathering-tool" && typeof officialData.gatheringSpeed === "number" && (
            <div>
              <p className="text-sm text-muted-foreground">Gathering Speed</p>
              <p className="text-base font-medium tabular-nums">
                {officialData.gatheringSpeed.toLocaleString()}
              </p>
            </div>
          )}
          {detectedItemType === "crafting-material" &&
            officialData.craftable &&
            Array.isArray(officialData.craftable) &&
            officialData.craftable.length > 0 && (
              <div className="col-span-full">
                <p className="text-sm text-muted-foreground mb-2">Craftable Items</p>
                <div className="flex flex-wrap gap-2">
                  {officialData.craftable.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}
          {detectedItemType === "crafting-ingredient" && officialData.consumableOnlyIDs && (
            <>
              {officialData.consumableOnlyIDs.duration !== undefined && (
                <div>
                  <p className="text-sm text-muted-foreground">Duration</p>
                  <p className="text-base font-medium tabular-nums">
                    {officialData.consumableOnlyIDs.duration}s
                  </p>
                </div>
              )}
              {officialData.consumableOnlyIDs.charges !== undefined && (
                <div>
                  <p className="text-sm text-muted-foreground">Charges</p>
                  <p className="text-base font-medium tabular-nums">
                    {officialData.consumableOnlyIDs.charges}
                  </p>
                </div>
              )}
            </>
          )}
          {officialData.dropRestriction && (
            <div>
              <p className="text-sm text-muted-foreground">Drop</p>
              <p className="text-base font-medium tabular-nums">
                {formatTitleCase(officialData.dropRestriction)}
              </p>
            </div>
          )}
        </div>

        {requirements.length > 0 && (
          <div>
            <p className="text-sm text-muted-foreground mb-2">Requirements</p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
              {requirements.map((req) => (
                <div key={req.label}>
                  <p className="text-xs text-muted-foreground">{req.label}</p>
                  <p className="text-sm font-medium tabular-nums">{req.value}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {detectedItemType === "gear" && identifications.length > 0 && (
          <div>
            <p className="text-sm text-muted-foreground mb-2">Identifications</p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
              {identifications.map((id) => (
                <div key={id.name}>
                  <p className="text-xs text-muted-foreground">{id.name}</p>
                  <p className="text-sm font-medium tabular-nums">{id.value}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {majorIds.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Item Unique</p>
            {majorIds.map((majorId) => (
              <div key={majorId.name}>
                <p className="text-sm font-medium">{majorId.name}</p>
                <div
                  className="text-sm text-muted-foreground text-pretty"
                  // react-doctor-disable-next-line react-doctor/dangerous-html-sink -- processMinecraftHtml allows only color spans/br from Wynncraft item markup.
                  dangerouslySetInnerHTML={{ __html: processMinecraftHtml(majorId.description) }}
                />
              </div>
            ))}
          </div>
        )}

        {(officialData.lore ||
          officialData.restrictions ||
          officialData.restriction ||
          officialData.raidReward ||
          officialData.dropMeta?.name) && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Notes</p>
            {officialData.lore && (
              <div
                className="text-sm text-pretty"
                // react-doctor-disable-next-line react-doctor/dangerous-html-sink -- processMinecraftHtml allows only color spans/br from Wynncraft item markup.
                dangerouslySetInnerHTML={{ __html: processMinecraftHtml(officialData.lore) }}
              />
            )}
            {(officialData.restrictions || officialData.restriction) && (
              <p className="text-sm text-muted-foreground text-pretty">
                Restriction: {formatTitleCase(officialData.restrictions ?? officialData.restriction ?? "")}
              </p>
            )}
            {officialData.raidReward && (
              <p className="text-sm text-muted-foreground text-pretty">Raid Reward</p>
            )}
            {officialData.dropMeta?.name && (
              <p className="text-sm text-muted-foreground text-pretty">
                Drop: {officialData.dropMeta.name}
                {officialData.dropMeta.type ? ` (${formatTitleCase(officialData.dropMeta.type)})` : ""}
              </p>
            )}
          </div>
        )}
        {referenceMetadata && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{referenceMetadata.heading}</p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
              {referenceMetadata.details.map((detail) => (
                <div key={detail.label}>
                  <p className="text-xs text-muted-foreground">{detail.label}</p>
                  <p className="text-sm font-medium tabular-nums">{detail.value}</p>
                </div>
              ))}
            </div>
            <a
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              href={referenceMetadata.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Source: {referenceMetadata.sourceLabel}
            </a>
          </div>
        )}
      </div>
    </details>
  );
}
