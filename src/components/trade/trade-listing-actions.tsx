"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { trackEvent } from "@/lib/analytics";
import {
  isGearTypeString,
  TRADE_BUMP_COOLDOWN_HOURS,
  TRADE_NOTE_MAX,
  TRADE_PRICE_MODES,
  validateDiscordHandle,
  type TradeListing,
  type TradePriceMode,
} from "@/lib/trade-board";
import { cn } from "@/lib/utils";
import {
  formatCooldown,
  getAccessToken,
  getBumpCooldownRemainingMs,
  parseEmeraldPriceInput,
  TRADE_PRICE_MODE_SHORT_LABELS,
} from "@/components/trade/trade-utils";
import { getTradeSuggestedPrice } from "@/lib/trade-suggested-price";

export type TradeListingAction = "bump" | "sold" | "cancel" | "relist" | "delete";

interface UseTradeListingActionsOptions {
  source: string;
  onUpdated: (listing: TradeListing) => void;
  onDeleted: (listingId: string) => void;
}

interface ApiListingResponse {
  listing?: TradeListing;
  error?: string;
  retryAfterSeconds?: number;
}

export function useTradeListingActions({
  source,
  onUpdated,
  onDeleted,
}: UseTradeListingActionsOptions) {
  const [pendingId, setPendingId] = useState<string | null>(null);

  const runAction = useCallback(
    async (listing: TradeListing, action: TradeListingAction) => {
      const token = await getAccessToken();
      if (!token) {
        toast.error("Sign in to manage listings.");
        return false;
      }

      setPendingId(listing.id);
      trackEvent("trade_mine_action", { action, listing_id: listing.id, source });

      try {
        const response = await fetch(`/api/trade/listings/${listing.id}`, {
          method: action === "delete" ? "DELETE" : "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: action === "delete" ? undefined : JSON.stringify({ action }),
        });
        const payload = (await response.json().catch(() => null)) as ApiListingResponse | null;

        if (!response.ok) {
          toast.error(payload?.error ?? "Action failed.");
          return false;
        }

        if (action === "delete") {
          onDeleted(listing.id);
          toast.success("Listing deleted");
        } else if (payload?.listing) {
          onUpdated(payload.listing);
          toast.success(
            action === "bump"
              ? "Listing bumped"
              : action === "sold"
                ? "Marked as sold"
                : action === "cancel"
                  ? "Listing cancelled"
                  : "Listing relisted"
          );
        }
        return true;
      } catch {
        toast.error("Action failed.");
        return false;
      } finally {
        setPendingId(null);
      }
    },
    [onDeleted, onUpdated, source]
  );

  const runEdit = useCallback(
    async (listing: TradeListing, update: Record<string, unknown>) => {
      const token = await getAccessToken();
      if (!token) {
        toast.error("Sign in to manage listings.");
        return false;
      }

      setPendingId(listing.id);
      trackEvent("trade_mine_action", { action: "edit", listing_id: listing.id, source });

      try {
        const response = await fetch(`/api/trade/listings/${listing.id}`, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "update", ...update }),
        });
        const payload = (await response.json().catch(() => null)) as ApiListingResponse | null;

        if (!response.ok) {
          toast.error(payload?.error ?? "Failed to update listing.");
          return false;
        }

        if (payload?.listing) {
          onUpdated(payload.listing);
        }
        toast.success("Listing updated");
        return true;
      } catch {
        toast.error("Failed to update listing.");
        return false;
      } finally {
        setPendingId(null);
      }
    },
    [onUpdated, source]
  );

  return { pendingId, runAction, runEdit };
}

interface TradeListingActionBarProps {
  listing: TradeListing;
  pending: boolean;
  onAction: (listing: TradeListing, action: TradeListingAction) => void;
  onEdit: (listing: TradeListing) => void;
  className?: string;
}

export function TradeListingActionBar({
  listing,
  pending,
  onAction,
  onEdit,
  className,
}: TradeListingActionBarProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isActive = listing.status === "active" && new Date(listing.expires_at) > new Date();
  const bumpRemainingMs = getBumpCooldownRemainingMs(
    listing.bumped_at,
    listing.created_at,
    TRADE_BUMP_COOLDOWN_HOURS
  );
  const bumpDisabled = pending || bumpRemainingMs > 0;

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {isActive ? (
        <>
          {bumpRemainingMs > 0 ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button type="button" variant="outline" size="xs" disabled aria-disabled="true">
                    Bump
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>Bump available in {formatCooldown(bumpRemainingMs)}</TooltipContent>
            </Tooltip>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={bumpDisabled}
              onClick={() => onAction(listing, "bump")}
            >
              Bump
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={pending}
            onClick={() => onAction(listing, "sold")}
          >
            Mark sold
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={pending}
            onClick={() => onAction(listing, "cancel")}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={pending}
            onClick={() => onEdit(listing)}
          >
            Edit
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={pending}
          onClick={() => onAction(listing, "relist")}
        >
          Relist
        </Button>
      )}
      <Button
        type="button"
        variant={confirmDelete ? "destructive" : "ghost"}
        size="xs"
        disabled={pending}
        className={cn(!confirmDelete && "text-muted-foreground hover:text-destructive")}
        onBlur={() => setConfirmDelete(false)}
        onClick={() => {
          if (!confirmDelete) {
            setConfirmDelete(true);
            return;
          }
          setConfirmDelete(false);
          onAction(listing, "delete");
        }}
      >
        {confirmDelete ? "Confirm delete" : "Delete"}
      </Button>
    </div>
  );
}

interface TradeListingEditDialogProps {
  listing: TradeListing | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (listing: TradeListing, update: Record<string, unknown>) => Promise<boolean>;
}

export function TradeListingEditDialog({
  listing,
  onOpenChange,
  onSubmit,
}: TradeListingEditDialogProps) {
  return (
    <Dialog open={listing !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit listing</DialogTitle>
        </DialogHeader>
        {listing ? (
          <TradeListingEditForm
            key={listing.id}
            listing={listing}
            onClose={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TradeListingEditForm({
  listing,
  onClose,
  onSubmit,
}: {
  listing: TradeListing;
  onClose: () => void;
  onSubmit: (listing: TradeListing, update: Record<string, unknown>) => Promise<boolean>;
}) {
  const [priceInput, setPriceInput] = useState(
    listing.price !== null ? String(listing.price) : ""
  );
  const [priceMode, setPriceMode] = useState<TradePriceMode>(listing.price_mode);
  const [contactIngame, setContactIngame] = useState(listing.contact_ingame);
  const [discordInput, setDiscordInput] = useState(listing.contact_discord ?? "");
  const [noteInput, setNoteInput] = useState(listing.note ?? "");
  const [amountInput, setAmountInput] = useState(String(listing.amount));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isGear = isGearTypeString(listing.type);
  const parsedPrice = priceMode === "offers" ? null : parseEmeraldPriceInput(priceInput);
  const suggestion = getTradeSuggestedPrice(listing);
  const suggestedLabel = "Suggested price";

  async function handleSubmit() {
    setError(null);

    if (priceMode !== "offers" && parsedPrice === null) {
      setError("Enter a price (e.g. 2.5stx, 90le, 12eb) or switch to Offers.");
      return;
    }

    const trimmedDiscord = discordInput.trim();
    const normalizedDiscord = trimmedDiscord ? validateDiscordHandle(trimmedDiscord) : null;
    if (trimmedDiscord && !normalizedDiscord) {
      setError("Discord handle looks invalid.");
      return;
    }
    if (!contactIngame && !normalizedDiscord) {
      setError("Provide at least one contact method.");
      return;
    }

    const amount = Number.parseInt(amountInput, 10);
    if (!isGear && (!Number.isFinite(amount) || amount < 1)) {
      setError("Amount must be at least 1.");
      return;
    }

    const update: Record<string, unknown> = {
      price: priceMode === "offers" ? null : parsedPrice,
      priceMode,
      contactIngame,
      contactDiscord: normalizedDiscord,
      note: noteInput.trim() || null,
    };
    if (!isGear && amount !== listing.amount) {
      update.amount = amount;
    }

    setSaving(true);
    const success = await onSubmit(listing, update);
    setSaving(false);
    if (success) {
      onClose();
    }
  }

  return (
    <>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label>Price mode</Label>
          <div className="flex gap-1.5">
            {TRADE_PRICE_MODES.map((mode) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={priceMode === mode ? "default" : "outline"}
                onClick={() => setPriceMode(mode)}
              >
                {TRADE_PRICE_MODE_SHORT_LABELS[mode]}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="trade-edit-price">Price</Label>
          <Input
            id="trade-edit-price"
            value={priceInput}
            disabled={priceMode === "offers"}
            placeholder="2.5stx / 90le / 12eb / 500"
            onChange={(event) => setPriceInput(event.target.value)}
            className="tabular-nums"
          />
          {priceMode !== "offers" && parsedPrice !== null ? (
            <div className="text-xs text-muted-foreground">
              = <PriceDisplay price={parsedPrice} iconSize={12} className="text-xs" />
            </div>
          ) : null}
          {suggestion ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{suggestedLabel}</span>
              <PriceDisplay price={suggestion.price} iconSize={12} className="text-xs" copyable />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={priceMode === "offers"}
                onClick={() => setPriceInput(String(suggestion.price))}
              >
                Use
              </Button>
            </div>
          ) : null}
        </div>
        {!isGear ? (
          <div className="space-y-2">
            <Label htmlFor="trade-edit-amount">Amount</Label>
            <Input
              id="trade-edit-amount"
              type="number"
              min={1}
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              className="w-28 tabular-nums"
            />
          </div>
        ) : null}
        <div className="space-y-2">
          <Label>Contact</Label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={contactIngame}
              onCheckedChange={(checked) => setContactIngame(checked === true)}
            />
            In-game ({listing.lister_username})
          </label>
          <Input
            value={discordInput}
            placeholder="Discord handle (optional)"
            maxLength={40}
            onChange={(event) => setDiscordInput(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="trade-edit-note">Note</Label>
            <span className="text-xs text-muted-foreground tabular-nums">
              {noteInput.length}/{TRADE_NOTE_MAX}
            </span>
          </div>
          <Textarea
            id="trade-edit-note"
            value={noteInput}
            maxLength={TRADE_NOTE_MAX}
            rows={3}
            onChange={(event) => setNoteInput(event.target.value)}
          />
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={saving} onClick={() => void handleSubmit()}>
          {saving ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}
