import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  fetchLootpoolItems,
  fetchTrademarketHistory,
  fetchTrademarketItemPrice,
  fetchWynnventoryItem,
} from "./wynnventory";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeAll(() => {
  vi.stubEnv("WYNNVENTORY_API_KEY", "test-key");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Wynnventory API v2 client", () => {
  it("uses the v2 price route, unwraps data, and omits tier zero", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        data: {
          lowest_price: 100,
          highest_price: 200,
          average_price: 150,
          average_mid_80_percent_price: 150,
          p50_price: 150,
          average_p50_ema_price: 150,
          total_count: 2,
          unidentified_lowest_price: null,
          unidentified_highest_price: null,
          unidentified_average_price: null,
          unidentified_p50_price: null,
          unidentified_average_p50_ema_price: null,
          unidentified_average_mid_80_percent_price: null,
          unidentified_count: 0,
          icon: { format: "attribute", value: "ward.blue" },
        },
      })
    );

    const result = await fetchTrademarketItemPrice("Blue Ward", { tier: 0 });

    expect(result.lowest_price).toBe(100);
    expect(result.icon).toEqual({ format: "attribute", value: "ward.blue" });
    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toBe(
      "https://wynnventory.com/api/v2/market/items/Blue%20Ward/price"
    );
  });

  it("loads every v2 history page", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ timestamp: "2026-09-17T00:00:00Z" }],
          pagination: { page: 1, page_size: 200, total_items: 2, total_pages: 2 },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ timestamp: "2026-09-18T00:00:00Z" }],
          pagination: { page: 2, page_size: 200, total_items: 2, total_pages: 2 },
        })
      );

    const result = await fetchTrademarketHistory("Divzer", { tier: null });

    expect(result).toHaveLength(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "/api/v2/market/items/Divzer/history?page=1&page_size=200"
    );
    expect(String(fetchMock.mock.calls[1][0])).toContain("page=2&page_size=200");
  });

  it("maps an absent current pool to an empty collection", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ error: { code: "not_found", message: "No current pool" } }, 404)
    );

    await expect(fetchLootpoolItems()).resolves.toEqual([]);
  });

  it("uses the authenticated v2 item route", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ data: { displayName: "Copper Rod T3", type: "tool" } })
    );

    await expect(fetchWynnventoryItem("Copper Rod T3")).resolves.toEqual({
      displayName: "Copper Rod T3",
      type: "tool",
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wynnventory.com/api/v2/items/Copper%20Rod%20T3"
    );
  });
});
