import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/wynnventory", () => ({ fetchWynnventoryItem: vi.fn() }));
vi.mock("@/lib/official-item-data", () => ({ fetchOfficialItemData: vi.fn() }));

import { fetchWynnventoryItem } from "@/lib/wynnventory";
import { fetchOfficialItemData } from "@/lib/official-item-data";
import { GET } from "./route";

const nativeItem = {
  displayName: "Divzer", internalName: "Divzer", type: "weapon", subType: "bow",
  tier: "mythic", requirements: { level: 97 },
};

function getItem(name = "Divzer") {
  return GET(new Request(`http://localhost/api/wynncraft/items/${name}`), {
    params: Promise.resolve({ name }),
  });
}

describe("GET /api/wynncraft/items/[name]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    vi.mocked(fetchOfficialItemData).mockResolvedValue(null);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("returns normalized V2 metadata as a native item array with caching", async () => {
    vi.mocked(fetchWynnventoryItem).mockResolvedValue({
      name: "Divzer", item_type: "weapon", item_subtype: "bow", rarity: "Mythic",
      requirements: { Level: 97 },
    });

    const response = await getItem();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{
      displayName: "Divzer", type: "weapon", subType: "bow", tier: "mythic",
      requirements: { level: 97 },
    }]);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=1800, stale-while-revalidate=3600");
    expect(fetch).not.toHaveBeenCalled();
    expect(fetchOfficialItemData).not.toHaveBeenCalled();
  });

  it.each([nativeItem, [nativeItem]])("returns native fallback objects and arrays in the same shape", async (payload) => {
    vi.mocked(fetchWynnventoryItem).mockRejectedValue(new Error("Proxy unavailable"));
    vi.mocked(fetch).mockResolvedValue(Response.json(payload));

    const response = await getItem();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([nativeItem]);
    expect(response.headers.get("Cache-Control")).toContain("max-age=1800");
  });

  it("falls back for item types unsupported by the proxy without altering native fields", async () => {
    vi.mocked(fetchWynnventoryItem).mockResolvedValue(null);
    const ingredient = {
      displayName: "Test Ingredient", type: "ingredient", tier: 3,
      consumableOnlyIDs: { charges: 3 }, ingredientPositionModifiers: { not_touching: 10 },
    };
    vi.mocked(fetch).mockResolvedValue(Response.json(ingredient));

    expect(await (await getItem("Test%20Ingredient")).json()).toEqual([ingredient]);
    expect(fetchWynnventoryItem).toHaveBeenCalledWith("Test Ingredient");
  });

  it.each([{}, [], { error: "upstream failure" }])("does not return unusable proxy data: %j", async (payload) => {
    vi.mocked(fetchWynnventoryItem).mockResolvedValue(payload);
    vi.mocked(fetch).mockResolvedValue(Response.json([nativeItem]));

    expect(await (await getItem()).json()).toEqual([nativeItem]);
  });

  it("continues to ascended resolution when direct search has no usable results", async () => {
    vi.mocked(fetchWynnventoryItem).mockResolvedValue(null);
    vi.mocked(fetch).mockResolvedValue(Response.json([]));
    const ascended = { ...nativeItem, internalName: "Masterwork Divzer" };
    vi.mocked(fetchOfficialItemData).mockResolvedValue(ascended);

    const response = await getItem("Masterwork%20Divzer");

    expect(await response.json()).toEqual([ascended]);
    expect(fetchOfficialItemData).toHaveBeenCalledWith("Masterwork Divzer");
    expect(response.headers.get("Cache-Control")).toContain("max-age=1800");
  });

  it("returns 404 when all sources fail to resolve metadata", async () => {
    vi.mocked(fetchWynnventoryItem).mockResolvedValue(null);
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: "not found" }));

    const response = await getItem();

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Official item data not found" });
  });
});
