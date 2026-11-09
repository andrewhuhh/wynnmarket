"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseBrowser } from "@/lib/supabase-client";

export interface RawCharacter {
  type?: unknown;
  level?: unknown;
  nickname?: unknown;
  totalLevel?: unknown;
  playtime?: unknown;
}

export interface RawCharactersPayload {
  list?: Record<string, RawCharacter>;
  details?: Record<string, RawCharacter | null>;
}

export interface WynncraftCharacterOption {
  id: string;
  label: string;
  description: string;
  classType: string;
  level: number;
  isActive: boolean;
}

export interface WynncraftConnectionSummary {
  user_id: string;
  wynncraft_uuid: string;
  username: string;
  rank: string | null;
  support_rank: string | null;
  shortened_rank: string | null;
  player_head_url: string | null;
  guild_name: string | null;
  guild_prefix: string | null;
  active_character_uuid: string | null;
  active_character_type: string | null;
  active_character_level: number | null;
  active_character_total_level: number | null;
  total_level: number | null;
  content_completion: number | null;
  completed_quests: number | null;
  dungeons_total: number | null;
  raids_total: number | null;
  caves_total: number | null;
  lootruns_total: number | null;
  mobs_killed: number | null;
  chests_found: number | null;
  profile_synced_at: string | null;
  raw_characters: RawCharactersPayload | null;
}

const CONNECTION_CACHE_TTL_MS = 60_000;
const connectionCache = new Map<
  string,
  { connection: WynncraftConnectionSummary | null; timestamp: number }
>();
const connectionRequests = new Map<string, Promise<WynncraftConnectionSummary | null>>();

function formatClassName(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getCharacterValue(
  characterId: string,
  rawCharacters: RawCharactersPayload | null | undefined
): RawCharacter | null {
  return (
    rawCharacters?.details?.[characterId] ??
    rawCharacters?.list?.[characterId] ??
    null
  );
}

export function getWynncraftCharacterOptions(
  connection: WynncraftConnectionSummary | null
): WynncraftCharacterOption[] {
  const rawCharacters = connection?.raw_characters;
  if (!connection || !rawCharacters?.list) return [];

  return Object.keys(rawCharacters.list)
    .map((id) => {
      const character = getCharacterValue(id, rawCharacters);
      const classType = typeof character?.type === "string" ? character.type.toLowerCase() : null;
      const level = typeof character?.level === "number" ? character.level : null;
      const nickname =
        typeof character?.nickname === "string" && character.nickname.trim().length > 0
          ? character.nickname.trim()
          : null;

      if (!classType || level === null) return null;

      const classLabel = formatClassName(classType);
      return {
        id,
        label: nickname ? `${nickname} · ${classLabel}` : classLabel,
        description: `${connection.username} · Lvl. ${level}`,
        classType,
        level,
        isActive: connection.active_character_uuid === id,
      };
    })
    .filter((option): option is WynncraftCharacterOption => option !== null)
    .sort((left, right) => {
      if (left.isActive !== right.isActive) return left.isActive ? -1 : 1;
      if (left.level !== right.level) return right.level - left.level;
      return left.label.localeCompare(right.label);
    });
}

export function useWynncraftConnection() {
  const [session, setSession] = useState<Session | null>(null);
  const [connection, setConnection] = useState<WynncraftConnectionSummary | null>(null);
  const [loading, setLoading] = useState(Boolean(supabaseBrowser && isSupabaseConfigured));
  const authUserIdRef = useRef<string | null | undefined>(undefined);

  const loadConnection = useCallback(async (nextSession: Session | null) => {
    if (!supabaseBrowser || !nextSession) {
      setConnection(null);
      setLoading(false);
      return;
    }

    const userId = nextSession.user.id;
    const cached = connectionCache.get(userId);
    if (cached && Date.now() - cached.timestamp < CONNECTION_CACHE_TTL_MS) {
      setConnection(cached.connection);
      setLoading(false);
      return;
    }

    setLoading(true);

    let request = connectionRequests.get(userId);
    if (!request) {
      request = Promise.resolve(
        supabaseBrowser
          .from("wynncraft_connections")
          .select(
            "user_id,wynncraft_uuid,username,rank,support_rank,shortened_rank,player_head_url,guild_name,guild_prefix,active_character_uuid,active_character_type,active_character_level,active_character_total_level,total_level,content_completion,completed_quests,dungeons_total,raids_total,caves_total,lootruns_total,mobs_killed,chests_found,profile_synced_at,raw_characters"
          )
          .eq("user_id", userId)
          .maybeSingle()
      )
        .then(({ data, error }) => {
          if (error) {
            throw error;
          }

          return (data as WynncraftConnectionSummary | null) ?? null;
        })
        .finally(() => {
          connectionRequests.delete(userId);
        });
      connectionRequests.set(userId, request);
    }

    try {
      const nextConnection = await request;
      connectionCache.set(userId, { connection: nextConnection, timestamp: Date.now() });
      setConnection(nextConnection);
    } catch (error) {
      console.error("Failed to load Wynncraft connection:", error);
      setConnection(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabaseBrowser) {
      return;
    }

    let active = true;

    supabaseBrowser.auth.getSession().then(({ data }) => {
      if (!active) return;
      const nextUserId = data.session?.user.id ?? null;
      if (authUserIdRef.current === nextUserId) return;
      authUserIdRef.current = nextUserId;
      setSession(data.session);
      void loadConnection(data.session);
    });

    const {
      data: { subscription },
    } = supabaseBrowser.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      const nextUserId = nextSession?.user.id ?? null;
      if (authUserIdRef.current === nextUserId) return;
      authUserIdRef.current = nextUserId;
      setSession(nextSession);
      void loadConnection(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadConnection]);

  const characters = useMemo(() => getWynncraftCharacterOptions(connection), [connection]);

  return {
    authStatus: (loading ? "loading" : session ? "signed-in" : "signed-out") as
      | "loading"
      | "signed-in"
      | "signed-out",
    connection,
    characters,
    loading,
    isSignedIn: Boolean(session),
  };
}
