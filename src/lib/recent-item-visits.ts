"use client";

import { useEffect, useState } from "react";

export interface RecentItemVisit {
  name: string;
  rarity: string | null;
  type: string | null;
  icon_format: string | null;
  icon_value: string | null;
  visitedAt: string;
}

const STORAGE_KEY = "wynnmarket:recent-item-visits:v1";
const STORAGE_EVENT = "wynnmarket:recent-item-visits-changed";
const MAX_RECENT_ITEM_VISITS = 12;

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function isRecentItemVisit(value: unknown): value is RecentItemVisit {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RecentItemVisit>;

  return (
    typeof item.name === "string" &&
    typeof item.visitedAt === "string" &&
    (typeof item.rarity === "string" || item.rarity === null) &&
    (typeof item.type === "string" || item.type === null) &&
    (typeof item.icon_format === "string" || item.icon_format === null) &&
    (typeof item.icon_value === "string" || item.icon_value === null)
  );
}

function dedupeVisits(items: RecentItemVisit[]): RecentItemVisit[] {
  const seen = new Set<string>();

  return items
    .toSorted(
      (a, b) =>
        new Date(b.visitedAt).getTime() - new Date(a.visitedAt).getTime()
    )
    .flatMap((item) => {
      const trimmedName = item.name.trim();
      const key = normalizeName(trimmedName);
      if (!key || seen.has(key)) return [];
      seen.add(key);

      return [{ ...item, name: trimmedName }];
    })
    .slice(0, MAX_RECENT_ITEM_VISITS);
}

export function readRecentItemVisits(): RecentItemVisit[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return dedupeVisits(parsed.filter(isRecentItemVisit));
  } catch {
    return [];
  }
}

function writeRecentItemVisits(items: RecentItemVisit[]) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dedupeVisits(items)));
    window.dispatchEvent(new Event(STORAGE_EVENT));
  } catch {
    // Browsers can deny localStorage in private or restricted contexts.
  }
}

export function recordRecentItemVisit(item: Omit<RecentItemVisit, "visitedAt">) {
  const trimmedName = item.name.trim();
  if (!trimmedName) return;

  const nextItem: RecentItemVisit = {
    ...item,
    name: trimmedName,
    visitedAt: new Date().toISOString(),
  };

  writeRecentItemVisits([nextItem, ...readRecentItemVisits()]);
}

export function useRecentItemVisits(limit = MAX_RECENT_ITEM_VISITS) {
  const [items, setItems] = useState<RecentItemVisit[]>([]);

  useEffect(() => {
    const refreshItems = () => {
      setItems(readRecentItemVisits().slice(0, limit));
    };

    refreshItems();
    window.addEventListener(STORAGE_EVENT, refreshItems);
    window.addEventListener("storage", refreshItems);

    return () => {
      window.removeEventListener(STORAGE_EVENT, refreshItems);
      window.removeEventListener("storage", refreshItems);
    };
  }, [limit]);

  return items;
}
