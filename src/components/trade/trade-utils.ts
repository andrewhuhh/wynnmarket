"use client";

import { supabaseBrowser } from "@/lib/supabase-client";
import type { OfficialItemData } from "@/app/items/[name]/types";
import type { TradePriceMode } from "@/lib/trade-board";
import type { PriceModel } from "@/lib/price-prediction";

export const EMERALDS_PER_STX = 262_144;
export const EMERALDS_PER_LE = 4_096;
export const EMERALDS_PER_EB = 64;

export async function getAccessToken(): Promise<string | null> {
  if (!supabaseBrowser) return null;
  const { data } = await supabaseBrowser.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Parses trader shorthand into base emeralds. Accepts suffixed input like
 * `2.5stx`, `90le`, `12eb`, `500e`, or a plain emerald number.
 */
export function parseEmeraldPriceInput(value: string): number | null {
  const normalized = value.trim().toLowerCase().replace(/,/g, "");
  if (!normalized) return null;

  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(stx|st|le|eb|e)?$/);
  if (!match) return null;

  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;

  const unit = match[2] ?? "e";
  const multiplier =
    unit === "stx" || unit === "st"
      ? EMERALDS_PER_STX
      : unit === "le"
        ? EMERALDS_PER_LE
        : unit === "eb"
          ? EMERALDS_PER_EB
          : 1;

  const emeralds = Math.round(amount * multiplier);
  return emeralds > 0 ? emeralds : null;
}

export const TRADE_PRICE_MODE_LABELS: Record<TradePriceMode, string> = {
  fixed: "Fixed",
  negotiable: "Or best offer",
  offers: "Open to offers",
};

export const TRADE_PRICE_MODE_SHORT_LABELS: Record<TradePriceMode, string> = {
  fixed: "Fixed",
  negotiable: "OBO",
  offers: "Offers",
};

export function formatExpiresIn(expiresAt: string): string {
  const remainingMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "expired";

  const totalHours = Math.floor(remainingMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (totalHours > 0) return `${totalHours}h`;
  return `${Math.max(1, Math.floor(remainingMs / 60_000))}m`;
}

/** Remaining bump cooldown in ms, 0 when the listing can be bumped now. */
export function getBumpCooldownRemainingMs(
  bumpedAt: string | null,
  createdAt: string,
  cooldownHours: number
): number {
  const lastBumpMs = new Date(bumpedAt ?? createdAt).getTime();
  const cooldownMs = cooldownHours * 3_600_000;
  return Math.max(0, lastBumpMs + cooldownMs - Date.now());
}

export function formatCooldown(remainingMs: number): string {
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function getPlayerHeadUrl(uuid: string): string {
  return `https://mc-heads.net/avatar/${encodeURIComponent(uuid)}/96`;
}

export interface TradeResolvedItem {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  avg_30d: number | null;
  official_data: OfficialItemData | null;
  price_model: PriceModel | null;
  display_name: string;
  icon_url: string | null;
}

const officialItemCache = new Map<string, Promise<TradeResolvedItem | null>>();

/** Resolves an item (incl. official_data) by display name via the trade items endpoint. */
export function fetchTradeItem(displayName: string): Promise<TradeResolvedItem | null> {
  const key = displayName.trim().toLowerCase();
  const cached = officialItemCache.get(key);
  if (cached) return cached;

  const request = fetch(`/api/trade/items?name=${encodeURIComponent(displayName)}`)
    .then(async (response) => {
      if (!response.ok) return null;
      const payload = (await response.json()) as { item?: TradeResolvedItem };
      return payload.item ?? null;
    })
    .catch(() => {
      officialItemCache.delete(key);
      return null;
    });

  officialItemCache.set(key, request);
  return request;
}
