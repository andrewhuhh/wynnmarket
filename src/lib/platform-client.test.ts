import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlatformClient } from "./platform-client";

const session = (token: string, id = "user-1") => ({ session: { access_token: token, expires_in: 240, user: { id, name: "MossyLantern", has_old_account: true } } });
let answer: () => Response | Promise<Response>;
let calls: string[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  calls = [];
  answer = () => Response.json(session("first"));
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: vi.fn() });
  vi.stubGlobal("fetch", async (input: string | URL, options?: RequestInit) => {
    if (String(input) === "/api/platform/session") {
      calls.push(options?.method ?? "GET");
      return answer();
    }
    return Response.json([{ sentAs: new Headers(options?.headers).get("authorization") }]);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = () => createPlatformClient("https://data.example", "visitor-key");
const tokenOf = async (client: ReturnType<typeof start>) => (await client.auth.getSession()).data.session?.access_token;

it("asks once for everyone on the page, and sends the token to the data API", async () => {
  const client = start();
  expect(await Promise.all([tokenOf(client), tokenOf(client), tokenOf(client)])).toEqual(["first", "first", "first"]);
  expect(calls).toEqual(["GET"]);
  expect((await client.auth.getSession()).data.session?.user.user_metadata).toEqual({ name: "MossyLantern", has_old_account: true });
  expect((await client.from("saved_items").select()).data).toEqual([{ sentAs: "Bearer first" }]);
});

it("renews before the token runs out while the page is open", async () => {
  const client = start();
  await tokenOf(client);
  answer = () => Response.json(session("second"));
  await vi.advanceTimersByTimeAsync(200_000);
  expect(calls).toHaveLength(2);
  expect(await tokenOf(client)).toBe("second");
});

it("keeps the token through a short outage, then fails instead of acting as a visitor", async () => {
  const client = start();
  await tokenOf(client);
  answer = () => new Response(null, { status: 503 });
  await vi.advanceTimersByTimeAsync(230_000);
  expect(await tokenOf(client)).toBe("first");
  await vi.advanceTimersByTimeAsync(20_000);
  const { data, error } = await client.from("saved_items").insert({});
  expect(data).toBeNull();
  expect(error?.message).toContain("Could not check your sign-in.");
  answer = () => Response.json(session("later"));
  expect(await tokenOf(client)).toBe("later");
});

it("tells the page once when someone signs in or their session ends", async () => {
  const events: unknown[] = [];
  answer = () => Response.json({ session: null });
  const client = start();
  client.auth.onAuthStateChange((event, next) => void events.push([event, next?.user.id]));
  await client.auth.getSession();
  expect(events).toEqual([]);

  const [, becameVisible] = vi.mocked(document.addEventListener).mock.calls[0] as [string, () => void];
  answer = () => Response.json(session("first"));
  becameVisible();
  await vi.advanceTimersByTimeAsync(0);
  becameVisible();
  await vi.advanceTimersByTimeAsync(0);
  answer = () => Response.json({ session: null });
  await vi.advanceTimersByTimeAsync(200_000);
  expect(events).toEqual([["SIGNED_IN", "user-1"], ["SIGNED_OUT", undefined]]);
});

it("says so when signing out fails, and stays signed in", async () => {
  const client = start();
  await tokenOf(client);
  answer = () => new Response(null, { status: 503 });
  expect((await client.auth.signOut()).error?.message).toBe("Try again in a moment.");
  expect(await tokenOf(client)).toBe("first");
  answer = () => new Response(null, { status: 204 });
  expect((await client.auth.signOut()).error).toBeNull();
  expect(await tokenOf(client)).toBeUndefined();
});
