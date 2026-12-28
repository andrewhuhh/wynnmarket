"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import { ExternalLink, Loader2, LogOut, RefreshCw, Unlink, User, Users } from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ItemIcon } from "@/components/item/item-icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { canFindGoogle, GOOGLE_NOT_YET } from "@/lib/old-account-outcome";
import { OLD_LOGINS, platformSignInEnabled } from "@/lib/platform-sign-in";
import { getPlatformSignInUrl } from "@/lib/auth-url";
import { trackEvent } from "@/lib/analytics";
import { isSupabaseConfigured, supabaseBrowser } from "@/lib/supabase-client";
import {
  getWynncraftCharacterOptions,
  type RawCharactersPayload,
  type WynncraftCharacterOption,
} from "@/lib/wynncraft-connection-client";
import { getWynncraftClassIconPath } from "@/lib/wynn-icons";

interface WynncraftConnection {
  user_id: string;
  wynncraft_uuid: string;
  username: string;
  rank: string | null;
  support_rank: string | null;
  shortened_rank: string | null;
  rank_badge: string | null;
  avatar_url: string | null;
  player_head_url: string | null;
  online: boolean | null;
  server: string | null;
  first_join: string | null;
  last_join: string | null;
  guild_name: string | null;
  guild_prefix: string | null;
  active_character_uuid: string | null;
  active_character_type: string | null;
  active_character_level: number | null;
  active_character_total_level: number | null;
  active_character_playtime: number | null;
  total_level: number | null;
  content_completion: number | null;
  completed_quests: number | null;
  dungeons_total: number | null;
  raids_total: number | null;
  caves_total: number | null;
  lootruns_total: number | null;
  mobs_killed: number | null;
  chests_found: number | null;
  scopes: string[];
  connected_at: string;
  updated_at: string;
  profile_synced_at: string | null;
  raw_characters: RawCharactersPayload | null;
}

type LoadState = "loading" | "ready";

interface ProfileDialogState {
  loadState: LoadState;
  session: Session | null;
  connection: WynncraftConnection | null;
  isLinking: boolean;
  isSigningOut: boolean;
  isDisconnecting: boolean;
  isRefreshing: boolean;
  selectedCharacterId: string;
}

type ProfileDialogAction =
  | Partial<ProfileDialogState>
  | ((state: ProfileDialogState) => Partial<ProfileDialogState>);

const initialProfileDialogState: ProfileDialogState = {
  loadState: "loading",
  session: null,
  connection: null,
  isLinking: false,
  isSigningOut: false,
  isDisconnecting: false,
  isRefreshing: false,
  selectedCharacterId: "",
};

function profileDialogReducer(
  state: ProfileDialogState,
  action: ProfileDialogAction
): ProfileDialogState {
  const patch = typeof action === "function" ? action(state) : action;
  return { ...state, ...patch };
}

const RELATIVE_TIME_FORMATTER = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function formatRelativeTime(value: string | null) {
  if (!value) return "Updated just now";

  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const [unit, secondsPerUnit] =
    units.find(([, seconds]) => elapsedSeconds >= seconds) ?? ["second", 1];

  return `Updated ${RELATIVE_TIME_FORMATTER.format(-Math.floor(elapsedSeconds / secondsPerUnit), unit)}`;
}

function getDisplayName(session: Session | null) {
  const user = session?.user;
  const metadata = user?.user_metadata;
  const name =
    metadata?.full_name ??
    metadata?.name ??
    metadata?.user_name ??
    metadata?.preferred_username;

  return typeof name === "string" && name.trim().length > 0
    ? name
    : user?.email ?? "Signed in";
}

function getUserAvatarUrl(user: SupabaseUser | null | undefined) {
  const metadata = user?.user_metadata;
  const avatarUrl = metadata?.avatar_url ?? metadata?.picture;

  return typeof avatarUrl === "string" && avatarUrl.trim().length > 0 ? avatarUrl : null;
}

export function ProfileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [state, dispatchProfile] = useReducer(profileDialogReducer, initialProfileDialogState);
  const {
    loadState,
    session,
    connection,
    isLinking,
    isSigningOut,
    isDisconnecting,
    isRefreshing,
    selectedCharacterId,
  } = state;
  const authUserIdRef = useRef<string | null | undefined>(undefined);

  const loadConnection = useCallback(async (nextSession: Session | null) => {
    if (!supabaseBrowser || !nextSession) {
      dispatchProfile({ connection: null });
      return;
    }

    const { data, error } = await supabaseBrowser
      .from("wynncraft_connections")
      .select(
        "user_id,wynncraft_uuid,username,rank,support_rank,shortened_rank,rank_badge,avatar_url,player_head_url,online,server,first_join,last_join,guild_name,guild_prefix,active_character_uuid,active_character_type,active_character_level,active_character_total_level,active_character_playtime,total_level,content_completion,completed_quests,dungeons_total,raids_total,caves_total,lootruns_total,mobs_killed,chests_found,scopes,connected_at,updated_at,profile_synced_at,raw_characters"
      )
      .eq("user_id", nextSession.user.id)
      .maybeSingle();

    if (error) {
      console.error("Failed to load Wynncraft connection:", error);
      toast.error("Could not load Wynncraft connection");
      return;
    }

    const nextConnection = (data as WynncraftConnection | null) ?? null;
    dispatchProfile((current) => ({
      connection: nextConnection,
      selectedCharacterId: nextConnection
        ? current.selectedCharacterId || nextConnection.active_character_uuid || ""
        : current.selectedCharacterId,
    }));
  }, []);

  useEffect(() => {
    if (!supabaseBrowser) {
      dispatchProfile({ loadState: "ready" });
      return;
    }

    let active = true;

    supabaseBrowser.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const nextUserId = data.session?.user.id ?? null;
      if (authUserIdRef.current === nextUserId) {
        if (active) dispatchProfile({ loadState: "ready" });
        return;
      }
      authUserIdRef.current = nextUserId;
      dispatchProfile({ session: data.session });
      await loadConnection(data.session);
      if (active) dispatchProfile({ loadState: "ready" });
    });

    const {
      data: { subscription },
    } = supabaseBrowser.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      const nextUserId = nextSession?.user.id ?? null;
      if (authUserIdRef.current === nextUserId) return;
      authUserIdRef.current = nextUserId;
      dispatchProfile({ session: nextSession });
      void loadConnection(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadConnection]);

  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/no-event-handler -- This component is controlled externally, so opening is observed through the prop.
    if (open) {
      void loadConnection(session);
    }
  }, [loadConnection, open, session]);

  async function connectWynncraft() {
    if (!supabaseBrowser || !session) {
      requestAuthDialog("wynncraft_connect");
      return;
    }

    trackEvent("wynncraft_link_started", { source: "profile_dialog" });
    dispatchProfile({ isLinking: true });
    const { data } = await supabaseBrowser.auth.getSession();
    const accessToken = data.session?.access_token;

    if (!accessToken) {
      dispatchProfile({ isLinking: false });
      requestAuthDialog("wynncraft_connect_missing_session");
      return;
    }

    try {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const response = await fetch("/api/wynncraft/oauth/start", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ returnTo }),
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: unknown;
        error?: unknown;
        code?: unknown;
      } | null;

      if (!response.ok || typeof payload?.url !== "string") {
        const linkError = new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Could not start Wynncraft authorization."
        );
        linkError.name =
          typeof payload?.code === "string" ? payload.code : "link_start_error";
        throw linkError;
      }

      window.location.href = payload.url;
    } catch (error) {
      trackEvent("wynncraft_link_failed", {
        source: "profile_dialog",
        error_type: error instanceof Error ? error.name || "link_start_error" : "link_start_error",
      });
      console.error("Failed to start Wynncraft linking:", error);
      toast.error("Could not start Wynncraft linking", {
        description: error instanceof Error ? error.message : undefined,
      });
      dispatchProfile({ isLinking: false });
    }
  }

  async function disconnectWynncraft() {
    if (!supabaseBrowser || !session) return;

    dispatchProfile({ isDisconnecting: true });
    const { error } = await supabaseBrowser
      .from("wynncraft_connections")
      .delete()
      .eq("user_id", session.user.id);

    dispatchProfile({ isDisconnecting: false });

    if (error) {
      trackEvent("wynncraft_disconnect_failed", {
        source: "profile_dialog",
        error_type: error.name || "disconnect_error",
      });
      console.error("Failed to disconnect Wynncraft account:", error);
      toast.error("Could not disconnect Wynncraft account");
      return;
    }

    dispatchProfile({ connection: null });
    trackEvent("wynncraft_disconnect_succeeded", { source: "profile_dialog" });
    toast.success("Wynncraft account disconnected");
  }

  async function signOut() {
    if (!supabaseBrowser) return;

    dispatchProfile({ isSigningOut: true });
    const { error } = await supabaseBrowser.auth.signOut({ scope: "local" });
    dispatchProfile({ isSigningOut: false });

    if (error) {
      console.error("Failed to sign out:", error);
      toast.error("Sign out failed", {
        description: error.message,
      });
      return;
    }

    dispatchProfile({ connection: null });
    onOpenChange(false);
  }

  async function refreshWynncraft() {
    if (!supabaseBrowser || !session || !connection) return;

    dispatchProfile({ isRefreshing: true });
    const { data } = await supabaseBrowser.auth.getSession();
    const accessToken = data.session?.access_token;

    if (!accessToken) {
      dispatchProfile({ isRefreshing: false });
      requestAuthDialog("wynncraft_refresh_missing_session");
      return;
    }

    try {
      const response = await fetch("/api/wynncraft/profile/refresh", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const payload = (await response.json().catch(() => null)) as {
        connection?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok || !payload?.connection) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Could not refresh Wynncraft profile."
        );
      }

      const refreshedConnection = payload.connection as WynncraftConnection;
      dispatchProfile({
        connection: refreshedConnection,
        selectedCharacterId: refreshedConnection.active_character_uuid ?? "",
      });
      trackEvent("wynncraft_profile_refresh_succeeded", { source: "profile_dialog" });
      toast.success("Wynncraft profile refreshed");
    } catch (error) {
      trackEvent("wynncraft_profile_refresh_failed", {
        source: "profile_dialog",
        error_type: error instanceof Error ? error.name || "refresh_error" : "refresh_error",
      });
      console.error("Failed to refresh Wynncraft profile:", error);
      toast.error("Could not refresh Wynncraft profile", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      dispatchProfile({ isRefreshing: false });
    }
  }

  const profileImageUrl = connection?.avatar_url ?? connection?.player_head_url;
  const accountAvatarUrl = getUserAvatarUrl(session?.user);
  const characterOptions: WynncraftCharacterOption[] = connection
    ? getWynncraftCharacterOptions(connection)
    : [];
  const selectedCharacter =
    characterOptions.find((character) => character.id === selectedCharacterId) ??
    characterOptions.find((character) => character.isActive) ??
    characterOptions[0] ??
    null;
  const profileUpdatedLabel = formatRelativeTime(
    connection?.profile_synced_at ?? connection?.updated_at ?? null
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(760px,calc(100dvh-2rem))] max-w-2xl gap-0 overflow-y-auto p-6">
        <DialogTitle className="sr-only">Profile</DialogTitle>
        <DialogDescription className="sr-only">
          Manage your account and Wynncraft profile connection.
        </DialogDescription>
        <div className="space-y-4">
          {/* Signing in links the player, so there is nothing to connect. */}
          {connection || !platformSignInEnabled ? (
            <WynncraftProfileSection
              connection={connection}
              profileImageUrl={profileImageUrl}
              profileUpdatedLabel={profileUpdatedLabel}
              characterOptions={characterOptions}
              selectedCharacterId={selectedCharacter?.id ?? ""}
              onSelectedCharacterChange={(nextSelectedCharacterId) => {
                trackEvent("wynncraft_character_selected", {
                  source: "profile_dialog",
                  has_connection: Boolean(connection),
                });
                dispatchProfile({ selectedCharacterId: nextSelectedCharacterId });
              }}
              onRefresh={refreshWynncraft}
              onDisconnect={disconnectWynncraft}
              onConnect={connectWynncraft}
              status={{
                refresh: isRefreshing ? "loading" : "idle",
                disconnect: isDisconnecting ? "loading" : "idle",
                connect: isLinking ? "loading" : session ? "ready" : "disabled",
              }}
            />
          ) : null}

          {session && OLD_LOGINS.length > 0 ? (
            <OldAccountSection
              isConnected={session.user.user_metadata.has_old_account === true}
              playerName={getDisplayName(session)}
            />
          ) : null}

          <AccountSection
            loadState={loadState}
            session={session}
            accountAvatarUrl={accountAvatarUrl}
            onSignOut={signOut}
            isSigningOut={isSigningOut}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CharacterClassIcon({ classType }: { classType: string }) {
  const src = getWynncraftClassIconPath(classType);

  if (!src) {
    return <span aria-hidden="true" className="size-5 shrink-0" />;
  }

  return <ItemIcon src={src} alt="" size="size-5" className="shrink-0 rounded-sm" />;
}

interface WynncraftProfileSectionProps {
  connection: WynncraftConnection | null;
  profileImageUrl: string | null | undefined;
  profileUpdatedLabel: string;
  characterOptions: WynncraftCharacterOption[];
  selectedCharacterId: string;
  onSelectedCharacterChange: (value: string) => void;
  onRefresh: () => void;
  onDisconnect: () => void;
  onConnect: () => void;
  status: {
    refresh: "idle" | "loading";
    disconnect: "idle" | "loading";
    connect: "ready" | "loading" | "disabled";
  };
}

function WynncraftProfileSection({
  connection,
  profileImageUrl,
  profileUpdatedLabel,
  characterOptions,
  selectedCharacterId,
  onSelectedCharacterChange,
  onRefresh,
  onDisconnect,
  onConnect,
  status,
}: WynncraftProfileSectionProps) {
  const selectedCharacter =
    characterOptions.find((character) => character.id === selectedCharacterId) ??
    characterOptions.find((character) => character.isActive) ??
    characterOptions[0] ??
    null;

  return (
    <section className="space-y-4">
      {connection ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-end gap-3">
              {profileImageUrl ? (
                <Image
                  src={profileImageUrl}
                  alt={`${connection.username} Minecraft head`}
                  className="size-16 rounded-lg border border-border bg-muted"
                  style={{ imageRendering: "pixelated" }}
                  width={64}
                  height={64}
                />
              ) : (
                <div className="flex size-16 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                  <User className="size-6" />
                </div>
              )}
              <div className="min-w-0 space-y-2 pb-0.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-lg font-semibold leading-none">
                      {connection.username}
                    </p>
                    <span
                      className={
                        connection.online
                          ? "size-2 rounded-full bg-primary"
                          : "size-2 rounded-full bg-muted-foreground/50"
                      }
                      aria-label={connection.online ? "Online" : "Offline"}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{profileUpdatedLabel}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {connection.shortened_rank ? (
                    <Badge variant="secondary">{connection.shortened_rank}</Badge>
                  ) : null}
                  {connection.support_rank ? (
                    <Badge variant="outline">{connection.support_rank}</Badge>
                  ) : null}
                  {connection.guild_name ? (
                    <Badge variant="outline">
                      {connection.guild_prefix
                        ? `[${connection.guild_prefix}] ${connection.guild_name}`
                        : connection.guild_name}
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>

            <div className={platformSignInEnabled ? "flex gap-2 max-sm:flex-wrap" : "flex gap-2"}>
              <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={status.refresh === "loading"}>
                {status.refresh === "loading" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <RefreshCw className="size-4" />
                )}
                Refresh
              </Button>
              {platformSignInEnabled ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.location.assign(getPlatformSignInUrl({ choosePlayer: true }))}
                >
                  <Users className="size-4" />
                  Switch player
                </Button>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={onDisconnect} disabled={status.disconnect === "loading"}>
                  {status.disconnect === "loading" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Unlink className="size-4" />
                  )}
                  Disconnect
                </Button>
              )}
            </div>
          </div>

          {characterOptions.length > 0 ? (
            <Select value={selectedCharacterId} onValueChange={onSelectedCharacterChange}>
              <SelectTrigger aria-label="Character" className="h-9 w-full">
                {selectedCharacterId ? (
                  <span className="flex min-w-0 items-center gap-2">
                    <CharacterClassIcon classType={selectedCharacter?.classType ?? ""} />
                    <span className="truncate">
                      {selectedCharacter?.label} Lvl. {selectedCharacter?.level}
                    </span>
                  </span>
                ) : (
                  <SelectValue placeholder="Select character" />
                )}
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={6}>
                {characterOptions.map((character) => (
                  <SelectItem key={character.id} value={character.id}>
                    <span className="flex min-w-0 items-center gap-2">
                      <CharacterClassIcon classType={character.classType} />
                      <span className="truncate">
                        {character.label} Lvl. {character.level}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">No Wynncraft account linked</p>
            <p className="text-xs text-muted-foreground">
              Connect your Minecraft profile to personalize WynnMarket.
            </p>
          </div>
          <Button type="button" onClick={onConnect} disabled={status.connect !== "ready"}>
            {status.connect === "loading" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ExternalLink className="size-4" />
            )}
            Connect
          </Button>
        </div>
      )}
    </section>
  );
}

function OldAccountSection({ isConnected, playerName }: { isConnected: boolean; playerName: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium text-pretty">
          {isConnected ? "Your old account is connected" : "Missing your old saved items or trades?"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">
          {isConnected
            ? `Its saved items and trades are with ${playerName}.`
            : `If you signed in with Discord${canFindGoogle ? " or Google" : ""} before, your old account can be found. Everything in it moves to ${playerName}.${canFindGoogle ? "" : ` ${GOOGLE_NOT_YET}`}`}
        </p>
      </div>
      <Button
        type="button"
        variant={isConnected ? "ghost" : "outline"}
        size="sm"
        className="max-sm:h-10"
        onClick={() => window.location.assign(getPlatformSignInUrl({ findOldAccount: true }))}
      >
        {isConnected ? <>Find another<span className="sr-only"> old account</span></> : "Find my old account"}
      </Button>
    </section>
  );
}

interface AccountSectionProps {
  loadState: LoadState;
  session: Session | null;
  accountAvatarUrl: string | null;
  onSignOut: () => void;
  isSigningOut: boolean;
}

function AccountSection({
  loadState,
  session,
  accountAvatarUrl,
  onSignOut,
  isSigningOut,
}: AccountSectionProps) {
  return (
    <section className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
      {loadState === "loading" ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading account...
        </div>
      ) : !isSupabaseConfigured ? (
        <p className="text-sm text-muted-foreground">Auth is not configured.</p>
      ) : session ? (
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            {accountAvatarUrl ? (
              // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- Auth avatars come from user/provider URLs and need native fallback behavior.
              <img
                src={accountAvatarUrl}
                alt={getDisplayName(session)}
                referrerPolicy="no-referrer"
                className="size-9 rounded-lg object-cover"
              />
            ) : (
              <User className="size-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{getDisplayName(session)}</p>
            {session.user.email ? (
              <p className="truncate text-xs text-muted-foreground">{session.user.email}</p>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {platformSignInEnabled
            ? "Sign in with your Minecraft player."
            : signInEnabled
              ? "Sign in to link Wynncraft."
              : "Sign-in isn't available yet."}
        </p>
      )}
      {!session && isSupabaseConfigured && signInEnabled ? (
        <Button type="button" size="sm" onClick={() => requestAuthDialog("profile_dialog")}>
          Sign in/up
        </Button>
      ) : null}
      {session ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onSignOut}
          disabled={isSigningOut}
          className="shrink-0"
        >
          {isSigningOut ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
          Sign out
        </Button>
      ) : null}
    </section>
  );
}
