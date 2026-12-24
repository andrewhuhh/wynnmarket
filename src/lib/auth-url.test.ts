import { expect, it } from "vitest";
import { getAuthRedirectState, getCleanAuthRedirectUrl } from "./auth-url";

const at = (href: string) => ({ href, hash: new URL(href).hash }) as Location;

it("clears away what Supabase Auth leaves in the address when it refuses, and nothing else", () => {
  const refused = at("https://wynnmarket.example/trade?search=warp#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed&sb=");
  expect(getAuthRedirectState(refused).hasOAuthParams).toBe(true);
  expect(getCleanAuthRedirectUrl(refused)).toBe("https://wynnmarket.example/trade?search=warp");

  const ordinary = at("https://wynnmarket.example/trade?search=warp#mine");
  expect(getAuthRedirectState(ordinary).hasOAuthParams).toBe(false);
  expect(getCleanAuthRedirectUrl(ordinary)).toBe(ordinary.href);
});
