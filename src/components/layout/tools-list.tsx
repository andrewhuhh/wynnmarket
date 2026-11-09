"use client";

import { type ReactNode } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { useTools } from "@/components/layout/tools-context";
import { useCurrency } from "@/lib/currency";
import { formatPriceWithCurrency } from "@/lib/currency-utils";
import { trackEvent } from "@/lib/analytics";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Utility tools shown in the sidebar and mobile app menu.
 * Page navigation (Market, Loot/ Raid pools) lives in AppNavigation.
 */
export const TOOLS_TOTAL = 2;

interface ToolsListProps {
  /** Called right before a tool action runs — used to close a parent menu. */
  onActionStart?: () => void;
  className?: string;
  /** Override the per-tile layout (defaults to a vertical stack). */
  itemClassName?: string;
  compact?: boolean;
  card?: boolean;
  showDescription?: boolean;
  railExpanded?: boolean;
  railHoverEnabled?: boolean;
  railTooltips?: boolean;
}

export function ToolsList({
  onActionStart,
  className,
  itemClassName,
  compact = false,
  card = false,
  showDescription = true,
  railExpanded = false,
  railHoverEnabled = false,
  railTooltips = false,
}: ToolsListProps) {
  const { openWynnbuilder, openSilverbull } = useTools();
  const { emeraldsPerSilverbullShare } = useCurrency();
  const silverbullSharePrice = formatPriceWithCurrency(
    emeraldsPerSilverbullShare,
    "emeralds",
    "COMP"
  );

  return (
    <div className={cn(className ?? "space-y-2")}>
      <ActionToolButton
        icon={
          <Image
            src="/category-icons/wynnbuilder.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        title="Wynnbuilder"
        description="Decode & price builds"
        shortcut="I"
        compact={compact}
        card={card}
        showDescription={showDescription}
        railExpanded={railExpanded}
        railHoverEnabled={railHoverEnabled}
        railTooltips={railTooltips}
        onActivate={() => {
          trackEvent(
            "tool_opened",
            { tool: "wynnbuilder_import" },
            { createPersonProfile: true }
          );
          onActionStart?.();
          openWynnbuilder();
        }}
        className={itemClassName}
      />
      <ActionToolButton
        icon={
          <Image
            src="/emerald/silverbull_share.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        title={silverbullSharePrice}
        description="Silverbull Share Price"
        shortcut="B"
        compact={compact}
        card={card}
        showDescription={showDescription}
        railExpanded={railExpanded}
        railHoverEnabled={railHoverEnabled}
        railTooltips={railTooltips}
        onActivate={() => {
          trackEvent(
            "tool_opened",
            { tool: "silverbull_share_price" },
            { createPersonProfile: true }
          );
          onActionStart?.();
          openSilverbull();
        }}
        className={itemClassName}
      />
    </div>
  );
}

interface ToolTileProps {
  icon: ReactNode;
  title: string;
  description: string;
  className?: string;
  compact?: boolean;
  card?: boolean;
  showDescription?: boolean;
  shortcut?: string;
  railExpanded?: boolean;
  railHoverEnabled?: boolean;
  railTooltips?: boolean;
}

const TOOL_TILE_BASE =
  "flex w-full items-center gap-3 rounded-md border border-border bg-background px-3 py-2.5 text-left transition-colors hover:bg-accent cursor-pointer";

function ToolTileContent({
  icon,
  title,
  description,
  compact = false,
  card = false,
  showDescription = true,
  railExpanded = false,
  railHoverEnabled = false,
}: ToolTileProps) {
  if (compact) {
    return (
      <>
        <div className="flex size-8 shrink-0 items-center justify-center">{icon}</div>
        <span
          aria-hidden="true"
          className={cn(
            "min-w-0 truncate opacity-0 transition-opacity duration-150",
            railExpanded && "opacity-100",
            railHoverEnabled && "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
          )}
        >
          {title}
        </span>
      </>
    );
  }

  if (card) {
    return (
      <>
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10">
          {icon}
        </div>
        <div className="min-w-0 space-y-1">
          <div className="line-clamp-2 text-xs font-medium leading-4">{title}</div>
          {showDescription ? (
            <div className="line-clamp-2 text-[10px] leading-4 text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{title}</div>
        {showDescription ? (
          <div className="text-xs text-muted-foreground">{description}</div>
        ) : null}
      </div>
    </>
  );
}

interface ActionToolButtonProps extends ToolTileProps {
  onActivate: () => void;
}

function ActionToolButton({
  icon,
  title,
  description,
  onActivate,
  className,
  compact = false,
  card = false,
  showDescription = true,
  shortcut,
  railExpanded = false,
  railHoverEnabled = false,
  railTooltips = false,
}: ActionToolButtonProps) {
  const button = (
    <button
      type="button"
      onClick={onActivate}
      aria-label={compact ? title : undefined}
      data-rail-shortcut={compact ? shortcut?.toLowerCase() : undefined}
      className={cn(
        TOOL_TILE_BASE,
        compact &&
          "h-8 w-8 max-w-full gap-2 overflow-hidden rounded-md border-0 bg-transparent px-0 py-0 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        compact && railExpanded && "w-full",
        compact && railHoverEnabled && "group-hover/app-rail:w-full group-focus-within/app-rail:w-full",
        card && "min-h-24 flex-col items-start justify-start gap-2 p-3",
        className
      )}
    >
      <ToolTileContent
        icon={icon}
        title={title}
        description={description}
        compact={compact}
        card={card}
        showDescription={showDescription}
        railExpanded={railExpanded}
        railHoverEnabled={railHoverEnabled}
      />
    </button>
  );

  if (!compact || !railTooltips) {
    return button;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} className="flex items-center gap-3">
        <span>{title}</span>
        {shortcut ? (
          <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {shortcut}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}
