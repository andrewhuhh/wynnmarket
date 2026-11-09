"use client";

import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import posthog from "posthog-js";

type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>;

interface AnalyticsWynncraftConnection {
  username?: string | null;
  rank?: string | null;
  support_rank?: string | null;
  shortened_rank?: string | null;
  guild_name?: string | null;
  guild_prefix?: string | null;
  active_character_type?: string | null;
  active_character_level?: number | null;
  active_character_total_level?: number | null;
  total_level?: number | null;
  content_completion?: number | null;
  completed_quests?: number | null;
  dungeons_total?: number | null;
  raids_total?: number | null;
  caves_total?: number | null;
  lootruns_total?: number | null;
  mobs_killed?: number | null;
  chests_found?: number | null;
  profile_synced_at?: string | null;
}

interface TrackEventOptions {
  createPersonProfile?: boolean;
}

function isPostHogConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN);
}

function cleanProperties(properties: AnalyticsProperties) {
  return Object.fromEntries(
    Object.entries(properties).filter(([, value]) => value !== undefined)
  ) as Record<string, string | number | boolean | null>;
}

function getVisitorProfileName() {
  const distinctId = posthog.get_distinct_id();
  return `WynnMarket visitor ${distinctId.slice(0, 8)}`;
}

function getUserDisplayName(user: SupabaseUser) {
  const metadata = user.user_metadata;
  const name =
    metadata?.full_name ??
    metadata?.name ??
    metadata?.user_name ??
    metadata?.preferred_username;

  return typeof name === "string" && name.trim().length > 0 ? name : user.email ?? null;
}

function getAuthProvider(user: SupabaseUser) {
  const provider = user.app_metadata?.provider;
  return typeof provider === "string" && provider.trim().length > 0 ? provider : null;
}

function getAuthProviders(user: SupabaseUser) {
  const providers = user.app_metadata?.providers;
  return Array.isArray(providers)
    ? providers.filter((provider): provider is string => typeof provider === "string").join(",")
    : null;
}

export function getAuthenticatedPersonProperties(
  session: Session,
  connection?: AnalyticsWynncraftConnection | null
): AnalyticsProperties {
  const { user } = session;

  return {
    email: user.email,
    name: getUserDisplayName(user),
    wynnmarket_user_id: user.id,
    wynnmarket_auth_provider: getAuthProvider(user),
    wynnmarket_auth_providers: getAuthProviders(user),
    wynnmarket_has_wynncraft_connection: Boolean(connection),
    wynnmarket_profile_type: "authenticated_user",
    wynncraft_username: connection?.username ?? null,
    wynncraft_rank: connection?.rank ?? null,
    wynncraft_support_rank: connection?.support_rank ?? null,
    wynncraft_shortened_rank: connection?.shortened_rank ?? null,
    wynncraft_guild_name: connection?.guild_name ?? null,
    wynncraft_guild_prefix: connection?.guild_prefix ?? null,
    wynncraft_active_character_type: connection?.active_character_type ?? null,
    wynncraft_active_character_level: connection?.active_character_level ?? null,
    wynncraft_active_character_total_level: connection?.active_character_total_level ?? null,
    wynncraft_total_level: connection?.total_level ?? null,
    wynncraft_content_completion: connection?.content_completion ?? null,
    wynncraft_completed_quests: connection?.completed_quests ?? null,
    wynncraft_dungeons_total: connection?.dungeons_total ?? null,
    wynncraft_raids_total: connection?.raids_total ?? null,
    wynncraft_caves_total: connection?.caves_total ?? null,
    wynncraft_lootruns_total: connection?.lootruns_total ?? null,
    wynncraft_mobs_killed: connection?.mobs_killed ?? null,
    wynncraft_chests_found: connection?.chests_found ?? null,
    wynncraft_profile_synced_at: connection?.profile_synced_at ?? null,
    wynnmarket_last_identified_at: new Date().toISOString(),
  };
}

export function identifyAuthenticatedUser(
  session: Session,
  connection?: AnalyticsWynncraftConnection | null
) {
  if (typeof window === "undefined" || !isPostHogConfigured()) {
    return;
  }

  posthog.identify(
    session.user.id,
    cleanProperties(getAuthenticatedPersonProperties(session, connection)),
    {
      wynnmarket_first_identified_at: new Date().toISOString(),
    }
  );
}

export function updateAuthenticatedPersonProperties(
  properties: AnalyticsProperties
) {
  if (typeof window === "undefined" || !isPostHogConfigured()) {
    return;
  }

  posthog.setPersonProperties(cleanProperties(properties));
}

export function resetAnalyticsIdentity() {
  if (typeof window === "undefined" || !isPostHogConfigured()) {
    return;
  }

  posthog.reset();
}

export function trackEvent(
  event: string,
  properties?: AnalyticsProperties,
  options?: TrackEventOptions
) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("wynnmarket:analytics-event", {
      detail: { event, properties: properties ?? {} },
    })
  );

  if (!isPostHogConfigured()) {
    return;
  }

  if (options?.createPersonProfile) {
    posthog.createPersonProfile();
    posthog.setPersonProperties(
      {
        name: getVisitorProfileName(),
        wynnmarket_last_intent_event: event,
        wynnmarket_last_profiled_at: new Date().toISOString(),
      },
      {
        wynnmarket_profile_type: "anonymous_engaged_visitor",
        wynnmarket_first_intent_event: event,
        wynnmarket_first_profiled_at: new Date().toISOString(),
      }
    );
  }

  posthog.capture(event, properties);
}
