"use client";

import { useMemo } from "react";
import { ItemIcon } from "@/components/item/item-icon";
import type { TradeStatRoll } from "@/lib/trade-board";
import { cn } from "@/lib/utils";
import {
  buildWynnTooltipModel,
  MC_COLORS,
  type WynnTooltipLine,
  type WynnTooltipModel,
} from "@/lib/wynn-tooltip-data";
import type { OfficialItemData } from "@/app/items/[name]/types";

export type WynnItemTooltipProps = {
  /** Prebuilt line model. When omitted, the model is built from the raw inputs below. */
  model?: WynnTooltipModel;
  officialData?: OfficialItemData | null;
  displayName?: string;
  rarity?: string | null;
  statRolls?: TradeStatRoll[] | null;
  unidentified?: boolean;
  shinyStat?: string | null;
  rerollCount?: number | null;
  powderCount?: number;
  iconUrl?: string | null;
  showIcon?: boolean;
  className?: string;
};

const ADAPTIVE_COLORS = new Map<string, string>([
  [MC_COLORS.green, "var(--wynn-tooltip-green)"],
  [MC_COLORS.red, "var(--wynn-tooltip-red)"],
  [MC_COLORS.yellow, "var(--wynn-tooltip-yellow)"],
  [MC_COLORS.aqua, "var(--wynn-tooltip-aqua)"],
  [MC_COLORS.gold, "var(--wynn-tooltip-gold)"],
  [MC_COLORS.gray, "var(--wynn-tooltip-gray)"],
  [MC_COLORS.darkGray, "var(--wynn-tooltip-dark-gray)"],
  [MC_COLORS.white, "var(--wynn-tooltip-white)"],
  [MC_COLORS.darkGreen, "var(--wynn-tooltip-dark-green)"],
]);

function adaptiveColor(color: string): string {
  return ADAPTIVE_COLORS.get(color) ?? color;
}

function TooltipLine({ line }: { line: WynnTooltipLine }) {
  switch (line.kind) {
    case "name":
      return (
        <div className="text-center" style={{ color: line.color }}>
          {line.shiny ? <span style={{ color: adaptiveColor(MC_COLORS.gold) }}>✦ </span> : null}
          {line.text}
        </div>
      );

    case "shiny":
      return (
        <div className="text-center" style={{ color: adaptiveColor(MC_COLORS.gold) }}>
          {line.text}
        </div>
      );

    case "unidentified":
      return (
        <div className="text-center" style={{ color: adaptiveColor(MC_COLORS.gold) }}>
          Unidentified
        </div>
      );

    case "attack-speed":
      return <div style={{ color: adaptiveColor(MC_COLORS.gray) }}>{line.text}</div>;

    case "damage":
      return (
        <div
          className={cn(line.muted && "text-xs")}
          style={{ color: adaptiveColor(MC_COLORS.gray) }}
        >
          {line.glyph ? <span style={{ color: line.color }}>{line.glyph} </span> : null}
          <span style={{ color: adaptiveColor(line.muted ? MC_COLORS.gray : line.color) }}>
            {line.label}: {line.value}
          </span>
        </div>
      );

    case "defense":
      return (
        <div style={{ color: adaptiveColor(MC_COLORS.gray) }}>
          <span style={{ color: adaptiveColor(line.color) }}>{line.glyph} </span>
          {line.label}: {line.value}
        </div>
      );

    case "requirement":
      return <div style={{ color: adaptiveColor(MC_COLORS.gray) }}>{line.text}</div>;

    case "spacer":
      return <div className="h-2" aria-hidden="true" />;

    case "identification":
      return (
        <div style={{ color: adaptiveColor(MC_COLORS.gray) }}>
          <span style={{ color: adaptiveColor(line.muted ? MC_COLORS.darkGray : line.valueColor) }}>
            {line.valueText}
          </span>{" "}
          <span>{line.label}</span>
          {line.rollText ? (
            <span style={{ color: adaptiveColor(line.rollColor ?? MC_COLORS.gray) }}>
              {" "}{line.rollText}
            </span>
          ) : null}
        </div>
      );

    case "major-id":
      return (
        <div className="whitespace-normal break-words">
          <span style={{ color: adaptiveColor(MC_COLORS.aqua) }}>{line.name}</span>{" "}
          <span style={{ color: adaptiveColor(MC_COLORS.gray) }}>{line.description}</span>
        </div>
      );

    case "powder-slots":
      return <div style={{ color: adaptiveColor(MC_COLORS.gray) }}>{line.text}</div>;

    case "rarity":
      return (
        <div style={{ color: line.color }}>
          {line.text}
          {line.rerollText ? (
            <span style={{ color: adaptiveColor(MC_COLORS.gray) }}> {line.rerollText}</span>
          ) : null}
        </div>
      );

    case "lore":
      return (
        <div
          className="whitespace-normal break-words italic"
          style={{ color: adaptiveColor(MC_COLORS.darkGray) }}
        >
          {line.text}
        </div>
      );

    default:
      return null;
  }
}

export function WynnItemTooltip({
  model,
  officialData = null,
  displayName = "",
  rarity = null,
  statRolls = null,
  unidentified = false,
  shinyStat = null,
  rerollCount = null,
  powderCount = 0,
  iconUrl = null,
  showIcon = false,
  className,
}: WynnItemTooltipProps) {
  const resolvedModel = useMemo(() => {
    if (model) return model;
    return buildWynnTooltipModel({
      officialData,
      displayName,
      rarity,
      statRolls,
      unidentified,
      shinyStat,
      rerollCount,
      powderCount,
    });
  }, [
    model,
    officialData,
    displayName,
    rarity,
    statRolls,
    unidentified,
    shinyStat,
    rerollCount,
    powderCount,
  ]);

  return (
    <div
      className={cn(
        "wynn-item-tooltip font-minecraftia w-fit max-w-xs rounded-md border-2 bg-zinc-50 px-4 py-3 text-sm leading-relaxed shadow-sm dark:bg-zinc-950/95 dark:shadow-none",
        className
      )}
      style={{ borderColor: resolvedModel.rarityColor }}
    >
      {showIcon ? (
        <div className="mb-2 flex justify-center">
          <ItemIcon src={iconUrl} alt={resolvedModel.displayName} size="size-8" lazy />
        </div>
      ) : null}
      {resolvedModel.lines.map((line, index) => (
        <TooltipLine key={`${line.kind}-${index}`} line={line} />
      ))}
    </div>
  );
}
