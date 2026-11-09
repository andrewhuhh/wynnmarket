import { computeItemStats, type ItemStatsResult } from "@/lib/item-stats";
import {
  predictPriceFromRolls,
  type PriceModel,
  type PricePrediction,
} from "@/lib/price-prediction";
import { supabase } from "@/lib/supabase";
import { formatItemDisplayName, parseItemDisplayName } from "@/lib/utils";

const ITEM_SEARCH_LIMIT = 5;
const MAX_STAT_ROLLS = 24;

export type CommunityItemRef = {
  name: string;
  tier: number | null;
  displayName: string;
  rarity: string | null;
  type: string | null;
};

export type CommunityItemPriceResult = {
  item: CommunityItemRef;
  stats: ItemStatsResult;
};

export type CommunityPredictionResult = {
  item: CommunityItemRef;
  model: Pick<
    PriceModel,
    "model_tier" | "r_squared" | "sample_size" | "updated_at" | "stat_weights"
  >;
  prediction: PricePrediction;
};

export type ParsedRollsResult =
  | { ok: true; rolls: Record<string, number> }
  | { ok: false; error: string };

type ItemRow = {
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
};

function toItemRef(row: ItemRow): CommunityItemRef {
  return {
    name: row.name,
    tier: row.tier ?? null,
    displayName: formatItemDisplayName(row.name, row.tier ?? null),
    rarity: row.rarity ?? null,
    type: row.type ?? null,
  };
}

async function resolveCommunityItem(
  itemInput: string
): Promise<{ item: CommunityItemRef | null; suggestions: CommunityItemRef[] }> {
  const parsed = parseItemDisplayName(itemInput.trim());
  const normalizedName = parsed.name.trim();
  if (!normalizedName) {
    return { item: null, suggestions: [] };
  }

  let exactQuery = supabase
    .from("items")
    .select("name,tier,rarity,type")
    .ilike("name", normalizedName);
  exactQuery =
    parsed.tier === null ? exactQuery.is("tier", null) : exactQuery.eq("tier", parsed.tier);

  const { data: exactRows, error: exactError } = await exactQuery.limit(2);
  if (exactError) {
    throw exactError;
  }

  if (exactRows?.length === 1) {
    return { item: toItemRef(exactRows[0] as ItemRow), suggestions: [] };
  }

  const sanitized = normalizedName.replace(/[%_]/g, "\\$&");
  const { data: suggestionRows, error: suggestionError } = await supabase
    .from("items")
    .select("name,tier,rarity,type")
    .ilike("name", `%${sanitized}%`)
    .order("name")
    .limit(ITEM_SEARCH_LIMIT);

  if (suggestionError) {
    throw suggestionError;
  }

  const suggestions = ((suggestionRows ?? []) as ItemRow[]).map(toItemRef);
  return {
    item: suggestions.length === 1 ? suggestions[0] : null,
    suggestions,
  };
}

export async function getCommunityItemPrice(
  itemInput: string
): Promise<
  | { ok: true; result: CommunityItemPriceResult }
  | { ok: false; status: 404; error: string; suggestions: CommunityItemRef[] }
> {
  const resolved = await resolveCommunityItem(itemInput);
  if (!resolved.item) {
    return {
      ok: false,
      status: 404,
      error: "Item not found.",
      suggestions: resolved.suggestions,
    };
  }

  const stats = await computeItemStats(resolved.item.name, resolved.item.tier);
  if (!stats) {
    return {
      ok: false,
      status: 404,
      error: "Item stats not found.",
      suggestions: resolved.suggestions,
    };
  }

  return {
    ok: true,
    result: {
      item: resolved.item,
      stats,
    },
  };
}

export function parseStatRollsInput(value: string): ParsedRollsResult {
  const rolls: Record<string, number> = {};
  const parts = value.split(/[,\n;]/).flatMap((part) => {
    const trimmed = part.trim();
    return trimmed ? [trimmed] : [];
  });

  if (parts.length === 0) {
    return { ok: false, error: "Provide stat rolls like `spellDamage=92,mainAttackDamage=80`." };
  }

  if (parts.length > MAX_STAT_ROLLS) {
    return { ok: false, error: `Provide at most ${MAX_STAT_ROLLS} stat rolls.` };
  }

  for (const part of parts) {
    const match = part.match(/^([A-Za-z0-9_.:-]+)\s*[:=]\s*(-?\d+(?:\.\d+)?)$/);
    if (!match) {
      return {
        ok: false,
        error: `Could not parse \`${part}\`. Use \`apiName=rollPercent\`.`,
      };
    }

    const apiName = match[1];
    const roll = Number.parseFloat(match[2]);
    if (!Number.isFinite(roll) || roll < 0 || roll > 100) {
      return {
        ok: false,
        error: `Roll for \`${apiName}\` must be between 0 and 100.`,
      };
    }

    rolls[apiName] = roll;
  }

  return { ok: true, rolls };
}

export async function predictCommunityItemPrice(options: {
  item: string;
  statRolls: Record<string, number>;
  rerollCount?: number;
  isShiny?: boolean;
}): Promise<
  | { ok: true; result: CommunityPredictionResult }
  | { ok: false; status: 400 | 404; error: string; suggestions?: CommunityItemRef[]; requiredStats?: string[] }
> {
  const resolved = await resolveCommunityItem(options.item);
  if (!resolved.item) {
    return {
      ok: false,
      status: 404,
      error: "Item not found.",
      suggestions: resolved.suggestions,
    };
  }

  const tierKey = resolved.item.tier ?? -1;
  const { data: modelRow, error } = await supabase
    .from("item_price_models")
    .select("*")
    .eq("name", resolved.item.name)
    .eq("tier_key", tierKey)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const model = modelRow as PriceModel | null;
  if (!model) {
    return {
      ok: false,
      status: 404,
      error: "No prediction model is available for this item.",
    };
  }

  const requiredStats = Object.keys(model.stat_weights ?? {});
  if (model.model_tier !== 1 || requiredStats.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "This item model does not support per-stat prediction yet.",
    };
  }

  const prediction = predictPriceFromRolls(model, options.statRolls, {
    rerollCount: options.rerollCount,
    isShiny: options.isShiny,
  });

  if (!prediction) {
    return {
      ok: false,
      status: 400,
      error: "Could not calculate a prediction from those stat rolls.",
      requiredStats,
    };
  }

  return {
    ok: true,
    result: {
      item: resolved.item,
      model: {
        model_tier: model.model_tier,
        r_squared: model.r_squared,
        sample_size: model.sample_size,
        updated_at: model.updated_at,
        stat_weights: model.stat_weights,
      },
      prediction,
    },
  };
}
