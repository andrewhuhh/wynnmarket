/** What came of connecting an account from before the platform. The database decides all but the last three. */
export interface OldAccountOutcome {
  outcome: "connected" | "already_yours" | "already_connected" | "other_player" | "expired" | "not_found" | "unavailable" | "failed";
  /** How many saved items and trades were added. */
  saved?: number;
  trades?: number;
  /** The player that the old account belongs to. */
  player?: string;
}
