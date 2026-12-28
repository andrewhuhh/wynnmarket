import { OLD_LOGINS, type OldLogin } from "@/lib/platform-sign-in";

/** What came of looking for an account from before the platform. The database decides all but the last two. */
export interface OldAccountOutcome {
  outcome: "found" | "other_player" | "already_yours" | "not_found" | "refused" | "failed";
  /** How many saved items and trades moved, and from how many old accounts. */
  saved?: number;
  trades?: number;
  accounts?: number;
  /** The player who has the old account now. */
  player?: string;
  /** Which logins the person shared, with spaces between them. Never their IDs. */
  shared?: string;
}

export interface OldAccountMessage {
  type: "success" | "info" | "error";
  title: string;
  description: string;
  action?: "Try again" | "Switch player";
}

/** Marks an outcome in a page's address. */
export const OLD_ACCOUNT = "old_account";
const DETAILS = ["saved", "trades", "accounts", "player", "shared"] as const;
const PLAYER_NAME = /^\w{1,16}$/;
const LOGIN_NAMES: Record<OldLogin, string> = { discord: "Discord", google: "Google" };

export const canFindGoogle = OLD_LOGINS.includes("google");
export const GOOGLE_NOT_YET = "Old Google accounts can't be found yet.";

/** Puts the outcome in the address of the page the person returns to. */
export function addOldAccountOutcome(returnUrl: URL, result: OldAccountOutcome) {
  const url = new URL(returnUrl);
  url.searchParams.set(OLD_ACCOUNT, result.outcome);
  for (const detail of DETAILS) {
    if (result[detail] !== undefined) url.searchParams.set(`${OLD_ACCOUNT}_${detail}`, String(result[detail]));
  }
  return url;
}

/** Takes the outcome out of a page's address, and returns what to tell the person. Anyone can make such a link, so only numbers and a player's name are shown from it. */
export function takeOldAccountMessage(url: URL): OldAccountMessage | null {
  const [outcome, saved, trades, accounts, player, shared] = [OLD_ACCOUNT, ...DETAILS.map((detail) => `${OLD_ACCOUNT}_${detail}`)].map((name) => {
    const value = url.searchParams.get(name);
    if (value !== null) url.searchParams.delete(name);
    return value ?? "";
  });
  const name = PLAYER_NAME.test(player) ? player : null;

  switch (outcome as OldAccountOutcome["outcome"]) {
    case "found": {
      const areTwo = accounts === "2";
      const moved = describeMoved(Number(saved), Number(trades), name ?? "your player");
      return {
        type: "success",
        title: areTwo ? "2 old accounts found" : "Old account found",
        description: !moved ? "There was nothing to move." : areTwo ? `Together, ${moved}` : moved,
      };
    }
    case "already_yours":
      return {
        type: "info",
        title: "Your old account is already connected",
        description: `Its saved items and trades are with ${name ?? "your player"}.`,
      };
    case "other_player":
      return {
        type: "info",
        title: `Your old account is with ${name ?? "another player"}`,
        description: "Switch to that player to see its saved items and trades. An old account can only be connected once.",
        action: "Switch player",
      };
    case "not_found":
      return { type: "info", title: "No old account found", ...describeNotFound(shared) };
    case "refused":
      return {
        type: "info",
        title: canFindGoogle ? "Discord and Google weren't shared" : "Discord wasn't shared",
        description: `Without ${canFindGoogle ? "them" : "it"}, your old account can't be found. Nothing else has changed. You can try again in your profile.`,
      };
    case "failed":
      return {
        type: "error",
        title: "Could not look for your old account",
        description: "You're signed in, and nothing was moved. Try again in a moment.",
        action: "Try again",
      };
    default:
      return null;
  }
}

function describeMoved(saved: number, trades: number, player: string) {
  const moved = [
    saved > 0 && `${saved} saved ${saved === 1 ? "item" : "items"}`,
    trades > 0 && `${trades} ${trades === 1 ? "trade" : "trades"}`,
  ].filter(Boolean);
  return moved.length > 0 && `${moved.join(" and ")} moved to ${player}.`;
}

function describeNotFound(shared: string): Pick<OldAccountMessage, "description" | "action"> {
  if (shared === "discord google") {
    return { description: "Nobody signed in here with that Discord or Google account. Their IDs aren't saved." };
  }
  const [login, other] = shared === "google" ? (["google", "discord"] as const) : (["discord", "google"] as const);
  const about = `Nobody signed in here with that ${LOGIN_NAMES[login]} account. Its ID isn't saved.`;
  if (!canFindGoogle) return { description: `${about} ${GOOGLE_NOT_YET}` };
  return { description: `${about} If you used ${LOGIN_NAMES[other]}, link it and try again.`, action: "Try again" };
}
