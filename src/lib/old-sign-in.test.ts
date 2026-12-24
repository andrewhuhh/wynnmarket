import { beforeEach, expect, it, vi } from "vitest";
import { startOldSignIn } from "./old-sign-in";

const asked: URL[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://wynnmarket.example");
  vi.stubGlobal("fetch", async (input: string) => {
    asked.push(new URL(input));
    return new Response(null, { status: 302, headers: { location: "https://login.example/" } });
  });
});

const REQUEST = { redirectUri: "https://wynnmarket.example/api/platform/old-sign-in/callback", returnTo: "/saved" };

it("lets the person choose at Google, which would otherwise go ahead with whoever is signed in there", async () => {
  await startOldSignIn({ provider: "google", ...REQUEST });
  await startOldSignIn({ provider: "discord", ...REQUEST });
  expect(asked.map(({ searchParams }) => [searchParams.get("provider"), searchParams.get("prompt")])).toEqual([["google", "select_account"], ["discord", null]]);
});

it("never sends the verifier along, only its challenge", async () => {
  const { attempt } = await startOldSignIn({ provider: "discord", ...REQUEST });
  expect(attempt.verifier.length).toBeGreaterThanOrEqual(43);
  expect(asked[0].searchParams.get("code_challenge_method")).toBe("s256");
  expect(asked[0].searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  expect(asked[0].href).not.toContain(attempt.verifier);
});
