"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link as LinkIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { TradeSideBadge, TradeStatusBadge } from "@/components/trade/trade-badges";
import {
  TradeListingActionBar,
  TradeListingEditDialog,
  useTradeListingActions,
} from "@/components/trade/trade-listing-actions";
import { WynnItemTooltip } from "@/components/trade/wynn-item-tooltip";
import {
  formatExpiresIn,
  getPlayerHeadUrl,
  TRADE_PRICE_MODE_LABELS,
} from "@/components/trade/trade-utils";
import { getTradeSuggestedPrice } from "@/lib/trade-suggested-price";
import type { OfficialItemData } from "@/app/items/[name]/types";
import { trackEvent } from "@/lib/analytics";
import { copyToClipboard } from "@/lib/clipboard";
import { supabaseBrowser } from "@/lib/supabase-client";
import type { TradeListing } from "@/lib/trade-board";
import { cn, getRollClass, timeAgo } from "@/lib/utils";

interface TradeListingDetailProps {
  initialListing: TradeListing;
  officialData: OfficialItemData | null;
}

function CopyRow({
  label,
  value,
  method,
}: {
  label: string;
  value: string;
  method: "ingame" | "discord";
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyToClipboard(value);
    trackEvent("trade_contact_copied", { method });
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
          {value}
        </code>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={`Copy ${label}`}
          onClick={handleCopy}
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </Button>
      </div>
    </div>
  );
}

export function TradeListingDetail({ initialListing, officialData }: TradeListingDetailProps) {
  const router = useRouter();
  const [listing, setListing] = useState(initialListing);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [editListing, setEditListing] = useState<TradeListing | null>(null);

  useEffect(() => {
    trackEvent("trade_listing_viewed", { listing_id: initialListing.id, side: initialListing.side });
  }, [initialListing.id, initialListing.side]);

  useEffect(() => {
    if (!supabaseBrowser) return;
    let active = true;

    supabaseBrowser.auth.getSession().then(({ data }) => {
      if (active) setSessionUserId(data.session?.user.id ?? null);
    });
    const {
      data: { subscription },
    } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      if (active) setSessionUserId(session?.user.id ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const { pendingId, runAction, runEdit } = useTradeListingActions({
    source: "trade_detail",
    onUpdated: setListing,
    onDeleted: () => router.push("/trade"),
  });

  const isOwner = sessionUserId !== null && sessionUserId === listing.user_id;
  const isSell = listing.side === "sell";
  const suggestion = getTradeSuggestedPrice(listing);
  const showMarketContext =
    isSell && listing.price !== null && suggestion !== null;
  const deltaPercent =
    showMarketContext && listing.price !== null && suggestion !== null
      ? ((listing.price - suggestion.price) / suggestion.price) * 100
      : null;
  const suggestedLabel = "Suggested price";

  const handleShare = () => {
    void copyToClipboard(window.location.href);
    trackEvent("trade_listing_shared", { listing_id: listing.id });
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="flex justify-center lg:block">
        <WynnItemTooltip
          officialData={officialData}
          displayName={listing.display_name}
          rarity={listing.rarity}
          statRolls={listing.stat_rolls}
          unidentified={listing.unidentified}
          shinyStat={listing.shiny_stat}
          rerollCount={listing.reroll_count}
          iconUrl={listing.icon_url}
          showIcon
          className="lg:sticky lg:top-[calc(var(--announcement-height)+1.5rem)]"
        />
      </div>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <TradeSideBadge side={listing.side} />
          {typeof listing.overall_roll === "number" ? (
            <Badge
              variant="outline"
              className={cn("tabular-nums", getRollClass(listing.overall_roll))}
            >
              Overall roll {Math.round(listing.overall_roll)}%
            </Badge>
          ) : null}
          {listing.status !== "active" ? <TradeStatusBadge status={listing.status} /> : null}
          {listing.amount > 1 ? (
            <Badge variant="secondary" className="tabular-nums">
              ×{listing.amount.toLocaleString("en-US")}
            </Badge>
          ) : null}
        </div>

        <div className="rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {listing.price_mode === "offers" || listing.price === null ? (
              <span className="text-2xl font-bold text-muted-foreground">
                {TRADE_PRICE_MODE_LABELS[listing.price_mode]}
              </span>
            ) : (
              <PriceDisplay price={listing.price} className="text-2xl font-bold" iconSize={24} copyable />
            )}
          </div>
          {suggestion ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{suggestedLabel}</span>
              <PriceDisplay price={suggestion.price} iconSize={14} className="text-sm" copyable />
              {showMarketContext && deltaPercent !== null ? (
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    deltaPercent <= 0 ? "text-price-positive" : "text-price-negative"
                  )}
                >
                  {deltaPercent > 0 ? "+" : ""}
                  {deltaPercent.toFixed(1)}%
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border bg-card p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Image
                src={getPlayerHeadUrl(listing.lister_uuid)}
                alt=""
                width={32}
                height={32}
                className="size-8 shrink-0 rounded-sm [image-rendering:pixelated]"
                unoptimized
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{listing.lister_username}</span>
                  {listing.lister_rank ? (
                    <Badge variant="secondary" className="text-[10px] uppercase">
                      {listing.lister_rank}
                    </Badge>
                  ) : null}
                </div>
                <Link
                  href={`/trade?lister=${encodeURIComponent(listing.lister_uuid)}`}
                  className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                >
                  View all listings
                </Link>
              </div>
            </div>
          </div>
          <div className="space-y-3">
            {listing.contact_ingame ? (
              <CopyRow
                label="In-game"
                value={`/msg ${listing.lister_username} ${listing.display_name} on wynnventory`}
                method="ingame"
              />
            ) : null}
            {listing.contact_discord ? (
              <CopyRow label="Discord" value={listing.contact_discord} method="discord" />
            ) : null}
          </div>
        </div>

        {listing.note ? (
          <div className="rounded-lg border bg-card p-4">
            <div className="mb-1 text-xs text-muted-foreground">Note</div>
            <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
              {listing.note}
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span>Listed {timeAgo(listing.created_at)}</span>
          {listing.bumped_at ? <span>Bumped {timeAgo(listing.bumped_at)}</span> : null}
          <span>Expires in {formatExpiresIn(listing.expires_at)}</span>
        </div>

        {isOwner ? (
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <TradeListingActionBar
              listing={listing}
              pending={pendingId === listing.id}
              onAction={(target, action) => void runAction(target, action)}
              onEdit={setEditListing}
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="gap-1.5"
              onClick={handleShare}
            >
              <LinkIcon className="size-3" />
              Copy link
            </Button>
          </div>
        ) : null}
      </div>

      <TradeListingEditDialog
        listing={editListing}
        onOpenChange={(open) => {
          if (!open) setEditListing(null);
        }}
        onSubmit={runEdit}
      />
    </div>
  );
}
