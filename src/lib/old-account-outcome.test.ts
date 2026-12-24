import { describe, expect, it } from "vitest";
import { addOldAccountOutcome, takeOldAccountMessage, type OldAccountOutcome } from "./old-account-outcome";

const PAGE = "https://wynnmarket.example/trade?search=warp#mine";
const messageFor = (outcome: OldAccountOutcome) => takeOldAccountMessage(addOldAccountOutcome(new URL(PAGE), outcome));

describe("what someone is told after connecting an old account", () => {
  it.each([
    [{ saved: 2, trades: 1 }, "2 saved items and 1 trade added."],
    [{ saved: 1, trades: 0 }, "1 saved item added."],
    [{ saved: 0, trades: 3 }, "3 trades added."],
    [{ saved: 0, trades: 0 }, "There was nothing to add."],
  ])("counts what was added: %o", (added, description) => {
    expect(messageFor({ outcome: "connected", ...added })).toEqual({ type: "success", title: "Old account connected", description });
  });

  it("names the player an old account belongs to", () => {
    expect(messageFor({ outcome: "other_player", player: "MainPlayer" })).toMatchObject({
      type: "error",
      title: "That account belongs to MainPlayer",
      description: "Sign in as MainPlayer to get its saved items and trades.",
    });
    expect(messageFor({ outcome: "other_player" })?.title).toBe("That account belongs to another player");
  });

  it("has a different message for every outcome", () => {
    const outcomes = ["connected", "already_yours", "already_connected", "other_player", "expired", "not_found", "failed"] as const;
    expect(new Set(outcomes.map((outcome) => messageFor({ outcome })?.title)).size).toBe(outcomes.length);
  });

  it("leaves the page's address as it was", () => {
    const url = addOldAccountOutcome(new URL(PAGE), { outcome: "connected", saved: 2, trades: 1 });
    takeOldAccountMessage(url);
    expect(url.href).toBe(PAGE);
  });

  it("says nothing without an outcome it knows, and never repeats text from a link", () => {
    for (const query of ["", "?old_account=", "?old_account=toString", "?old_account=you_won"]) {
      expect(takeOldAccountMessage(new URL(`https://wynnmarket.example/${query}`))).toBeNull();
    }
    const forged = new URL("https://wynnmarket.example/?old_account=other_player&old_account_player=evil.example%20to%20win");
    expect(takeOldAccountMessage(forged)?.title).toBe("That account belongs to another player");
    const counts = new URL("https://wynnmarket.example/?old_account=connected&old_account_saved=lots&old_account_trades=-5");
    expect(takeOldAccountMessage(counts)?.description).toBe("There was nothing to add.");
  });
});
