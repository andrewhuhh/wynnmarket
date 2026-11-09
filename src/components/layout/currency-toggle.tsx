"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WynnIcon, type EmeraldUnit } from "@/components/layout/wynn-icon";
import { useCurrency } from "@/lib/currency";
import { trackEvent } from "@/lib/analytics";
import { formatCompositeEmeralds, parseCompositeEmeralds } from "@/lib/currency-utils";
import { cn } from "@/lib/utils";

type CurrencyOption = "USD" | EmeraldUnit | "COMP";
type ConverterUnit = "USD" | "E" | "EB" | "LE" | "STK" | "SBS" | "COMP";

const CURRENCY_OPTIONS: { value: CurrencyOption; label: string }[] = [
  { value: "USD", label: "US Dollar" },
  { value: "SBS", label: "Silverbull Share" },
  { value: "E", label: "Emerald" },
  { value: "EB", label: "Emerald Block" },
  { value: "LE", label: "Liquid Emerald" },
  { value: "STK", label: "Stack (LE)" },
  { value: "COMP", label: "Emerald (comp)" },
];

const CONVERTER_OPTIONS: ConverterUnit[] = ["COMP", "E", "EB", "LE", "STK", "SBS", "USD"];

const EMERALDS_PER_EB = 64;
const EMERALDS_PER_LE = 4_096;
const EMERALDS_PER_STK = 262_144;

function toEmeralds(
  value: number,
  unit: ConverterUnit,
  usdPerEmerald: number,
  emeraldsPerSilverbullShare: number
): number {
  switch (unit) {
    case "USD":
      return value / usdPerEmerald;
    case "STK":
      return value * EMERALDS_PER_STK;
    case "SBS":
      return value * emeraldsPerSilverbullShare;
    case "LE":
      return value * EMERALDS_PER_LE;
    case "EB":
      return value * EMERALDS_PER_EB;
    case "COMP":
    case "E":
    default:
      return value;
  }
}

function fromEmeralds(
  emeralds: number,
  unit: ConverterUnit,
  usdPerEmerald: number,
  emeraldsPerSilverbullShare: number
): number {
  switch (unit) {
    case "USD":
      return emeralds * usdPerEmerald;
    case "STK":
      return emeralds / EMERALDS_PER_STK;
    case "SBS":
      return emeralds / emeraldsPerSilverbullShare;
    case "LE":
      return emeralds / EMERALDS_PER_LE;
    case "EB":
      return emeralds / EMERALDS_PER_EB;
    case "COMP":
    case "E":
    default:
      return emeralds;
  }
}

function sanitizeNumericInput(value: string): string {
  const stripped = value.replace(/[^\d.]/g, "");
  const [whole = "", ...fractional] = stripped.split(".");
  if (fractional.length === 0) {
    return whole;
  }
  return `${whole}.${fractional.join("")}`;
}

function formatConvertedValue(unit: ConverterUnit, value: number): string {
  if (unit === "COMP") {
    return formatCompositeEmeralds(value);
  }

  if (unit === "USD") {
    const rounded = Math.round(value * 100) / 100;
    if (value > 0 && rounded < 0.01) {
      return "< $0.01";
    }
    return rounded.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  if (unit === "E") {
    return Math.round(value).toLocaleString("en-US");
  }

  if (unit === "EB") {
    return value.toLocaleString("en-US", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }

  if (unit === "LE") {
    return value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  if (unit === "SBS") {
    return value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  return value.toLocaleString("en-US", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
}

export function CurrencyToggleIcon({
  contentSide = "top",
  triggerClassName,
  triggerText,
  railExpanded = false,
  railHoverEnabled = false,
}: {
  contentSide?: "top" | "bottom" | "left" | "right";
  triggerClassName?: string;
  triggerText?: string;
  railExpanded?: boolean;
  railHoverEnabled?: boolean;
} = {}) {
  const {
    currency,
    emeraldUnit,
    usdPerEmerald,
    emeraldsPerSilverbullShare,
    setCurrency,
    setEmeraldUnit,
  } = useCurrency();
  const [converterValue, setConverterValue] = useState("");
  const [converterUnit, setConverterUnit] = useState<ConverterUnit>("LE");

  const currentValue: CurrencyOption = currency === "usd" ? "USD" : emeraldUnit;

  const handleChange = (value: CurrencyOption) => {
    if (value === "USD") {
      setCurrency("usd");
      trackEvent("currency_changed", {
        currency: "usd",
        emerald_unit: emeraldUnit,
        source: triggerText ? "rail" : "floating_button",
      });
    } else {
      setCurrency("emeralds");
      setEmeraldUnit(value as EmeraldUnit);
      trackEvent("currency_changed", {
        currency: "emeralds",
        emerald_unit: value,
        source: triggerText ? "rail" : "floating_button",
      });
    }
  };

  const sanitizedInput = sanitizeNumericInput(converterValue);
  const hasCompositeLetters = /[a-z]/i.test(converterValue);
  const parsedInput =
    converterUnit === "COMP"
      ? parseCompositeEmeralds(converterValue) ??
        (hasCompositeLetters || sanitizedInput === "" ? null : Number.parseFloat(sanitizedInput))
      : sanitizedInput === ""
        ? null
        : Number.parseFloat(sanitizedInput);
  const hasValue = converterValue.trim().length > 0;
  const hasValidInput = hasValue && parsedInput !== null && Number.isFinite(parsedInput);

  const convertedResults = useMemo(() => {
    if (!hasValidInput) {
      return [];
    }

    const emeralds = toEmeralds(parsedInput, converterUnit, usdPerEmerald, emeraldsPerSilverbullShare);

    return CONVERTER_OPTIONS
      .flatMap((unit) => unit === converterUnit ? [] : [{
        unit,
        value: formatConvertedValue(
          unit,
          fromEmeralds(emeralds, unit, usdPerEmerald, emeraldsPerSilverbullShare)
        ),
      }]);
  }, [converterUnit, emeraldsPerSilverbullShare, hasValidInput, parsedInput, usdPerEmerald]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          className={cn(
            "size-9 border shadow",
            triggerText &&
              "h-8 w-8 max-w-full justify-start gap-2 overflow-hidden rounded-md border-0 bg-transparent px-0 text-sm text-muted-foreground shadow-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            triggerText && railExpanded && "w-full",
            triggerText && railHoverEnabled && "group-hover/app-rail:w-full group-focus-within/app-rail:w-full",
            triggerClassName
          )}
          aria-label="Currency settings"
          onClick={() =>
            trackEvent("currency_selector_opened", {
              source: triggerText ? "rail" : "floating_button",
            })
          }
        >
          <span className="flex size-8 shrink-0 items-center justify-center">
            {triggerText ? (
              <Image
                src="/category-icons/currency.png"
                alt=""
                width={20}
                height={20}
                className="size-5 object-contain [image-rendering:pixelated]"
                aria-hidden="true"
              />
            ) : currentValue !== "USD" ? (
              <WynnIcon unit={currentValue === "COMP" ? "E" : currentValue} size={triggerText ? 18 : 24} />
            ) : (
              <span className="text-base font-semibold">$</span>
            )}
          </span>
          {triggerText ? (
            <span
              aria-hidden="true"
              className={cn(
                "min-w-0 truncate opacity-0 transition-opacity duration-150",
                railExpanded && "opacity-100",
                railHoverEnabled && "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
              )}
            >
              {triggerText}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent side={contentSide} align="end" className="w-72 p-3" sideOffset={8}>
        <div className="space-y-3">
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Display currency</p>
            <div className="grid grid-cols-3 gap-2">
              {CURRENCY_OPTIONS.map((option) => {
                const isActive = option.value === currentValue;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant="outline"
                    className={cn("h-8 justify-start gap-1.5 px-2 text-xs", isActive && "bg-accent")}
                    onClick={() => handleChange(option.value)}
                  >
                    {option.value !== "USD" ? (
                      <WynnIcon
                        unit={option.value === "COMP" ? "E" : option.value}
                        size={15}
                      />
                    ) : (
                      <span className="inline-flex w-[15px] justify-center font-semibold">$</span>
                    )}
                    <span>{option.value}</span>
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="border-t pt-3 space-y-2">
            <p className="text-xs text-muted-foreground">Convert</p>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                inputMode={converterUnit === "COMP" ? "text" : "decimal"}
                placeholder={converterUnit === "COMP" ? "1stx 2le 3eb 4e" : "Enter amount"}
                value={converterValue}
                onChange={(event) => {
                  setConverterValue(event.target.value);
                  trackEvent("currency_converter_changed", {
                    unit: converterUnit,
                    has_value: event.target.value.trim().length > 0,
                  });
                }}
                className="h-8"
              />
              <Select
                value={converterUnit}
                onValueChange={(value) => {
                  setConverterUnit(value as ConverterUnit);
                  trackEvent("currency_converter_changed", {
                    unit: value,
                    has_value: converterValue.trim().length > 0,
                  });
                }}
              >
                <SelectTrigger className="h-8 w-20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONVERTER_OPTIONS.map((unit) => (
                    <SelectItem key={unit} value={unit}>
                      {unit}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {converterUnit === "COMP" && hasValue && !hasValidInput && (
              <p className="text-xs text-destructive">
                Use ordered parts like 1stx 2le 3eb 4e, 1stx, or 1stx 3eb.
              </p>
            )}

            {convertedResults.length > 0 && (
              <div className="space-y-1 pt-1">
                {convertedResults.map((result) => (
                  <div
                    key={result.unit}
                    className="flex items-center justify-between text-sm tabular-nums"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {result.unit !== "USD" ? (
                        <WynnIcon unit={result.unit === "COMP" ? "E" : result.unit} size={15} />
                      ) : (
                        <span className="inline-flex w-[15px] justify-center font-semibold">$</span>
                      )}
                      <span>{result.value}</span>
                    </span>
                    <span className="text-muted-foreground">{result.unit}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
