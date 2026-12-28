import type { OldAccountOutcome } from "@/lib/old-account-outcome";
import type { PlatformSignIn } from "@/lib/platform";
import { OLD_LOGINS } from "@/lib/platform-sign-in";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

/**
 * Moves the saved items and trades of accounts from before the platform to the player, if they signed in with a login that the person shares now.
 * Returns what to tell the person, or null for nothing. They are signed in either way, and if this fails, nothing has moved.
 */
export async function findOldAccounts({ player, oldLogins }: PlatformSignIn, wasAskedFor: boolean): Promise<OldAccountOutcome | null> {
  // Also after a no, so a later yes counts as a new answer.
  const { data, error } = await createSupabaseAdminClient().rpc("find_old_accounts", {
    player: player.uuid,
    discord_id: oldLogins.discord ?? null,
    google_id: oldLogins.google ?? null,
    look_again: wasAskedFor,
  });
  if (error) console.error("Could not look for an old account:", error.message);

  const shared = OLD_LOGINS.filter((login) => oldLogins[login]);
  if (shared.length === 0) return wasAskedFor ? { outcome: "refused" } : null;
  if (error) return { outcome: "failed" };
  if (!data) return null;
  return { ...data, player: data.outcome === "other_player" ? data.player : player.name, shared: shared.join(" ") };
}
