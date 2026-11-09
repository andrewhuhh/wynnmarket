"use client";

import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface CopyableItemNameProps {
  name: string;
  className?: string;
}

export function CopyableItemName({ name, className }: CopyableItemNameProps) {
  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(name);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <h1 className={className}>
          <button
            type="button"
            className={cn("cursor-pointer text-left transition-opacity hover:opacity-70", "font-inherit")}
            onClick={handleClick}
          >
            {name}
          </button>
        </h1>
      </TooltipTrigger>
      <TooltipContent>Click to copy item name</TooltipContent>
    </Tooltip>
  );
}
