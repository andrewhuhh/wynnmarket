import { afterEach, describe, expect, it, vi } from "vitest";
import type { OldAccountOutcome } from "./old-account-outcome";

const PAGE = "https://wynnmarket.example/trade?search=warp#mine";

/** The site as it is built with this setting for finding old accounts. */
async function siteAsking(setting: "discord" | "discord google") {
  vi.stubEnv("NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES", setting);
  vi.resetModules();
  const { addOldAccountOutcome, takeOldAccountMessage } = await import("./old-account-outcome");
  return {
    addOldAccountOutcome,
    takeOldAccountMessage,
    messageFor: (outcome: OldAccountOutcome) => takeOldAccountMessage(addOldAccountOutcome(new URL(PAGE), outcome)),
  };
}

afterEach(() => void vi.unstubAllEnvs());

describe("what someone is told about their old account", () => {
  it.each([
    [{ saved: 12, trades: 3 }, "12 saved items and 3 trades moved to MossyLantern."],
    [{ saved: 1, trades: 0 }, "1 saved item moved to MossyLantern."],
    [{ saved: 0, trades: 1 }, "1 trade moved to MossyLantern."],
    [{ saved: 0, trades: 0 }, "There was nothing to move."],
  ])("counts what moved: %o", async (moved, description) => {
    const { messageFor } = await siteAsking("discord");
    expect(messageFor({ outcome: "found", accounts: 1, player: "MossyLantern", ...moved })).toEqual({ type: "success", title: "Old account found", description });
  });

  it("adds up two old accounts in one message", async () => {
    const { messageFor } = await siteAsking("discord google");
    expect(messageFor({ outcome: "found", accounts: 2, saved: 15, trades: 3, player: "MossyLantern" })).toEqual({
      type: "success",
      title: "2 old accounts found",
      description: "Together, 15 saved items and 3 trades moved to MossyLantern.",
    });
  });

  it("names the player who has it, if known", async () => {
    const { messageFor } = await siteAsking("discord");
    expect(messageFor({ outcome: "other_player", player: "FernAndFlint" })).toEqual({
      type: "info",
      title: "Your old account is with FernAndFlint",
      description: "Switch to that player to see its saved items and trades. An old account can only be connected once.",
      action: "Switch player",
    });
    expect(messageFor({ outcome: "other_player" })?.title).toBe("Your old account is with another player");
    expect(messageFor({ outcome: "already_yours", player: "MossyLantern" })).toEqual({
      type: "info",
      title: "Your old account is already connected",
      description: "Its saved items and trades are with MossyLantern.",
    });
  });

  it("says what was looked for when nothing is found, and what to do next", async () => {
    const onlyDiscord = await siteAsking("discord");
    expect(onlyDiscord.messageFor({ outcome: "not_found", shared: "discord" })).toEqual({
      type: "info",
      title: "No old account found",
      description: "Nobody signed in here with that Discord account. Its ID isn't saved. Old Google accounts can't be found yet.",
    });
    const both = await siteAsking("discord google");
    expect(both.messageFor({ outcome: "not_found", shared: "discord" })).toMatchObject({
      description: "Nobody signed in here with that Discord account. Its ID isn't saved. If you used Google, link it and try again.",
      action: "Try again",
    });
    expect(both.messageFor({ outcome: "not_found", shared: "google" })).toMatchObject({
      description: "Nobody signed in here with that Google account. Its ID isn't saved. If you used Discord, link it and try again.",
      action: "Try again",
    });
    expect(both.messageFor({ outcome: "not_found", shared: "discord google" })).toEqual({
      type: "info",
      title: "No old account found",
      description: "Nobody signed in here with that Discord or Google account. Their IDs aren't saved.",
    });
  });

  it("says which logins weren't shared", async () => {
    expect((await siteAsking("discord")).messageFor({ outcome: "refused" })).toEqual({
      type: "info",
      title: "Discord wasn't shared",
      description: "Without it, your old account can't be found. Nothing else has changed. You can try again in your profile.",
    });
    expect((await siteAsking("discord google")).messageFor({ outcome: "refused" })).toMatchObject({
      title: "Discord and Google weren't shared",
      description: "Without them, your old account can't be found. Nothing else has changed. You can try again in your profile.",
    });
  });

  it("offers to try again after a failure", async () => {
    expect((await siteAsking("discord")).messageFor({ outcome: "failed" })).toEqual({
      type: "error",
      title: "Could not look for your old account",
      description: "You're signed in, and nothing was moved. Try again in a moment.",
      action: "Try again",
    });
  });

  it("leaves the page's address as it was", async () => {
    const { addOldAccountOutcome, takeOldAccountMessage } = await siteAsking("discord");
    const url = addOldAccountOutcome(new URL(PAGE), { outcome: "found", saved: 2, trades: 1, accounts: 1, player: "MossyLantern", shared: "discord" });
    takeOldAccountMessage(url);
    expect(url.href).toBe(PAGE);
  });

  it("says nothing without an outcome it knows, and never repeats text from a link", async () => {
    const { takeOldAccountMessage } = await siteAsking("discord");
    const read = (query: string) => takeOldAccountMessage(new URL(`https://wynnmarket.example/${query}`));
    for (const query of ["", "?old_account=", "?old_account=toString", "?old_account=you_won"]) expect(read(query)).toBeNull();
    expect(read("?old_account=other_player&old_account_player=evil.example%20to%20win")?.title).toBe("Your old account is with another player");
    expect(read("?old_account=found&old_account_saved=lots&old_account_trades=-5")?.description).toBe("There was nothing to move.");
    expect(JSON.stringify(read("?old_account=not_found&old_account_shared=evil.example"))).not.toContain("evil");
  });
});
