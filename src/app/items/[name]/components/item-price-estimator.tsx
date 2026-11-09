"use client";

import { useMemo, useReducer } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PriceDisplay } from "@/components/shared/price/price-display";
import type { RollGradient } from "@/app/api/listings/route";
import type { Listing } from "@/lib/wynnventory";
import { predictPriceFromRolls, type PriceModel } from "@/lib/price-prediction";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import type { OfficialItemData } from "../types";
import { ModelPriceEstimatorPanel } from "./item-price-estimator-model-panel";
import {
  convertDisplayedValueToRollPercent,
  getPerSecondInputSuffix,
  type StatRange,
} from "./stat-input-utils";

interface ItemPriceEstimatorProps {
  rollGradient: RollGradient;
  priceModel: PriceModel | null;
  listings: Listing[];
  officialData: OfficialItemData | null;
  itemName: string;
  surface?: "card" | "embedded";
}

const formatCamelCase = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());

const inferUnitFromApiName = (apiName: string): string => {
  if (apiName === "rawAttackSpeed") return "TIER";
  if (/^raw[A-Z0-9]/.test(apiName) || apiName.endsWith("Raw")) return "RAW";
  return "PERCENT";
};

type EstimatorMode = "overall" | "raw";

interface EstimatorState {
  customRollPercent: string;
  rawStatValues: Record<string, string>;
  rerollCount: string;
  isShiny: boolean;
  isEstimatorOpen: boolean;
}

type EstimatorAction =
  | Partial<EstimatorState>
  | ((state: EstimatorState) => Partial<EstimatorState>);

function createInitialEstimatorState(): EstimatorState {
  return {
    customRollPercent: "",
    rawStatValues: {},
    rerollCount: "",
    isShiny: false,
    isEstimatorOpen: true,
  };
}

function estimatorReducer(state: EstimatorState, action: EstimatorAction): EstimatorState {
  const patch = typeof action === "function" ? action(state) : action;
  return { ...state, ...patch };
}

const clampPercentInput = (value: string) => {
  if (value === "") return value;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return value;
  return String(Math.min(100, Math.max(0, Math.round(parsed))));
};

const parseRerollCount = (value: string) => {
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, Math.min(10, Math.trunc(parsed)));
};

const predictOverallRollPrice = (
  rollPercent: string,
  intercept: number | null,
  slope: number | null
) => {
  if (intercept === null || slope === null || !rollPercent) return null;
  const rollValue = parseFloat(rollPercent);
  if (!Number.isFinite(rollValue) || rollValue < 0 || rollValue > 100) return null;
  const predicted = Math.exp(intercept + slope * rollValue);
  if (!Number.isFinite(predicted) || predicted <= 0) return null;
  return Math.round(predicted);
};

export const ItemPriceEstimator = ({
  rollGradient,
  priceModel,
  listings,
  officialData,
  itemName,
  surface = "card",
}: ItemPriceEstimatorProps) => {
  const [state, dispatchEstimator] = useReducer(
    estimatorReducer,
    rollGradient,
    createInitialEstimatorState
  );
  const {
    customRollPercent,
    rawStatValues,
    rerollCount,
    isShiny,
    isEstimatorOpen,
  } = state;
  const isEmbedded = surface === "embedded";

  const hasStatWeights =
    Boolean(priceModel?.stat_weights) &&
    Object.keys(priceModel?.stat_weights ?? {}).length > 0;
  const isTier1Model = priceModel?.model_tier === 1;
  const hasStatEstimator =
    Boolean(priceModel) &&
    isTier1Model &&
    hasStatWeights &&
    priceModel?.intercept !== null;
  const rollModelIntercept =
    typeof priceModel?.overall_roll_intercept === "number"
      ? priceModel.overall_roll_intercept
      : rollGradient?.intercept ?? null;
  const rollModelSlope =
    typeof priceModel?.overall_roll_slope === "number"
      ? priceModel.overall_roll_slope
      : rollGradient?.slope ?? null;
  const hasRollEstimator = rollModelIntercept !== null && rollModelSlope !== null;
  const canUseRollEstimator = !isTier1Model && hasRollEstimator;
  const estimatorMode: EstimatorMode = hasStatEstimator ? "raw" : "overall";

  const statMeta = useMemo(() => {
    const map: Record<string, { displayName: string; unit: string }> = {};
    for (const listing of listings) {
      if (listing.stat_rolls) {
        for (const stat of listing.stat_rolls) {
          if (stat.apiName && !map[stat.apiName]) {
            map[stat.apiName] = {
              displayName: stat.displayName,
              unit: stat.unit,
            };
          }
        }
        if (Object.keys(map).length > 0) break;
      }
    }
    return map;
  }, [listings]);

  const statRangeMap = useMemo(() => {
    const map: Record<string, StatRange> = {};
    for (const listing of listings) {
      for (const stat of listing.stat_rolls ?? []) {
        if (
          stat.apiName &&
          !map[stat.apiName] &&
          stat.statRange &&
          Number.isFinite(stat.statRange.low) &&
          Number.isFinite(stat.statRange.high)
        ) {
          map[stat.apiName] = stat.statRange;
        }
      }
    }

    for (const [apiName, identification] of Object.entries(officialData?.identifications ?? {})) {
      if (
        map[apiName] ||
        !identification ||
        typeof identification !== "object" ||
        !Number.isFinite(identification.min) ||
        !Number.isFinite(identification.max)
      ) {
        continue;
      }
      map[apiName] = {
        low: identification.min as number,
        high: identification.max as number,
        fixed: identification.min === identification.max,
      };
    }

    return map;
  }, [listings, officialData]);

  const statKeys = useMemo(() => {
    if (!hasStatWeights) return [];
    const weightKeys = new Set(Object.keys(priceModel?.stat_weights ?? {}));

    if (officialData?.identifications) {
      const rollableKeys = Object.entries(officialData.identifications).flatMap(
        ([key, value]) => (value !== null && typeof value === "object" ? [key] : [])
      );
      const filtered = rollableKeys.filter((key) => weightKeys.has(key));
      return filtered.length > 0 ? filtered : Array.from(weightKeys);
    }

    return Array.from(weightKeys);
  }, [hasStatWeights, priceModel, officialData]);

  const statDisplayNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const apiName of statKeys) {
      const meta = statMeta[apiName];
      const displayName = meta?.displayName || formatCamelCase(apiName);
      const unit = meta?.unit || inferUnitFromApiName(apiName);
      const perSecondSuffix = getPerSecondInputSuffix(apiName);
      const unitSuffix = perSecondSuffix || (unit === "RAW" ? " (Raw)" : unit === "TIER" ? " (Tier)" : " %");
      map[apiName] = `${displayName}${unitSuffix}`;
    }
    return map;
  }, [statKeys, statMeta]);

  const customRollEstimatedPrice = useMemo(() => {
    return predictOverallRollPrice(customRollPercent, rollModelIntercept, rollModelSlope);
  }, [customRollPercent, rollModelIntercept, rollModelSlope]);

  const modelPrediction = useMemo(() => {
    if (!priceModel || !hasStatEstimator) return null;
    const rolls: Record<string, number> = {};
    for (const [apiName, val] of Object.entries(rawStatValues)) {
      const unit = statMeta[apiName]?.unit || inferUnitFromApiName(apiName);
      const rollPercent = convertDisplayedValueToRollPercent(val, statRangeMap[apiName], apiName, unit);
      if (rollPercent !== null) rolls[apiName] = rollPercent;
    }
    if (Object.keys(rolls).length === 0) return null;
    return predictPriceFromRolls(priceModel, rolls, {
      rerollCount: parseRerollCount(rerollCount),
      isShiny,
    });
  }, [priceModel, hasStatEstimator, rawStatValues, statRangeMap, statMeta, rerollCount, isShiny]);

  if (!hasStatEstimator && !canUseRollEstimator) {
    return (
      <div className={cn(!isEmbedded && "rounded-lg border bg-card p-4")}>
        {!isEmbedded && <h2 className="text-base font-semibold">Price Estimator</h2>}
        <p className={cn("text-sm text-muted-foreground", !isEmbedded && "mt-2")}>
          No estimator is available for this item yet.
        </p>
      </div>
    );
  }

  if (hasStatEstimator && priceModel) {
    const predictedPrice = modelPrediction?.predictedPrice ?? null;
    const baselinePrice = modelPrediction?.baselinePrice ?? null;
    const rerollAdjustment = modelPrediction?.rerollAdjustment ?? null;
    const shinyAdjustment = modelPrediction?.shinyAdjustment ?? null;

    return (
      <ModelPriceEstimatorPanel
        isEstimatorOpen={isEstimatorOpen}
        onEstimatorOpenChange={(nextIsEstimatorOpen) => {
          trackEvent("price_estimator_toggled", {
            item_name: itemName,
            surface,
            open: nextIsEstimatorOpen,
          });
          dispatchEstimator({ isEstimatorOpen: nextIsEstimatorOpen });
        }}
        estimatorMode={estimatorMode}
        customRollPercent={customRollPercent}
        onCustomRollPercentChange={(nextCustomRollPercent) =>
          dispatchEstimator({ customRollPercent: nextCustomRollPercent })
        }
        customRollEstimatedPrice={customRollEstimatedPrice}
        statKeys={statKeys}
        statMeta={statMeta}
        statRangeMap={statRangeMap}
        rawStatValues={rawStatValues}
        onRawStatValueChange={(apiName, value) =>
          dispatchEstimator((current) => ({
            rawStatValues: {
              ...current.rawStatValues,
              [apiName]: value,
            },
          }))
        }
        rerollCount={rerollCount}
        onRerollCountChange={(nextRerollCount) => {
          trackEvent("price_estimator_modifier_changed", {
            item_name: itemName,
            surface,
            modifier: "reroll_count",
          });
          dispatchEstimator({ rerollCount: nextRerollCount });
        }}
        isShiny={isShiny}
        onIsShinyChange={(nextIsShiny) => {
          trackEvent("price_estimator_modifier_changed", {
            item_name: itemName,
            surface,
            modifier: "shiny",
          });
          dispatchEstimator({ isShiny: nextIsShiny });
        }}
        modelPrediction={modelPrediction}
        predictedPrice={predictedPrice}
        baselinePrice={baselinePrice}
        rerollAdjustment={rerollAdjustment}
        shinyAdjustment={shinyAdjustment}
        statDisplayNameMap={statDisplayNameMap}
        priceModel={priceModel}
        surface={surface}
      />
    );
  }

  return (
    <div className={cn(!isEmbedded && "rounded-lg border bg-card p-4")}>
      <Collapsible
        open={isEstimatorOpen}
        onOpenChange={(nextIsEstimatorOpen) => {
          trackEvent("price_estimator_toggled", {
            item_name: itemName,
            surface,
            open: nextIsEstimatorOpen,
          });
          dispatchEstimator({ isEstimatorOpen: nextIsEstimatorOpen });
        }}
      >
        {!isEmbedded && (
          <CollapsibleTrigger asChild>
            <button type="button" className="flex w-full items-start justify-between gap-3 text-left">
              <h3 className="text-base font-semibold">Price Estimator</h3>
              <ChevronDown
                className={cn(
                  "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
                  isEstimatorOpen && "rotate-180"
                )}
              />
            </button>
          </CollapsibleTrigger>
        )}
        <CollapsibleContent className={cn(!isEmbedded && "pt-4")}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="roll-percent-input">Roll Percentage</Label>
              <div className="mt-1.5 flex items-center gap-2">
                <Input
                  id="roll-percent-input"
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  placeholder="85"
                  value={customRollPercent}
                  onChange={(e) =>
                    dispatchEstimator({
                      customRollPercent: clampPercentInput(e.target.value),
                    })
                  }
                  className="tabular-nums"
                />
                <span className="whitespace-nowrap text-sm text-muted-foreground">%</span>
              </div>
            </div>
            {customRollEstimatedPrice !== null && (
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs">Estimated Price</Label>
                <PriceDisplay
                  price={customRollEstimatedPrice}
                  className="text-xl font-semibold text-price-primary"
                  iconSize={20}
                  copyable
                />
              </div>
            )}
          </div>
          {priceModel && !hasStatWeights && (
            <p className="mt-3 text-xs text-muted-foreground tabular-nums">
              Model: {priceModel.overall_roll_slope != null ? "Roll model" : "Price baseline"}
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
};
