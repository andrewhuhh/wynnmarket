import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({ createSupabaseAdminClient: vi.fn() }));

import { isOfficialItemDataFresh } from "./official-item-data";

describe("isOfficialItemDataFresh", () => {
  const now = Date.UTC(2026, 8, 18, 18, 0, 0);

  it("accepts data refreshed within the last day", () => {
    expect(isOfficialItemDataFresh("2026-09-18T12:00:00.000Z", now)).toBe(true);
  });

  it("refreshes missing, invalid, and stale data", () => {
    expect(isOfficialItemDataFresh(null, now)).toBe(false);
    expect(isOfficialItemDataFresh("invalid", now)).toBe(false);
    expect(isOfficialItemDataFresh("2026-09-17T17:59:59.000Z", now)).toBe(false);
  });
});
