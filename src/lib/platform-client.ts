import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from "@supabase/supabase-js";
import type { PlatformSession } from "@/lib/platform-session";

const SESSION_PATH = "/api/platform/session";
/** Less than the server's own margin, so asking again always brings a new token. */
const RENEW_WHEN_LEFT_MS = 45_000;
const RETRY_AFTER_MS = 15_000;

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

/**
 * The data client for platform sign-in. Its token comes from this site's server, lasts a few minutes and is only kept in memory.
 * `auth` has just what the site uses: getSession, onAuthStateChange and signOut.
 */
export function createPlatformClient(url: string, key: string): SupabaseClient {
  const listeners = new Set<Listener>();
  let held: { session: Session | null; endsAt: number } | undefined;
  let loading: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function hold(session: Session | null) {
    const previousUserId = held?.session?.user.id;
    held = { session, endsAt: Date.now() + (session?.expires_in ?? 0) * 1000 };
    if (session?.user.id === previousUserId) return;
    for (const listener of listeners) listener(session ? "SIGNED_IN" : "SIGNED_OUT", session);
  }

  async function load() {
    clearTimeout(timer);
    try {
      const response = await fetch(SESSION_PATH, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check your sign-in.");
      const { session } = (await response.json()) as { session: PlatformSession | null };
      hold(session && toSupabaseSession(session));
      if (session) loadLater(held!.endsAt - Date.now() - RENEW_WHEN_LEFT_MS);
    } catch (error) {
      loadLater(RETRY_AFTER_MS);
      throw error;
    }
  }

  const loadOnce = () => (loading ??= load().finally(() => (loading = undefined)));

  function loadLater(delay: number) {
    timer = setTimeout(loadIfVisible, Math.max(delay, RETRY_AFTER_MS));
  }

  function loadIfVisible() {
    if (document.visibilityState === "visible") loadOnce().catch((error) => console.warn(error.message));
  }

  async function getSession() {
    if (typeof window === "undefined") return null;
    const isFresh = held && (!held.session || Date.now() < held.endsAt - RENEW_WHEN_LEFT_MS);
    if (!isFresh) {
      try {
        await loadOnce();
      } catch (error) {
        if (!held?.session || Date.now() >= held.endsAt) throw error;
      }
    }
    return held?.session ?? null;
  }

  const auth = {
    async getSession() {
      try {
        return { data: { session: await getSession() }, error: null };
      } catch (error) {
        return { data: { session: null }, error };
      }
    },
    onAuthStateChange(listener: Listener) {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => void listeners.delete(listener) } } };
    },
    async signOut() {
      await loading?.catch(() => undefined);
      try {
        const response = await fetch(SESSION_PATH, { method: "DELETE" });
        if (!response.ok) throw new Error("Try again in a moment.");
        clearTimeout(timer);
        hold(null);
        return { error: null };
      } catch (error) {
        return { error };
      }
    },
  };

  const client = createClient(url, key, { accessToken: async () => (await getSession())?.access_token ?? null });
  client.auth = auth as SupabaseClient["auth"];
  // Another tab may have signed in or out, and a sleeping tab's token has run out.
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", loadIfVisible);
  return client;
}

function toSupabaseSession({ access_token, expires_in, user }: PlatformSession): Session {
  return {
    access_token,
    expires_in,
    refresh_token: "",
    token_type: "bearer",
    user: {
      id: user.id,
      aud: "authenticated",
      created_at: "",
      app_metadata: { provider: "platform" },
      user_metadata: { name: user.name, has_old_account: user.has_old_account },
    },
  };
}
