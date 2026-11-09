import { NextResponse } from "next/server";
import { decodeWynnbuilderBuild } from "@/lib/wynnbuilder-decoder";
import {
  fetchWynnbuilderData,
  fetchWynnbuilderIngreds,
  fetchWynnbuilderJson,
  getWynnbuilderVersionName,
} from "@/lib/wynnbuilder-data";
import { fetchListingSummaries } from "@/lib/listing-summaries";
import { fetchBatchPriceStats } from "@/lib/batch-price-stats";
import { parseItemDisplayName, formatItemDisplayName } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { extractWynnbuilderHash } from "@/lib/wynnbuilder-hash";

const ITEM_API_BASE = "https://api.wynncraft.com/v3/item";

type ItemRecord = {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  icon_format: string | null;
  icon_value: string | null;
  level_min: number | null;
  level_max: number | null;
};

type DecodedSlotResponse = {
  slot: string;
  kind: "normal" | "crafted" | "custom" | "empty";
  name: string | null;
  hash?: string | null;
  item?: ItemRecord | null;
  listingSummary?: {
    minPrice: number | null;
    maxPrice: number | null;
    quantity: number;
    listingCount: number;
    lastListedAt: string | null;
    icon: { format: string; value: string } | null;
    itemType: string | null;
  } | null;
  avg80?: number | null;
  craftedPrice?: number | null;
  craftedComposition?: {
    recipe: {
      id: number;
      type?: string;
      materials?: Array<{
        item: string;
        amount: number;
        unitPrice?: number | null;
        totalPrice?: number | null;
      }>;
    };
    materialTiers: number[];
    ingredients: Array<{
      id: number;
      name: string;
      tier: number | null;
      unitPrice?: number | null;
    }>;
  } | null;
  officialData?: unknown | null;
  source: "database" | "official" | "unmatched" | "crafted" | "custom" | "empty";
};

function getListingKey(name: string, tier: number | null) {
  return `${name}::${tier ?? "null"}`;
}

function normalizeCraftedMaterialName(name: string) {
  return name.replace(/^refined\s+/i, "").trim();
}

function normalizeOfficialItem(item: Record<string, unknown>) {
  const normalized: Record<string, unknown> = { ...item };
  if (normalized.rarity === undefined && typeof normalized.tier === "string") {
    normalized.rarity = normalized.tier;
  }
  if (
    normalized.restrictions === undefined &&
    typeof normalized.restriction === "string"
  ) {
    normalized.restrictions = normalized.restriction;
  }
  const dropMeta = normalized.dropMeta;
  if (dropMeta && typeof dropMeta === "object" && !Array.isArray(dropMeta)) {
    const dropMetaRecord = dropMeta as Record<string, unknown>;
    if (Array.isArray(dropMetaRecord.type)) {
      normalized.dropMeta = {
        ...dropMetaRecord,
        type: dropMetaRecord.type.filter((value) => typeof value === "string").join(", "),
      };
    }
  }
  return normalized;
}

async function fetchOfficialItem(displayName: string) {
  try {
    const response = await fetch(`${ITEM_API_BASE}/search?fullResult`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: displayName }),
      next: { revalidate: 3600 },
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as unknown;

    if (Array.isArray(payload)) {
      const items = payload.filter(
        (entry): entry is Record<string, unknown> =>
          Boolean(entry) && typeof entry === "object"
      );
      const lowered = displayName.toLowerCase();
      const match =
        items.find(
          (entry) =>
            typeof entry.displayName === "string" &&
            entry.displayName.toLowerCase() === lowered
        ) ??
        items.find(
          (entry) =>
            typeof entry.internalName === "string" &&
            entry.internalName.toLowerCase() === lowered
        ) ??
        null;
      return match ? normalizeOfficialItem(match) : null;
    }

    if (!payload || typeof payload !== "object") {
      return null;
    }

    const payloadRecord = payload as Record<string, unknown> & {
      results?: Record<string, unknown>;
    };
    const results =
      "results" in payloadRecord ? payloadRecord.results : payloadRecord;

    if (!results || typeof results !== "object") {
      return null;
    }

    const resultsRecord = results as Record<string, unknown>;
    const matchKey =
      displayName in resultsRecord
        ? displayName
        : Object.keys(resultsRecord).find(
            (key) => key.toLowerCase() === displayName.toLowerCase()
          );
    const match = matchKey ? resultsRecord[matchKey] : null;
    if (match && typeof match === "object" && !Array.isArray(match)) {
      return normalizeOfficialItem(match as Record<string, unknown>);
    }
  } catch (error) {
    console.warn("Failed to fetch Wynncraft item data:", error);
  }
  return null;
}

// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler -- This GET only mutates request-local Maps while building the response.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawHash = url.searchParams.get("hash") ?? url.searchParams.get("url");
  const forceRefresh = url.searchParams.get("force") === "1";

  if (!rawHash) {
    return NextResponse.json({ error: "Missing Wynnbuilder hash." }, { status: 400 });
  }

  const hash = extractWynnbuilderHash(rawHash);
  if (!hash) {
    return NextResponse.json({ error: "Invalid Wynnbuilder hash." }, { status: 400 });
  }

  try {
    const decoded = await decodeWynnbuilderBuild(hash);
    const normalSlots = decoded.slots.filter(
      (slot) => slot.kind === "normal" && slot.name
    );

    const entries = normalSlots.map((slot) => {
      const parsed = parseItemDisplayName(slot.name ?? "");
      return { name: parsed.name, tier: parsed.tier ?? null };
    });

    const uniqueEntries = Array.from(
      entries.reduce((map, entry) => {
        map.set(getListingKey(entry.name, entry.tier ?? null), entry);
        return map;
      }, new Map<string, { name: string; tier: number | null }>())
        .values()
    );
    const normalStatsEntries = uniqueEntries.map((entry) => ({
      name: entry.name,
      tier: entry.tier,
      displayName: formatItemDisplayName(entry.name, entry.tier),
    }));
    const uniqueNames = Array.from(new Set(uniqueEntries.map((entry) => entry.name)));

    const itemsByKey = new Map<string, ItemRecord>();
    if (uniqueNames.length > 0) {
      const { data } = await supabase
        .from("items")
        .select(
          "id,name,tier,rarity,type,icon_format,icon_value,level_min,level_max"
        )
        .in("name", uniqueNames);

      (data as ItemRecord[] | null)?.forEach((item) => {
        const key = getListingKey(item.name, item.tier ?? null);
        itemsByKey.set(key, item);
      });
    }

    const listingSummaries = await fetchListingSummaries(uniqueEntries);
    const statsPayload = await fetchBatchPriceStats(normalStatsEntries, { forceRefresh });
    const avg80ByDisplay = new Map<string, number | null>();
    if (statsPayload) {
      Object.entries(statsPayload).forEach(([displayName, stats]) => {
        avg80ByDisplay.set(displayName, stats?.avg80 ?? null);
      });
    }

    const wynnbuilderData = await fetchWynnbuilderData(decoded.versionId);
    const ingreds = await fetchWynnbuilderIngreds(decoded.versionId);
    
    // Fetch full recipe data from remote to get materials
    const versionName = getWynnbuilderVersionName(decoded.versionId);
    let fullRecipes: Array<{ id: number; type?: string; materials?: Array<{ item: string; amount: number }> }> = [];
    if (versionName) {
      try {
        const recipesPayload = await fetchWynnbuilderJson<{
          recipes?: Array<{ id: number; type?: string; materials?: Array<{ item: string; amount: number }> }>;
        }>(versionName, "recipes.json", { cache: "no-store", next: { revalidate: 3600 } });
        fullRecipes = recipesPayload.recipes ?? [];
      } catch (error) {
        console.warn("Failed to fetch full recipe data:", error);
      }
    }
    
    const recipesById = new Map<number, { id: number; type?: string; materials?: Array<{ item: string; amount: number }> }>();
    // Use full recipes if available, otherwise fall back to database recipes
    const recipesToUse = fullRecipes.length > 0 ? fullRecipes : wynnbuilderData.recipes;
    recipesToUse.forEach((recipe) => {
      recipesById.set(recipe.id, recipe);
    });
    const ingredsById = new Map<number, { name: string; tier: number | null }>();
    ingreds.forEach((ingredient) => {
      if (typeof ingredient.id !== "number") return;
      const name = ingredient.displayName ?? ingredient.name;
      ingredsById.set(ingredient.id, {
        name,
        tier: typeof ingredient.tier === "number" ? ingredient.tier : null,
      });
    });

    const craftedEntries: Array<{ name: string; tier: number | null }> = [];
    decoded.slots.forEach((slot) => {
      if (slot.kind !== "crafted" || !slot.crafted) return;
      slot.crafted.ingredientIds.forEach((id) => {
        const ingredient = ingredsById.get(id);
        if (!ingredient) return;
        craftedEntries.push(ingredient);
      });
      const recipe =
        slot.crafted.recipeId !== undefined
          ? recipesById.get(slot.crafted.recipeId) ?? null
          : null;
      if (!recipe?.materials) return;
      recipe.materials.forEach((material, idx) => {
        const tierValue =
          typeof slot.crafted?.materialTiers[idx] === "number"
            ? slot.crafted.materialTiers[idx]! + 1
            : null;
        const normalizedName = normalizeCraftedMaterialName(material.item);
        craftedEntries.push({ name: normalizedName, tier: tierValue });
      });
    });
    const craftedListingSummaries = await fetchListingSummaries(craftedEntries);
    
    // Fetch avg80 stats for crafted ingredients
    const craftedStatsEntries = craftedEntries.map((entry) => ({
      name: entry.name,
      tier: entry.tier,
      displayName: formatItemDisplayName(entry.name, entry.tier),
    }));
    const craftedStatsPayload = craftedStatsEntries.length > 0
      ? await fetchBatchPriceStats(craftedStatsEntries, { forceRefresh })
      : null;
    const craftedAvg80ByDisplay = new Map<string, number | null>();
    if (craftedStatsPayload) {
      Object.entries(craftedStatsPayload).forEach(([displayName, stats]) => {
        craftedAvg80ByDisplay.set(displayName, stats?.avg80 ?? null);
      });
    }

    const missingEntries = uniqueEntries.filter(
      (entry) => !itemsByKey.has(getListingKey(entry.name, entry.tier ?? null))
    );

    // Also fetch officialData for items without pricing (even if they're in the database)
    const entriesNeedingOfficialData = uniqueEntries.filter((entry) => {
      const key = getListingKey(entry.name, entry.tier ?? null);
      const listingSummary = listingSummaries.get(key);
      const displayName = formatItemDisplayName(entry.name, entry.tier);
      const avg80 = avg80ByDisplay.get(displayName);
      const hasPricing = (listingSummary?.minPrice !== null && listingSummary?.minPrice !== undefined) || (avg80 !== null && avg80 !== undefined);
      return !hasPricing;
    });

    const officialByKey = new Map<string, unknown>();
    const entriesToFetchSet = new Set<string>();
    missingEntries.forEach((entry) => {
      entriesToFetchSet.add(getListingKey(entry.name, entry.tier ?? null));
    });
    entriesNeedingOfficialData.forEach((entry) => {
      entriesToFetchSet.add(getListingKey(entry.name, entry.tier ?? null));
    });
    const allEntriesToFetch = uniqueEntries.filter((entry) =>
      entriesToFetchSet.has(getListingKey(entry.name, entry.tier ?? null))
    );

    if (allEntriesToFetch.length > 0) {
      const officialResults = await Promise.allSettled(
        allEntriesToFetch.map(async (entry) => {
          const displayName = formatItemDisplayName(entry.name, entry.tier);
          const official = await fetchOfficialItem(displayName);
          return { entry, official };
        })
      );

      officialResults.forEach((result) => {
        if (result.status !== "fulfilled") return;
        const key = getListingKey(result.value.entry.name, result.value.entry.tier ?? null);
        if (result.value.official) {
          officialByKey.set(key, result.value.official);
        }
      });
    }

    const slots: DecodedSlotResponse[] = decoded.slots.map((slot) => {
      if (slot.kind === "crafted") {
        const recipe =
          slot.crafted?.recipeId !== undefined
            ? recipesById.get(slot.crafted.recipeId) ?? null
            : null;
        const materialsWithPrice = recipe?.materials?.map((material, idx) => {
          const amount = typeof material.amount === "number" ? material.amount : 1;
          const tierValue =
            typeof slot.crafted?.materialTiers[idx] === "number"
              ? slot.crafted.materialTiers[idx]! + 1
              : null;
          const normalizedName = normalizeCraftedMaterialName(material.item);
          const key = getListingKey(normalizedName, tierValue);
          const summary = craftedListingSummaries.get(key);
          const unitPrice = typeof summary?.minPrice === "number" ? summary.minPrice : null;
          const totalPrice = unitPrice === null ? null : unitPrice * amount;
          return {
            ...material,
            unitPrice,
            totalPrice,
          };
        }) ?? null;
        const ingredientSum =
          slot.crafted?.ingredientIds.reduce<number | null>((total, id) => {
            if (total === null) return null;
            const ingredient = ingredsById.get(id);
            if (!ingredient) return null;
            const key = getListingKey(ingredient.name, ingredient.tier ?? null);
            const summary = craftedListingSummaries.get(key);
            const minPrice = summary?.minPrice;
            if (typeof minPrice !== "number") return null;
            return total + minPrice;
          }, 0) ?? null;
        const materialSum =
          recipe?.materials?.reduce<number | null>((total, material, idx) => {
            if (total === null) return null;
            const tierValue =
              typeof slot.crafted?.materialTiers[idx] === "number"
                ? slot.crafted.materialTiers[idx]! + 1
                : null;
            const normalizedName = normalizeCraftedMaterialName(material.item);
            const key = getListingKey(normalizedName, tierValue);
            const summary = craftedListingSummaries.get(key);
            const minPrice = summary?.minPrice;
            if (typeof minPrice !== "number") return null;
            const amount = typeof material.amount === "number" ? material.amount : 1;
            return total + minPrice * amount;
          }, 0) ?? 0;
        const craftedPrice =
          ingredientSum === null || materialSum === null
            ? null
            : ingredientSum + materialSum;

        const ingredientAvg80 =
          slot.crafted?.ingredientIds.reduce<number | null>((total, id) => {
            if (total === null) return null;
            const ingredient = ingredsById.get(id);
            if (!ingredient) return null;
            const displayName = formatItemDisplayName(ingredient.name, ingredient.tier);
            const avg80 = craftedAvg80ByDisplay.get(displayName);
            if (avg80 === null || avg80 === undefined) return null;
            return total + avg80;
          }, 0) ?? null;
        const materialAvg80 =
          recipe?.materials?.reduce<number | null>((total, material, idx) => {
            if (total === null) return null;
            const tierValue =
              typeof slot.crafted?.materialTiers[idx] === "number"
                ? slot.crafted.materialTiers[idx]! + 1
                : null;
            const normalizedName = normalizeCraftedMaterialName(material.item);
            const displayName = formatItemDisplayName(normalizedName, tierValue);
            const avg80 = craftedAvg80ByDisplay.get(displayName);
            if (avg80 === null || avg80 === undefined) return null;
            const amount = typeof material.amount === "number" ? material.amount : 1;
            return total + avg80 * amount;
          }, 0) ?? 0;
        const craftedAvg80 =
          ingredientAvg80 === null || materialAvg80 === null
            ? null
            : ingredientAvg80 + materialAvg80;

        const ingredients =
          slot.crafted?.ingredientIds
            .map((id) => {
              const ingredient = ingredsById.get(id);
              if (!ingredient) return null;
              const key = getListingKey(ingredient.name, ingredient.tier ?? null);
              const summary = craftedListingSummaries.get(key);
              const unitPrice = typeof summary?.minPrice === "number" ? summary.minPrice : null;
              return { id, ...ingredient, unitPrice };
            })
            .filter(
              (ing): ing is { id: number; name: string; tier: number | null; unitPrice: number | null } =>
                ing !== null
            ) ?? [];

        return {
          slot: slot.slot,
          kind: slot.kind,
          name: slot.name,
          hash: slot.hash ?? null,
          craftedPrice,
          avg80: craftedAvg80,
          craftedComposition: recipe && slot.crafted
            ? {
                recipe: {
                  id: recipe.id,
                  type: recipe.type,
                  materials: materialsWithPrice ?? recipe.materials,
                },
                materialTiers: slot.crafted.materialTiers,
                ingredients,
              }
            : null,
          source: "crafted",
        };
      }

      if (slot.kind === "custom") {
        return {
          slot: slot.slot,
          kind: slot.kind,
          name: slot.name,
          hash: slot.hash ?? null,
          source: "custom",
        };
      }

      if (slot.kind === "empty" || !slot.name) {
        return {
          slot: slot.slot,
          kind: slot.kind,
          name: null,
          source: "empty",
        };
      }

      const parsed = parseItemDisplayName(slot.name);
      const key = getListingKey(parsed.name, parsed.tier ?? null);
      const displayName = formatItemDisplayName(parsed.name, parsed.tier);
      const item = itemsByKey.get(key) ?? null;
      const listingSummary = listingSummaries.get(key) ?? null;
      const officialData = officialByKey.get(key) ?? null;
      const avg80 = avg80ByDisplay.get(displayName) ?? null;
      const source: DecodedSlotResponse["source"] = item
        ? "database"
        : officialData
        ? "official"
        : "unmatched";

      return {
        slot: slot.slot,
        kind: slot.kind,
        name: slot.name,
        item,
        listingSummary,
        avg80,
        officialData,
        source,
      };
    });

    return NextResponse.json(
      {
        hash: decoded.hash,
        versionId: decoded.versionId,
        versionName: decoded.versionName,
        slots,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Failed to decode Wynnbuilder hash:", error);
    if (
      error instanceof Error &&
      error.message.startsWith("Unsupported WynnBuilder version")
    ) {
      return NextResponse.json(
        {
          error:
            "This build was made with a newer Wynnbuilder version that WynnMarket doesn't support yet. Please report it so we can add support.",
        },
        { status: 422 }
      );
    }
    if (
      error instanceof Error &&
      error.message.startsWith("Legacy Wynnbuilder hashes")
    ) {
      return NextResponse.json(
        { error: "Legacy Wynnbuilder links aren't supported. Re-save the build in Wynnbuilder to get an updated link." },
        { status: 422 }
      );
    }
    return NextResponse.json(
      { error: "Failed to decode Wynnbuilder hash." },
      { status: 500 }
    );
  }
}
