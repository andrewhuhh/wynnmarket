"use client";

import type { MouseEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { trackEvent } from "@/lib/analytics";
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { cn, getRarityTextClass } from "@/lib/utils";
import { useSavedItems } from "@/lib/saved-items";

interface SaveItemButtonProps {
  itemName: string;
  itemRarity?: string | null;
  className?: string;
  savedClassName?: string;
  showLabel?: boolean;
  size?: "sm" | "default" | "icon-sm" | "icon" | "icon-lg";
}

export function SaveItemButton({
  itemName,
  itemRarity,
  className,
  savedClassName,
  showLabel = false,
  size = showLabel ? "sm" : "icon-lg",
}: SaveItemButtonProps) {
  const router = useRouter();
  const { canWrite, hasHydrated, isSaved, toggle } = useSavedItems();
  const saved = hasHydrated && isSaved(itemName);
  const label = canWrite
    ? saved
      ? `Remove ${itemName} from saved items`
      : `Save ${itemName}`
    : "Sign in to save items";

  if (!canWrite && !signInEnabled) return null;

  async function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();

    if (!canWrite) {
      toast.info("Sign in to save items", {
        description: `Use ${platformSignInEnabled ? "your Minecraft player" : "Google or Discord"} to save items to your account.`,
        action: {
          label: "Sign in/up",
          onClick: () => requestAuthDialog("save_item_toast"),
        },
      });
      trackEvent(
        "saved_item_auth_required",
        {
          item_name: itemName,
          item_rarity: itemRarity ?? null,
        }
      );
      return;
    }

    const wasSaved = isSaved(itemName);
    const didToggle = await toggle(itemName);
    if (!didToggle) return;

    trackEvent(
      "saved_item_toggled",
      {
        action: wasSaved ? "removed" : "added",
        item_name: itemName,
        item_rarity: itemRarity ?? null,
      }
    );
    toast.success(wasSaved ? "Removed from watchlist" : "Added to watchlist", {
      description: (
        <span
          className={cn(
            "font-semibold",
            getRarityTextClass(itemRarity)
          )}
        >
          {itemName}
        </span>
      ),
      action: {
        label: "View saved",
        onClick: () => router.push("/?tab=saved"),
      },
    });
  }

  const button = (
    <Button
      type="button"
      variant="outline"
      size={size}
      aria-pressed={saved}
      aria-label={label}
      className={cn(
        "shrink-0",
        !showLabel && "rounded-xl",
        saved && "border-foreground bg-foreground text-background hover:bg-foreground/90 hover:text-background",
        !canWrite && "opacity-80",
        className,
        saved && savedClassName
      )}
      onClick={handleClick}
    >
      <Image
        src="/category-icons/heart.png"
        alt=""
        width={20}
        height={20}
        className={cn("size-5 object-contain [image-rendering:pixelated]", !saved && "opacity-70")}
        aria-hidden="true"
      />
      {showLabel ? <span>{saved ? "Saved" : "Save"}</span> : null}
    </Button>
  );

  if (showLabel) {
    return button;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
