"use client";

import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-client";

export interface SavedItem {
  name: string;
  savedAt: string;
}

type AuthStatus = "loading" | "signed-in" | "signed-out" | "unconfigured";

const STORAGE_KEY = "wynnmarket:saved-items:v1";
const STORAGE_EVENT = "wynnmarket:saved-items-changed";
const MAX_SAVED_ITEMS = 100;

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function getMigrationKey(userId: string): string {
  return `wynnmarket:saved-items:migrated-user:${userId}`;
}

function isSavedItem(value: unknown): value is SavedItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SavedItem>;
  return typeof item.name === "string" && typeof item.savedAt === "string";
}

function dedupeItems(items: SavedItem[]): SavedItem[] {
  const seen = new Set<string>();

  return items
    .flatMap((item) => {
      const trimmedName = item.name.trim();
      const key = normalizeName(trimmedName);
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [{ name: trimmedName, savedAt: item.savedAt }];
    })
    .slice(0, MAX_SAVED_ITEMS);
}

function readStorage(): SavedItem[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return dedupeItems(parsed.filter(isSavedItem));
  } catch {
    return [];
  }
}

function writeStorage(items: SavedItem[]) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dedupeItems(items)));
    window.dispatchEvent(new Event(STORAGE_EVENT));
  } catch {
    // Browsers can deny localStorage in private or restricted contexts.
  }
}

function hasMigrationMarker(userId: string): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(getMigrationKey(userId)) === "true";
}

function setMigrationMarker(userId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(getMigrationKey(userId), "true");
}

function toSavedItem(row: { item_name: string; saved_at: string }): SavedItem {
  return {
    name: row.item_name,
    savedAt: row.saved_at,
  };
}

async function fetchRemoteSavedItems(): Promise<SavedItem[]> {
  if (!supabaseBrowser) return [];

  const { data, error } = await supabaseBrowser
    .from("saved_items")
    .select("item_name,saved_at")
    .order("saved_at", { ascending: false })
    .limit(MAX_SAVED_ITEMS);

  if (error) throw error;
  return dedupeItems((data ?? []).map(toSavedItem));
}

async function upsertRemoteSavedItems(userId: string, items: SavedItem[]) {
  if (!supabaseBrowser || items.length === 0) return;

  const rows = dedupeItems(items).map((item) => ({
    user_id: userId,
    item_key: normalizeName(item.name),
    item_name: item.name,
    saved_at: item.savedAt,
  }));

  const { error } = await supabaseBrowser
    .from("saved_items")
    .upsert(rows, { onConflict: "user_id,item_key" });

  if (error) throw error;
}

async function deleteRemoteSavedItem(userId: string, itemName: string) {
  if (!supabaseBrowser) return;

  const { error } = await supabaseBrowser
    .from("saved_items")
    .delete()
    .eq("user_id", userId)
    .eq("item_key", normalizeName(itemName));

  if (error) throw error;
}

async function clearRemoteSavedItems(userId: string) {
  if (!supabaseBrowser) return;

  const { error } = await supabaseBrowser
    .from("saved_items")
    .delete()
    .eq("user_id", userId);

  if (error) throw error;
}

function mergeItems(remoteItems: SavedItem[], localItems: SavedItem[]): SavedItem[] {
  return dedupeItems([...localItems, ...remoteItems]).sort(
    (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
  );
}

function clearSavedItems() {
  writeStorage([]);
}

export function useSavedItems() {
  const [items, setItems] = useState<SavedItem[]>([]);
  const [localItems, setLocalItems] = useState<SavedItem[]>([]);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [hasHydrated, setHasHydrated] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const authUserIdRef = useRef<string | null | undefined>(undefined);

  const loadSavedItems = useCallback(async (nextSession: Session | null) => {
    const nextLocalItems = readStorage();
    setLocalItems(nextLocalItems);
    sessionRef.current = nextSession;
    authUserIdRef.current = nextSession?.user.id ?? null;

    if (!supabaseBrowser) {
      setItems(nextLocalItems);
      setAuthStatus("unconfigured");
      setHasHydrated(true);
      return;
    }

    if (!nextSession?.user) {
      setItems(nextLocalItems);
      setAuthStatus("signed-out");
      setHasHydrated(true);
      return;
    }

    setAuthStatus("signed-in");
    setIsSyncing(true);

    try {
      const remoteItems = await fetchRemoteSavedItems();
      const shouldAutoImport =
        remoteItems.length === 0 &&
        nextLocalItems.length > 0 &&
        !hasMigrationMarker(nextSession.user.id);

      if (shouldAutoImport) {
        await upsertRemoteSavedItems(nextSession.user.id, nextLocalItems);
        setMigrationMarker(nextSession.user.id);
        setItems(nextLocalItems);
      } else {
        setItems(remoteItems);
      }
    } catch (error) {
      console.error("Failed to load saved items:", error);
      setItems([]);
    } finally {
      setIsSyncing(false);
      setHasHydrated(true);
    }
  }, []);

  // react-doctor-disable-next-line react-doctor/no-cascading-set-state -- Saved-items bootstrap hydrates local/auth state together after the first client frame.
  useEffect(() => {
    if (!supabaseBrowser) {
      const frame = requestAnimationFrame(() => {
        const nextLocalItems = readStorage();
        setLocalItems(nextLocalItems);
        setItems(nextLocalItems);
        setAuthStatus("unconfigured");
        setHasHydrated(true);
      });

      return () => cancelAnimationFrame(frame);
    }

    const client = supabaseBrowser;
    let active = true;

    const frame = requestAnimationFrame(() => {
      client.auth.getSession().then(({ data }) => {
        if (!active) {
          return;
        }

        const nextUserId = data.session?.user.id ?? null;
        if (authUserIdRef.current !== nextUserId) {
          void loadSavedItems(data.session);
        }
      });
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) {
        return;
      }

      const nextUserId = nextSession?.user.id ?? null;
      if (authUserIdRef.current !== nextUserId) {
        void loadSavedItems(nextSession);
      }
    });

    const refreshLocalItems = () => {
      const nextLocalItems = readStorage();
      setLocalItems(nextLocalItems);
      if (!sessionRef.current?.user) {
        setItems(nextLocalItems);
      }
    };

    window.addEventListener(STORAGE_EVENT, refreshLocalItems);
    window.addEventListener("storage", refreshLocalItems);

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      subscription.unsubscribe();
      window.removeEventListener(STORAGE_EVENT, refreshLocalItems);
      window.removeEventListener("storage", refreshLocalItems);
    };
  }, [loadSavedItems]);

  const savedNameKeys = useMemo(
    () => new Set(items.map((item) => normalizeName(item.name))),
    [items]
  );

  const localOnlyItems = useMemo(() => {
    const remoteKeys = new Set(items.map((item) => normalizeName(item.name)));
    return localItems.filter((item) => !remoteKeys.has(normalizeName(item.name)));
  }, [items, localItems]);

  const isSaved = useCallback(
    (name: string) => savedNameKeys.has(normalizeName(name)),
    [savedNameKeys]
  );

  const save = useCallback(
    async (name: string) => {
      const trimmedName = name.trim();
      const userId = sessionRef.current?.user?.id;
      if (!trimmedName || !userId) return false;

      const savedAt = new Date().toISOString();
      const nextItem = { name: trimmedName, savedAt };
      await upsertRemoteSavedItems(userId, [nextItem]);
      setItems((current) => dedupeItems([nextItem, ...current]));
      return true;
    },
    []
  );

  const remove = useCallback(async (name: string) => {
    const userId = sessionRef.current?.user?.id;
    if (!userId) return false;

    await deleteRemoteSavedItem(userId, name);
    setItems((current) => current.filter((item) => normalizeName(item.name) !== normalizeName(name)));
    return true;
  }, []);

  const clear = useCallback(async () => {
    if (sessionRef.current?.user) {
      await clearRemoteSavedItems(sessionRef.current.user.id);
      setItems([]);
      return;
    }

    clearSavedItems();
  }, []);

  const toggle = useCallback(
    async (name: string) => {
      if (!sessionRef.current?.user) return false;
      return isSaved(name) ? remove(name) : save(name);
    },
    [isSaved, remove, save]
  );

  const migrateLocalItems = useCallback(async () => {
    const userId = sessionRef.current?.user?.id;
    if (!userId || localOnlyItems.length === 0) return 0;

    setIsMigrating(true);
    try {
      await upsertRemoteSavedItems(userId, localOnlyItems);
      setMigrationMarker(userId);
      const mergedItems = mergeItems(items, localOnlyItems);
      setItems(mergedItems);
      return localOnlyItems.length;
    } finally {
      setIsMigrating(false);
    }
  }, [items, localOnlyItems]);

  return {
    items,
    localItems,
    localOnlyItems,
    hasHydrated,
    authStatus,
    isAuthenticated: authStatus === "signed-in",
    canWrite: authStatus === "signed-in",
    isSyncing,
    isMigrating,
    hasPendingLocalMigration: authStatus === "signed-in" && localOnlyItems.length > 0,
    isSaved,
    save,
    remove,
    clear,
    toggle,
    migrateLocalItems,
    count: items.length,
  };
}
