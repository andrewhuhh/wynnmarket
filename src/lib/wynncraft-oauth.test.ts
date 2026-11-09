import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { POST as startOAuth } from "@/app/api/wynncraft/oauth/start/route";
import {
  createOAuthStateCookieValue,
  parseOAuthStateCookieValue,
  WYNNCRAFT_OAUTH_STATE_COOKIE,
} from "./wynncraft-oauth";

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(),
}));

const originalEnv = { ...process.env };

function setBaseEnvironment() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  process.env.NEXT_PUBLIC_SITE_URL = "https://wynnmarket.com";
  process.env.VERCEL_ENV = "production";
  process.env.WYNNCRAFT_CLIENT_ID = "test-client-id";
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.WYNNCRAFT_CLIENT_SECRET;
  delete process.env.WYNNCRAFT_OAUTH_APPLICATION_TYPE;
}

describe("Wynncraft OAuth configuration", () => {
  beforeEach(() => {
    setBaseEnvironment();
    vi.mocked(createClient).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("returns a structured unavailable response when the admin key is missing", async () => {
    const response = await startOAuth(
      new NextRequest("https://wynnmarket.com/api/wynncraft/oauth/start", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-user-token",
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Wynncraft linking is temporarily unavailable.",
      code: "server_configuration",
    });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("keeps unauthenticated link starts as an authentication error", async () => {
    const response = await startOAuth(
      new NextRequest("https://wynnmarket.com/api/wynncraft/oauth/start", { method: "POST" })
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Sign in before linking Wynncraft.",
    });
  });

  it("rejects a private application without its client secret", async () => {
    process.env.SUPABASE_SECRET_KEY = "test-admin-key";
    process.env.WYNNCRAFT_OAUTH_APPLICATION_TYPE = "private";

    const response = await startOAuth(
      new NextRequest("https://wynnmarket.com/api/wynncraft/oauth/start", {
        method: "POST",
        headers: { Authorization: "Bearer valid-user-token" },
      })
    );

    expect(response.status).toBe(503);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("starts OAuth and writes a signed state cookie when configured", async () => {
    process.env.SUPABASE_SECRET_KEY = "test-admin-key";
    vi.mocked(createClient).mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "test-user-id" } },
          error: null,
        }),
      },
    } as unknown as ReturnType<typeof createClient>);

    const response = await startOAuth(
      new NextRequest("https://www.wynnmarket.com/api/wynncraft/oauth/start", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-user-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ returnTo: "/items?sort=price" }),
      })
    );
    const body = (await response.json()) as { url: string };
    const authorizeUrl = new URL(body.url);

    expect(response.status).toBe(200);
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe("https://wynncraft.com/authorize");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(
      "https://wynnmarket.com/api/wynncraft/oauth/callback"
    );
    expect(authorizeUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(response.headers.get("set-cookie")).toContain(`${WYNNCRAFT_OAUTH_STATE_COOKIE}=`);
    expect(response.headers.get("set-cookie")).toContain("Domain=.wynnmarket.com");
  });

});

describe("Wynncraft OAuth state", () => {
  beforeEach(() => {
    setBaseEnvironment();
    process.env.SUPABASE_SECRET_KEY = "test-admin-key";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("round trips signed state and rejects tampering", () => {
    const state = {
      state: "state-value",
      verifier: "verifier-value",
      userId: "user-id",
      redirectUri: "https://wynnmarket.com/api/wynncraft/oauth/callback",
      returnTo: "/items",
      createdAt: 1_787_292_000_000,
    };
    const value = createOAuthStateCookieValue(state);

    expect(parseOAuthStateCookieValue(value)).toEqual(state);
    expect(parseOAuthStateCookieValue(`${value.slice(0, -1)}x`)).toBeNull();
  });
});
