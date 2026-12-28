const WYNNCRAFT_PLAYER_API_BASE = "https://api.wynncraft.com/v3/player";

interface WynncraftPlayerResponse {
  username?: unknown;
  uuid?: unknown;
  online?: unknown;
  server?: unknown;
  avatar?: unknown;
  activeCharacter?: unknown;
  firstJoin?: unknown;
  lastJoin?: unknown;
  rank?: unknown;
  supportRank?: unknown;
  shortenedRank?: unknown;
  rankBadge?: unknown;
  guild?: unknown;
  globalData?: {
    totalLevel?: unknown;
    contentCompletion?: unknown;
    completedQuests?: unknown;
    dungeons?: { total?: unknown };
    raids?: { total?: unknown };
    caves?: unknown;
    lootruns?: unknown;
    mobsKilled?: unknown;
    chestsFound?: unknown;
  };
}

interface WynncraftCharacterSummary {
  type?: unknown;
  level?: unknown;
  totalLevel?: unknown;
  playtime?: unknown;
}

type WynncraftCharactersResponse = Record<string, WynncraftCharacterSummary>;

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asIsoDate(value: unknown): string | null {
  const stringValue = asString(value);
  if (!stringValue) return null;

  const date = new Date(stringValue);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function getMinecraftHeadUrl(uuid: string) {
  return `https://mc-heads.net/avatar/${encodeURIComponent(uuid)}/96`;
}

function getGuildValue(guild: unknown, key: "name" | "prefix"): string | null {
  if (!guild || typeof guild !== "object") return null;

  const value = (guild as Record<string, unknown>)[key];
  return asString(value);
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Wynncraft API request failed with ${response.status}.`);
  }

  return (await response.json()) as T;
}

/** Rank, guild, characters and so on, without the parts that say who the player is. The platform has proven those. */
export async function fetchWynncraftProfileDetails(uuid: string) {
  const details: Partial<Awaited<ReturnType<typeof fetchWynncraftProfileSnapshot>>> = await fetchWynncraftProfileSnapshot(uuid);
  delete details.wynncraft_uuid;
  delete details.username;
  return details;
}

export async function fetchWynncraftProfileSnapshot(uuid: string) {
  const playerUrl = `${WYNNCRAFT_PLAYER_API_BASE}/${encodeURIComponent(uuid)}`;
  const charactersUrl = `${playerUrl}/characters`;
  const [player, characters] = await Promise.all([
    fetchJson<WynncraftPlayerResponse>(playerUrl),
    fetchJson<WynncraftCharactersResponse>(charactersUrl),
  ]);

  const activeCharacterUuid = asString(player.activeCharacter);
  const characterDetailsEntries = await Promise.all(
    Object.keys(characters).map(async (characterUuid) => {
      try {
        const detail = await fetchJson<unknown>(
          `${charactersUrl}/${encodeURIComponent(characterUuid)}`
        );
        return [characterUuid, detail] as const;
      } catch (error) {
        console.warn(`Failed to fetch Wynncraft character detail for ${characterUuid}:`, error);
        return [characterUuid, null] as const;
      }
    })
  );
  const characterDetails = Object.fromEntries(characterDetailsEntries);
  const activeCharacter = (
    (activeCharacterUuid ? characterDetails[activeCharacterUuid] : null) ??
    (activeCharacterUuid ? characters[activeCharacterUuid] : null)
  ) as WynncraftCharacterSummary | null;

  const resolvedUuid = asString(player.uuid) ?? uuid;
  const rawAvatarUrl = asString(player.avatar);
  const avatarUrl = rawAvatarUrl?.startsWith("https://") ? rawAvatarUrl : null;
  const now = new Date().toISOString();

  return {
    username: asString(player.username),
    wynncraft_uuid: resolvedUuid,
    rank: asString(player.rank),
    support_rank: asString(player.supportRank),
    shortened_rank: asString(player.shortenedRank),
    rank_badge: asString(player.rankBadge),
    avatar_url: avatarUrl,
    player_head_url: getMinecraftHeadUrl(resolvedUuid),
    online: asBoolean(player.online),
    server: asString(player.server),
    first_join: asIsoDate(player.firstJoin),
    last_join: asIsoDate(player.lastJoin),
    guild_name: getGuildValue(player.guild, "name"),
    guild_prefix: getGuildValue(player.guild, "prefix"),
    active_character_uuid: activeCharacterUuid,
    active_character_type: asString(activeCharacter?.type),
    active_character_level: asNumber(activeCharacter?.level),
    active_character_total_level: asNumber(activeCharacter?.totalLevel),
    active_character_playtime: asNumber(activeCharacter?.playtime),
    total_level: asNumber(player.globalData?.totalLevel),
    content_completion: asNumber(player.globalData?.contentCompletion),
    completed_quests: asNumber(player.globalData?.completedQuests),
    dungeons_total: asNumber(player.globalData?.dungeons?.total),
    raids_total: asNumber(player.globalData?.raids?.total),
    caves_total: asNumber(player.globalData?.caves),
    lootruns_total: asNumber(player.globalData?.lootruns),
    mobs_killed: asNumber(player.globalData?.mobsKilled),
    chests_found: asNumber(player.globalData?.chestsFound),
    profile_synced_at: now,
    updated_at: now,
    raw_player: player,
    raw_characters: {
      list: characters,
      details: characterDetails,
    },
  };
}
