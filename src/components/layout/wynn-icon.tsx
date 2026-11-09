import Image from "next/image";
import { cn } from "@/lib/utils";

// Local currency icons from public folder
const UNIT_ICONS = {
  E: "/emerald/emerald.png",
  EB: "/emerald/block.png",
  LE: "/emerald/liquid.png",
  STK: "/emerald/stk.png",
  SBS: "/emerald/silverbull_share.png",
  COMP: "/emerald/emerald.png", // Composite uses Emerald icon
} as const;

export type EmeraldUnit = keyof typeof UNIT_ICONS;

interface WynnIconProps {
  /** Emerald unit (E, EB, LE, STK) */
  unit: EmeraldUnit;
  /** Size in pixels (default: 19) */
  size?: number;
  /** Additional CSS classes */
  className?: string;
}

export function WynnIcon({ unit, size = 19, className }: WynnIconProps) {
  const iconSrc = UNIT_ICONS[unit];

  return (
    <Image
      src={iconSrc}
      alt={unit}
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      style={{ imageRendering: unit === "SBS" ? "auto" : "pixelated" }}
    />
  );
}

