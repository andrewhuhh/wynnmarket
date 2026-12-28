import { afterEach, beforeEach, expect, it, vi } from "vitest";

const at = (href: string) => ({ href, hash: new URL(href).hash }) as Location;
const refused = at("https://wynnmarket.example/trade?search=warp#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed&sb=");

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

it("clears away what Supabase Auth leaves in the address when it refuses, and nothing else", async () => {
  vi.stubEnv("NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED", "true");
  const { getAuthRedirectState, getCleanAuthRedirectUrl } = await import("./auth-url");
  expect(getAuthRedirectState(refused).hasOAuthParams).toBe(true);
  expect(getCleanAuthRedirectUrl(refused)).toBe("https://wynnmarket.example/trade?search=warp");

  const ordinary = at("https://wynnmarket.example/trade?search=warp#mine");
  expect(getAuthRedirectState(ordinary).hasOAuthParams).toBe(false);
  expect(getCleanAuthRedirectUrl(ordinary)).toBe(ordinary.href);
});

it("leaves the address as it was without platform sign-in", async () => {
  vi.stubEnv("NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED", "");
  const { getCleanAuthRedirectUrl } = await import("./auth-url");
  expect(getCleanAuthRedirectUrl(refused)).toBe(refused.href);
});
