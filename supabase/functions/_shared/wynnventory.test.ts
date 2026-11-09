import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAveragePrice, fetchItemListings, fetchListingsPage, listingKey, normalizeListing, type V2Listing } from "./wynnventory";

const listing: V2Listing = {
  name: "Divzer", tier: null, amount: 1, listing_price: 1200000,
  timestamp: "2026-09-23T07:00:00Z", item_type: "gear", subtype: "bow",
  rarity: "mythic", shiny: false, shiny_stat: null, unidentified: false,
  overall_roll: 80, reroll_count: 2, stat_rolls: [{ apiName: "lifeSteal", rollPercentage: 80 }],
  icon: { format: "attribute", value: "bow.thunder3" },
};

afterEach(() => vi.restoreAllMocks());

describe("V2 ingestion", () => {
  it("uses authenticated paginated V2 listings and normalizes the internal vocabulary", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      data: [listing], pagination: { page: 2, page_size: 200, total_items: 450, total_pages: 3 },
    }));
    const result = await fetchListingsPage("test-key", { page: 2, page_size: 200 });
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://wynnventory.com/api/v2/market/listings?page=2&page_size=200&sort=timestamp_desc");
    expect(options?.headers).toMatchObject({ Authorization: "Api-Key test-key" });
    expect(result.total).toBe(450);
    expect(result.items[0]).toMatchObject({
      name: "Divzer", type: "BOW", item_type: "GearItem", rarity: "Mythic",
      timestamp: "2026-09-23T07:00:00.000Z", stat_rolls: listing.stat_rolls,
    });
    expect(result.items[0]).not.toHaveProperty("hash_code");
    expect(result.items[0]).not.toHaveProperty("mod_version");
  });

  it.each([0, undefined])("omits invalid tier %s while encoding item-name queries", async (tier) => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      data: [], pagination: { total_items: 0, total_pages: 0 },
    }));
    await fetchListingsPage("key", { page: 1, page_size: 50, item_name: "Bob's Tear", tier });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/api/v2/market/listings");
    expect(url.searchParams.get("item_name")).toBe("Bob's Tear");
    expect(url.searchParams.has("tier")).toBe(false);
  });

  it("round-trips tier filters and reads V2 price envelopes", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      data: { average_mid_80_percent_price: 123.6 },
    }));
    expect(await fetchAveragePrice("key", { name: "Copper Ingot", tier: 3 })).toBe(124);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wynnventory.com/api/v2/market/items/Copper%20Ingot/price?tier=3"
    );
  });

  it("omits tier zero for prices", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: {} }));
    expect(await fetchAveragePrice("key", { name: "Blue Ward", tier: 0 })).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("tier=");
  });

  it("treats missing prices as absent data but propagates authorization and upstream failures", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code: "not_found" } }, { status: 404 }));
    expect(await fetchAveragePrice("key", { name: "Unknown", tier: null })).toBeNull();
    for (const [status, code] of [[401, "invalid_api_key"], [403, "missing_scope"], [502, "upstream_unavailable"]] as const) {
      fetchMock.mockResolvedValueOnce(Response.json({ error: { code } }, { status }));
      await expect(fetchAveragePrice("key", { name: "Divzer", tier: null })).rejects.toMatchObject({ status, code });
    }
  });

  it.each([{ items: [listing] }, { data: [listing] }, { data: {}, pagination: { total_items: 1 } }])(
    "rejects malformed or legacy listing envelopes instead of silently syncing nothing",
    async (payload) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(payload));
      await expect(fetchListingsPage("key", { page: 1, page_size: 200 })).rejects.toThrow(/Invalid Wynnventory/);
    }
  );

  it("does not send unauthenticated requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    await expect(fetchListingsPage("", { page: 1, page_size: 200 })).rejects.toThrow("Missing WYNNVENTORY_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves shiny objects and detailed rolls without fabricating removed fields", () => {
    const shinyStat = { statType: { displayName: "Raids Won" }, value: 8 };
    const result = normalizeListing({ ...listing, shiny: true, shiny_stat: shinyStat });
    expect(JSON.parse(result.shiny_stat!)).toEqual(shinyStat);
    expect(result.stat_rolls).toEqual(listing.stat_rolls);
    expect(normalizeListing({ ...listing, shiny: true }).shiny_stat).toBe("Shiny");
  });

  it.each([
    ["powder", "waterpowder", "PowderItem", "WaterPowder"],
    ["rune", "uthrune", "RuneItem", "UthRune"],
    ["material", "[mining]", "MaterialItem", "[MINING]"],
    ["emerald_pouch", null, "EmeraldPouchItem", null],
    ["gathering_tool", "pickaxe", "GatheringToolItem", "PICKAXE"],
  ])("preserves stored vocabulary for %s", (item_type, subtype, expectedType, expectedSubtype) => {
    expect(normalizeListing({ ...listing, item_type, subtype })).toMatchObject({
      item_type: expectedType, type: expectedSubtype,
    });
  });

  it("deduplicates equivalent timestamps and separates tiers, prices, quantities, and snapshots", () => {
    const key = listingKey(listing);
    expect(listingKey({ ...listing, timestamp: "2026-09-23T09:00:00+02:00" })).toBe(key);
    for (const change of [
      { tier: 1 }, { amount: 2 }, { listing_price: 9 }, { timestamp: "2026-09-23T07:01:00Z" }, { name: "Other" },
      { overall_roll: 81 }, { reroll_count: 3 }, { unidentified: true },
      { shiny_stat: { value: 8 } }, { stat_rolls: [{ apiName: "lifeSteal", rollPercentage: 81 }] },
    ]) {
      expect(listingKey({ ...listing, ...change })).not.toBe(key);
    }
  });

  it("canonicalizes JSON keys for shiny and individual roll data", () => {
    const left = normalizeListing({ ...listing, shiny_stat: { value: 1, statType: { id: 8 } } });
    const right = normalizeListing({ ...listing, shiny_stat: { statType: { id: 8 }, value: 1 },
      stat_rolls: [{ rollPercentage: 80, apiName: "lifeSteal" }],
    });
    expect(listingKey(left)).toBe(listingKey(right));
  });

  it("rejects invalid identity fields", () => {
    expect(() => normalizeListing({ ...listing, timestamp: "invalid" })).toThrow();
    expect(() => normalizeListing({ ...listing, amount: NaN })).toThrow();
    expect(() => normalizeListing({ ...listing, listing_price: 1.5 })).toThrow();
  });

  it("continues through substring-only pages and keeps only exact item/tier matches", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({
        data: [{ ...listing, name: "Masterwork Divzer" }, { ...listing, tier: 3 }],
        pagination: { total_items: 3, total_pages: 2 },
      }))
      .mockResolvedValueOnce(Response.json({ data: [listing], pagination: { total_items: 3, total_pages: 2 } }));
    const result = await fetchItemListings("key", { name: "Divzer", tier: null }, {
      minTimestamp: null, maxPages: 4, pageSize: 2,
    });
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Divzer");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("page=2");
  });

  it("stops at the age cutoff without admitting older listings", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      data: [listing, { ...listing, timestamp: "2026-09-22T00:00:00Z" }],
      pagination: { total_items: 100, total_pages: 50 },
    }));
    const result = await fetchItemListings("key", { name: "Divzer", tier: null }, {
      minTimestamp: Date.parse("2026-09-23T06:00:00Z"), maxPages: 4, pageSize: 2,
    });
    expect(result).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("bounds page requests even when the upstream reports more results", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({
      data: [listing], pagination: { total_items: 1000, total_pages: 1000 },
    }));
    await fetchItemListings("key", { name: "Divzer", tier: null }, { minTimestamp: null, maxPages: 4, pageSize: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
