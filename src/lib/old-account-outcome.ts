/** What came of connecting an account from before the platform. The database decides all but the last two. */
export interface OldAccountOutcome {
  outcome: "connected" | "already_yours" | "already_connected" | "other_player" | "expired" | "not_found" | "failed";
  /** How many saved items and trades were added. */
  saved?: number;
  trades?: number;
  /** The player that the old account belongs to. */
  player?: string;
}

interface OldAccountMessage {
  type: "success" | "info" | "error";
  title: string;
  description: string;
}

/** Marks an outcome in a page's address, and asks the sign-in dialog to open at connecting an old account. */
export const OLD_ACCOUNT = "old_account";
const DETAILS = ["saved", "trades", "player"] as const;
const PLAYER_NAME = /^\w{1,16}$/;

/** Puts the outcome in the address of the page the person returns to. */
export function addOldAccountOutcome(returnUrl: URL, result: OldAccountOutcome) {
  const url = new URL(returnUrl);
  url.searchParams.set(OLD_ACCOUNT, result.outcome);
  for (const detail of DETAILS) {
    if (result[detail] !== undefined) url.searchParams.set(`${OLD_ACCOUNT}_${detail}`, String(result[detail]));
  }
  return url;
}

/** Takes the outcome out of a page's address, and returns what to tell the person. Anyone can make such a link, so none of its text is shown. */
export function takeOldAccountMessage(url: URL): OldAccountMessage | null {
  const [outcome, saved, trades, player] = [OLD_ACCOUNT, ...DETAILS.map((detail) => `${OLD_ACCOUNT}_${detail}`)].map((name) => {
    const value = url.searchParams.get(name);
    if (value !== null) url.searchParams.delete(name);
    return value ?? "";
  });

  switch (outcome as OldAccountOutcome["outcome"]) {
    case "connected":
      return { type: "success", title: "Old account connected", description: describeAdded(Number(saved), Number(trades)) };
    case "already_yours":
      return {
        type: "info",
        title: "That account is already connected",
        description: "Its saved items and trades are with this player.",
      };
    case "already_connected":
      return {
        type: "error",
        title: "That account was connected before",
        description: "An old account can only be connected once. Its saved items and trades went to another player.",
      };
    case "other_player": {
      const name = PLAYER_NAME.test(player) ? player : null;
      return {
        type: "error",
        title: `That account belongs to ${name ?? "another player"}`,
        description: `Sign in as ${name ?? "that player"} to get its saved items and trades.`,
      };
    }
    case "expired":
      return { type: "error", title: "That took too long", description: "Your old account isn't connected yet. Start again." };
    case "not_found":
      return {
        type: "error",
        title: "No old account with that login",
        description: "Try your other login, or continue with Minecraft.",
      };
    case "failed":
      return {
        type: "error",
        title: "Could not connect your old account",
        description: "Nothing was changed. Try again in a moment.",
      };
    default:
      return null;
  }
}

function describeAdded(saved: number, trades: number) {
  const added = [
    saved > 0 && `${saved} saved ${saved === 1 ? "item" : "items"}`,
    trades > 0 && `${trades} ${trades === 1 ? "trade" : "trades"}`,
  ].filter(Boolean);
  return added.length > 0 ? `${added.join(" and ")} added.` : "There was nothing to add.";
}
