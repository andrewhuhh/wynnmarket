"use client";

import type { RaidpoolGambit } from "@/lib/wynnventory";
import { parseMinecraftText } from "@/lib/minecraft-text";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

interface RaidpoolGambitsProps {
  gambits: RaidpoolGambit[];
  isRefreshing?: boolean;
  className?: string;
}

function GambitDiamond({ color }: { color: string }) {
  return (
    <span className="relative flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
      <span
        className="size-3.5 rotate-45 rounded-[1px] border border-black/25"
        style={{
          backgroundColor: color,
          boxShadow: `inset 1px 1px 0 rgba(255,255,255,0.35), inset -1px -1px 0 rgba(0,0,0,0.2)`,
        }}
      />
    </span>
  );
}

export function RaidpoolGambits({
  gambits,
  isRefreshing = false,
  className,
}: RaidpoolGambitsProps) {
  if (gambits.length === 0) return null;

  const columnClass =
    gambits.length === 1
      ? "grid-cols-1"
      : gambits.length === 2
        ? "grid-cols-2"
        : gambits.length === 3
          ? "grid-cols-3"
          : "grid-cols-2 sm:grid-cols-4";

  return (
    <TooltipProvider delayDuration={200} skipDelayDuration={100}>
      <div
        className={cn(
          "overflow-hidden rounded-lg border border-border/60 bg-muted/20 transition-opacity",
          isRefreshing && "opacity-70",
          className
        )}
      >
        <div className={cn("grid divide-x divide-y divide-border/50", columnClass)}>
          {gambits.map((gambit) => {
            const accent = gambit.color.slice(0, 7);

            return (
              <Tooltip key={gambit.name}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() =>
                      trackEvent(
                        "raid_gambit_clicked",
                        { gambit_name: gambit.name },
                        { createPersonProfile: true }
                      )
                    }
                    className="flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center gap-1.5 px-2 py-2.5 text-center transition-colors hover:bg-muted/40"
                  >
                    <GambitDiamond color={accent} />
                    <span className="line-clamp-2 w-full text-xs font-medium leading-snug text-balance text-foreground">
                      {gambit.name}
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs space-y-1 p-2.5 text-left">
                  <p className="text-xs font-medium" style={{ color: accent }}>
                    {gambit.name}
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {gambit.description.map((line, index) => (
                      <span key={`${line}:${index === 0 ? "first" : "next"}`}>
                        {index > 0 ? " " : null}
                        {parseMinecraftText(line)}
                      </span>
                    ))}
                  </p>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
