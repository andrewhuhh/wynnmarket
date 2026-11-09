alter table public.wynncraft_connections
  add column if not exists avatar_url text,
  add column if not exists player_head_url text,
  add column if not exists online boolean,
  add column if not exists server text,
  add column if not exists first_join timestamptz,
  add column if not exists last_join timestamptz,
  add column if not exists guild_name text,
  add column if not exists guild_prefix text,
  add column if not exists active_character_uuid text,
  add column if not exists active_character_type text,
  add column if not exists active_character_level integer,
  add column if not exists active_character_total_level integer,
  add column if not exists active_character_playtime numeric,
  add column if not exists total_level integer,
  add column if not exists content_completion integer,
  add column if not exists completed_quests integer,
  add column if not exists dungeons_total integer,
  add column if not exists raids_total integer,
  add column if not exists caves_total integer,
  add column if not exists lootruns_total integer,
  add column if not exists mobs_killed integer,
  add column if not exists chests_found integer,
  add column if not exists profile_synced_at timestamptz,
  add column if not exists raw_player jsonb not null default '{}'::jsonb,
  add column if not exists raw_characters jsonb not null default '{}'::jsonb;

drop policy if exists "Users can insert their Wynncraft connection"
  on public.wynncraft_connections;

drop policy if exists "Users can update their Wynncraft connection"
  on public.wynncraft_connections;

revoke insert, update on public.wynncraft_connections from authenticated;
