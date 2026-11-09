import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchWynnbuilderData,
  getWynnbuilderVersionName,
  WYNNBUILDER_DATA_BASE,
} from "./wynnbuilder-data";
import { decodeWynnbuilderBuild } from "./wynnbuilder-decoder";
import { extractWynnbuilderHash } from "./wynnbuilder-hash";

vi.mock("next/cache", () => ({
  unstable_cache: (callback: unknown) => callback,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { from: vi.fn(() => { throw new Error("Unexpected database access"); }) },
}));

const items = [
  { id: 2445, name: "Morph-Stardust" },
  { id: 2443, name: "Morph-Steel" },
  { id: 2442, name: "Morph-Iron" },
  { id: 2440, name: "Morph-Gold" },
  { id: 2439, name: "Morph-Emerald" },
  { id: 2436, name: "Morph-Amethyst" },
  { id: 2441, name: "Morph-Ruby" },
  { id: 3339, name: "Torrential Tide" },
];

const encoding = {
  EQUIPMENT_KIND: { NORMAL: 0, CRAFTED: 1, CUSTOM: 2, BITLEN: 2 },
  EQUIPMENT_POWDERS_FLAG: { NO_POWDERS: 0, HAS_POWDERS: 1, BITLEN: 1 },
  EQUIPMENT_NUM: 9,
  ITEM_ID_BITLEN: 13,
};

function mockVersionData(versionName: string) {
  const payloads: Record<string, unknown> = {
    "items.json": { items },
    "recipes.json": { recipes: [] },
    "ingreds.json": { ingreds: [] },
    "encoding_consts.json": encoding,
  };
  const fetchMock = vi.fn(async (url: string) => {
    const file = url.replace(`${WYNNBUILDER_DATA_BASE}/${versionName}/`, "");
    if (!(file in payloads)) throw new Error(`Unexpected fetch: ${url}`);
    return Response.json(payloads[file]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Wynnbuilder version compatibility", () => {
  it.each([
    [0, "2.0.1.1"],
    [23, "2.1.6.0"],
    [32, "2.2.2.0"],
    [33, "2.2.3.0"],
    [34, "2.2.4.0"],
  ])("maps version %i to %s", (versionId, versionName) => {
    expect(getWynnbuilderVersionName(versionId)).toBe(versionName);
  });

  it.each([
    [33, "2.2.3.0"],
    [34, "2.2.4.0"],
  ])("loads version %i from its upstream data directory", async (versionId, versionName) => {
    const fetchMock = mockVersionData(versionName);

    await expect(fetchWynnbuilderData(versionId)).resolves.toEqual({
      versionId,
      versionName,
      items,
      recipes: [],
      encoding,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("decodes the reported 2.2.4.0 build into all nine equipment slots", async () => {
    mockVersionData("2.2.4.0");
    const hash = extractWynnbuilderHash(
      "https://wynnbuilder.github.io/builder/#CY0Ec0Z9iO29c0Y9GCHX9KC13D2"
    );

    await expect(decodeWynnbuilderBuild(hash)).resolves.toEqual({
      hash: "CY0Ec0Z9iO29c0Y9GCHX9KC13D2",
      versionId: 34,
      versionName: "2.2.4.0",
      slots: [
        { slot: "Helmet", kind: "normal", name: "Morph-Stardust" },
        { slot: "Chestplate", kind: "normal", name: "Morph-Steel" },
        { slot: "Leggings", kind: "normal", name: "Morph-Iron" },
        { slot: "Boots", kind: "normal", name: "Morph-Gold" },
        { slot: "Ring 1", kind: "normal", name: "Morph-Emerald" },
        { slot: "Ring 2", kind: "normal", name: "Morph-Emerald" },
        { slot: "Bracelet", kind: "normal", name: "Morph-Amethyst" },
        { slot: "Necklace", kind: "normal", name: "Morph-Ruby" },
        { slot: "Weapon", kind: "normal", name: "Torrential Tide" },
      ],
    });
  });

  it("still rejects unknown version IDs before fetching data", async () => {
    const fetchMock = mockVersionData("2.2.4.0");

    expect(getWynnbuilderVersionName(1023)).toBeNull();
    await expect(fetchWynnbuilderData(1023)).rejects.toThrow(
      "Unsupported WynnBuilder version id: 1023"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
