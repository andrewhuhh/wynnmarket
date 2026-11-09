"use client";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { PriceModel, PricePrediction } from "@/lib/price-prediction";
import { cn } from "@/lib/utils";
import { ChevronDown, Minus, Plus } from "lucide-react";
import Image from "next/image";
import { useState, type CSSProperties } from "react";
import {
  acceptsPercentInput,
  convertDisplayedValueToRollPercent,
  getPerSecondInputSuffix,
  type StatRange,
} from "./stat-input-utils";

type EstimatorMode = "overall" | "raw";

interface ModelPriceEstimatorPanelProps {
  isEstimatorOpen: boolean;
  onEstimatorOpenChange: (open: boolean) => void;
  estimatorMode: EstimatorMode;
  customRollPercent: string;
  onCustomRollPercentChange: (value: string) => void;
  customRollEstimatedPrice: number | null;
  statKeys: string[];
  statMeta: Record<string, { displayName: string; unit: string }>;
  statRangeMap: Record<string, StatRange>;
  rawStatValues: Record<string, string>;
  onRawStatValueChange: (apiName: string, value: string) => void;
  rerollCount: string;
  onRerollCountChange: (value: string) => void;
  isShiny: boolean;
  onIsShinyChange: (value: boolean) => void;
  modelPrediction: PricePrediction | null;
  predictedPrice: number | null;
  baselinePrice: number | null;
  rerollAdjustment: number | null;
  shinyAdjustment: number | null;
  statDisplayNameMap: Record<string, string>;
  priceModel: PriceModel;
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

const clampWholePercentInput = (value: string) => {
  if (value === "") return value;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return value;
  return String(Math.min(100, Math.max(0, Math.round(parsed))));
};

const getRerollValue = (value: string) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(10, Math.max(0, Math.round(parsed)));
};

const getRangeMinMax = (range?: StatRange | null) => {
  if (!range) return null;
  return {
    min: Math.min(range.low, range.high),
    max: Math.max(range.low, range.high),
  };
};

const getFixedSign = (range?: StatRange | null) => {
  const minMax = getRangeMinMax(range);
  if (!minMax) return "";
  if (minMax.max <= 0) return "-";
  if (minMax.min >= 0) return "+";
  return "";
};

const formatRawInputValue = (storedValue: string, sign: string) => {
  if (!storedValue) return "";
  const trimmed = storedValue.trim();
  if (!sign) return trimmed;
  if (trimmed === "-" || trimmed === "+") return "";
  return trimmed.replace(/^[+-]/, "");
};

const getSignedInputBounds = (range?: StatRange | null, sign = "") => {
  const minMax = getRangeMinMax(range);
  if (!minMax) return { min: undefined, max: undefined };
  if (!sign) return { min: minMax.min, max: minMax.max };
  const low = Math.abs(minMax.min);
  const high = Math.abs(minMax.max);
  return {
    min: Math.min(low, high),
    max: Math.max(low, high),
  };
};

const formatStoredRawValue = (inputValue: string, sign: string) => {
  if (inputValue === "") return "";
  const trimmed = inputValue.trim();
  if (!sign) return trimmed;
  const unsignedValue = trimmed.replace(/^[+-]/, "");
  if (unsignedValue === "") return "";
  return sign === "-" ? `-${unsignedValue}` : unsignedValue;
};

const isRawInputInvalid = (
  inputValue: string,
  bounds: { min?: number; max?: number },
  sign: string
) => {
  if (inputValue === "") return false;
  const integerPattern = sign ? /^\d+$/ : /^[+-]?\d+$/;
  if (!integerPattern.test(inputValue)) return true;
  const parsed = Number(inputValue);
  if (!Number.isFinite(parsed)) return true;
  if (bounds.min !== undefined && parsed < bounds.min) return true;
  if (bounds.max !== undefined && parsed > bounds.max) return true;
  return false;
};

const isRollPercentInputInvalid = (inputValue: string) => {
  if (inputValue === "") return false;
  if (!/^\d+$/.test(inputValue)) return true;
  const parsed = Number(inputValue);
  return !Number.isFinite(parsed) || parsed < 0 || parsed > 100;
};

const rawValueFromRollPercent = (rollPercent: string, range?: StatRange | null) => {
  if (!range || range.fixed || range.high === range.low || rollPercent === "") return "";
  const parsed = Number(rollPercent);
  if (!Number.isFinite(parsed)) return "";
  const clamped = Math.min(100, Math.max(0, Math.round(parsed)));
  return String(Math.round(range.low + (range.high - range.low) * (clamped / 100)));
};

const lerp = (from: number, to: number, progress: number) => from + (to - from) * progress;

const getRollPercentInputStyle = (value: string): CSSProperties | undefined => {
  if (value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  const percent = Math.min(100, Math.max(0, Math.round(parsed)));

  if (percent >= 100) {
    return {
      backgroundImage:
        "linear-gradient(90deg, hsl(52 100% 64%), hsl(128 100% 62%), hsl(184 100% 62%), hsl(286 100% 72%), hsl(52 100% 64%))",
      backgroundSize: "200% 100%",
      WebkitBackgroundClip: "text",
      backgroundClip: "text",
      color: "transparent",
      WebkitTextFillColor: "transparent",
    };
  }

  const hue =
    percent === 0
      ? 0
      : percent <= 50
        ? lerp(0, 56, (percent - 1) / 49)
        : percent <= 85
          ? lerp(56, 116, (percent - 51) / 34)
          : lerp(116, 182, (percent - 86) / 13);

  return { color: `hsl(${hue.toFixed(1)} 95% 62%)` };
};

const formatRawPlaceholder = (range: StatRange | undefined, sign: string) => {
  if (!range) return "0";
  const bounds = getSignedInputBounds(range, sign);
  if (bounds.min === undefined || bounds.max === undefined) return "0";
  const rangeLabel = bounds.min === bounds.max ? `${bounds.min}` : `${bounds.min}-${bounds.max}`;
  return rangeLabel;
};

export function ModelPriceEstimatorPanel({
  isEstimatorOpen,
  onEstimatorOpenChange,
  estimatorMode,
  customRollPercent,
  onCustomRollPercentChange,
  customRollEstimatedPrice,
  statKeys,
  statMeta,
  statRangeMap,
  rawStatValues,
  onRawStatValueChange,
  rerollCount,
  onRerollCountChange,
  isShiny,
  onIsShinyChange,
  predictedPrice,
  surface = "card",
}: ModelPriceEstimatorPanelProps) {
  const displayedPrice = estimatorMode === "overall" ? customRollEstimatedPrice : predictedPrice;
  const rerollValue = getRerollValue(rerollCount);
  const isEmbedded = surface === "embedded";
  const [rollPercentDraftValues, setRollPercentDraftValues] = useState<Record<string, string>>({});

  return (
    <div
      className={cn(
        !isEmbedded &&
          "rounded-lg border bg-card xl:flex xl:max-h-[calc(100vh-4rem)] xl:flex-col xl:overflow-hidden"
      )}
    >
      <Collapsible
        open={isEstimatorOpen}
        onOpenChange={onEstimatorOpenChange}
        className={cn(!isEmbedded && "xl:flex xl:min-h-0 xl:flex-1 xl:flex-col")}
      >
        {!isEmbedded && (
          <CollapsibleTrigger asChild>
            <button type="button" className="flex w-full items-center justify-between gap-3 p-4 text-left">
              <h3 className="text-base font-semibold">Price Estimator</h3>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform",
                  isEstimatorOpen && "rotate-180"
                )}
              />
            </button>
          </CollapsibleTrigger>
        )}

        <CollapsibleContent
          className={cn(
            isEmbedded && "pt-0",
            !isEmbedded && "border-t border-border/70 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col"
          )}
        >
          <div className={cn(isEmbedded ? "space-y-4" : "xl:flex xl:min-h-0 xl:flex-1 xl:flex-col")}>
            <div className={cn("space-y-4", !isEmbedded && "p-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto")}>
              {estimatorMode === "overall" && (
              <div className="grid grid-cols-[1fr_7rem] items-center gap-3">
                <Label htmlFor="overall-roll-percent-input">Overall roll</Label>
                <div className="flex h-8 min-w-0 items-center rounded-md border border-border bg-transparent px-3 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] dark:bg-input/30">
                  <Input
                    id="overall-roll-percent-input"
                    aria-label="Overall roll"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    placeholder="85"
                    value={customRollPercent}
                    onChange={(event) => onCustomRollPercentChange(clampWholePercentInput(event.target.value))}
                    variant="inline"
                    style={getRollPercentInputStyle(customRollPercent)}
                    className="h-full px-0 text-left font-semibold tabular-nums"
                  />
                  <span className="ml-1 text-sm text-muted-foreground">%</span>
                </div>
              </div>
              )}

              {estimatorMode === "raw" && (
              <div className="space-y-3">
                <div className="space-y-2">
                  {statKeys.map((apiName) => {
                    const currentValue = rawStatValues[apiName] ?? "";
                    const meta = statMeta[apiName];
                    const displayName = meta?.displayName || formatCamelCase(apiName);
                    const unit = meta?.unit || inferUnitFromApiName(apiName);
                    const range = statRangeMap[apiName];
                    const sign = getFixedSign(range);
                    const rollPercent = convertDisplayedValueToRollPercent(currentValue, range, apiName, unit);
                    const derivedRollInputValue = rollPercent === null ? "" : String(Math.round(rollPercent));
                    const rollInputValue = rollPercentDraftValues[apiName] ?? derivedRollInputValue;
                    const rawInputValue = formatRawInputValue(currentValue, sign);
                    const rawBounds = getSignedInputBounds(range, sign);
                    const rawPlaceholder = formatRawPlaceholder(range, sign);
                    const isRawInvalid = isRawInputInvalid(rawInputValue, rawBounds, sign);
                    const isRollInvalid = isRollPercentInputInvalid(rollInputValue);
                    const rawSuffix = getPerSecondInputSuffix(apiName) || (acceptsPercentInput(unit) ? "%" : "");

                    return (
                      <div
                        key={apiName}
                        className="grid grid-cols-1 gap-1.5"
                      >
                        <div className="min-w-0">
                          <Label htmlFor={`stat-raw-${apiName}`} className="block truncate text-sm">
                            {displayName}
                          </Label>
                        </div>

                        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
                          <div
                            className={cn(
                              "flex h-8 min-w-0 items-center rounded-md border border-border bg-transparent px-3 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] dark:bg-input/30",
                              isRawInvalid &&
                                "border-destructive/70 bg-destructive/5 focus-within:border-destructive focus-within:ring-destructive/20 dark:bg-destructive/10"
                            )}
                          >
                            {sign && <span className="mr-1 text-sm text-muted-foreground">{sign}</span>}
                            <Input
                              id={`stat-raw-${apiName}`}
                              aria-label={`${displayName} raw value`}
                              aria-invalid={isRawInvalid}
                              type="number"
                              inputMode="numeric"
                              min={rawBounds.min}
                              max={rawBounds.max}
                              step="1"
                              placeholder={rawPlaceholder}
                              value={rawInputValue}
                              onChange={(event) => {
                                setRollPercentDraftValues((current) => {
                                  if (!(apiName in current)) return current;
                                  const next = { ...current };
                                  delete next[apiName];
                                  return next;
                                });
                                onRawStatValueChange(
                                  apiName,
                                  formatStoredRawValue(event.target.value, sign)
                                );
                              }}
                              variant="inline"
                              className="h-full px-0 text-left tabular-nums"
                            />
                            {rawSuffix && (
                              <span className="ml-1 text-sm text-muted-foreground">{rawSuffix}</span>
                            )}
                          </div>

                          <div
                            className={cn(
                              "flex h-8 min-w-0 items-center rounded-md border border-border bg-transparent px-3 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] dark:bg-input/30",
                              isRollInvalid &&
                                "border-destructive/70 bg-destructive/5 focus-within:border-destructive focus-within:ring-destructive/20 dark:bg-destructive/10"
                            )}
                          >
                            <Input
                              aria-label={`${displayName} roll percent`}
                              aria-invalid={isRollInvalid}
                              type="number"
                              inputMode="numeric"
                              min="0"
                              max="100"
                              step="1"
                              placeholder="0"
                              value={rollInputValue}
                              onChange={(event) => {
                                const nextRoll = event.target.value.trim();
                                setRollPercentDraftValues((current) => ({
                                  ...current,
                                  [apiName]: nextRoll,
                                }));
                                if (nextRoll === "") {
                                  onRawStatValueChange(apiName, "");
                                  return;
                                }
                                if (!isRollPercentInputInvalid(nextRoll)) {
                                  onRawStatValueChange(apiName, rawValueFromRollPercent(nextRoll, range));
                                }
                              }}
                              variant="inline"
                              style={getRollPercentInputStyle(rollInputValue)}
                              className="h-full px-0 text-left font-semibold tabular-nums"
                            />
                            <span className="ml-1 text-sm text-muted-foreground">%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-4 pt-1">
                  <div className="flex w-fit items-center gap-2">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className="flex size-8 items-center justify-center rounded-md hover:bg-muted/60"
                          tabIndex={0}
                        >
                          <Image
                            src="/wynn-icons/reroll.png"
                            alt=""
                            width={18}
                            height={18}
                            className="[image-rendering:pixelated]"
                          />
                          <span className="sr-only">Rerolls</span>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Rerolls</TooltipContent>
                    </Tooltip>

                    <div className="flex h-8 items-center rounded-md border border-border bg-transparent shadow-xs dark:bg-input/30">
                      <button
                        type="button"
                        aria-label="Decrease rerolls"
                        onClick={() => onRerollCountChange(String(Math.max(0, rerollValue - 1)))}
                        disabled={rerollValue <= 0}
                        className="flex h-full w-8 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                      >
                        <Minus className="size-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center text-sm tabular-nums">{rerollValue}</span>
                      <button
                        type="button"
                        aria-label="Increase rerolls"
                        onClick={() => onRerollCountChange(String(Math.min(10, rerollValue + 1)))}
                        disabled={rerollValue >= 10}
                        className="flex h-full w-8 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="w-fit">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Shiny"
                          aria-pressed={isShiny}
                          onClick={() => onIsShinyChange(!isShiny)}
                          className={cn(
                            "flex items-center gap-2 rounded-md border border-transparent p-1 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                            isShiny && "border-primary/50 bg-primary/10"
                          )}
                        >
                          <Image
                            src="/wynn-icons/shiny.png"
                            alt=""
                            width={18}
                            height={18}
                            className="[image-rendering:pixelated]"
                          />
                          <span
                            aria-hidden="true"
                            className={cn(
                              "grid size-5 place-items-center rounded-[5px] border-2 border-border bg-background/60 text-[10px] text-primary shadow-xs",
                              isShiny && "border-primary bg-primary text-primary-foreground"
                            )}
                          >
                            {isShiny ? "✓" : ""}
                          </span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Shiny</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              </div>
              )}
            </div>

            <div
              className={cn(
                "flex items-center justify-between gap-3",
                !isEmbedded && "border-t border-border/70 px-4 py-3"
              )}
            >
              <span className="text-sm font-medium text-muted-foreground">Estimate</span>
              {displayedPrice !== null ? (
                <PriceDisplay
                  price={displayedPrice}
                  className="text-lg font-semibold text-price-primary"
                  iconSize={18}
                  copyable
                />
              ) : (
                <span className="text-sm text-muted-foreground">-</span>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
