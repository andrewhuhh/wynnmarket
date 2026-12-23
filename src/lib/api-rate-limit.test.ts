import { describe, expect, it } from "vitest";
import { getClientIp } from "./api-rate-limit";

const ip = (headers: Record<string, string>) =>
  getClientIp(new Request("https://wynnmarket.com", { headers }));

describe("getClientIp", () => {
  it("ignores a forged forwarding header when Cloudflare names the visitor", () => {
    expect(ip({ "x-forwarded-for": "1.1.1.1, 2.2.2.2", "cf-connecting-ip": "2.2.2.2" })).toBe("2.2.2.2");
  });

  it("falls back to the forwarding header without Cloudflare", () => {
    expect(ip({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" })).toBe("1.1.1.1");
    expect(ip({})).toBe("unknown");
  });
});
