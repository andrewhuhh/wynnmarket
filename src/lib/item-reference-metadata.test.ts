import { describe, expect, it } from "vitest";

import { getItemReferenceMetadata } from "./item-reference-metadata";

describe("item reference metadata", () => {
  it("provides sourced capacity and conversion metadata for pouch tiers", () => {
    expect(getItemReferenceMetadata("Emerald Pouch", "EmeraldPouchItem", 10)).toMatchObject({
      details: [
        { label: "Capacity", value: "4 Stacks (1,048,576 Emeralds)" },
        { label: "Conversion", value: "Up to Liquid Emeralds" },
      ],
      sourceUrl: "https://wynncraft.wiki.gg/wiki/Emerald_Pouch",
    });
  });

  it("uses the real currency denominations", () => {
    expect(getItemReferenceMetadata("Emerald Block", "EmeraldItem", null)?.details[0]?.value).toBe("64 Emeralds");
    expect(getItemReferenceMetadata("Liquid Emerald", "EmeraldItem", null)?.details[0]?.value).toBe("4,096 Emeralds");
    expect(getItemReferenceMetadata("Emerald", "EmeraldItem", null)?.sourceUrl).toBe(
      "https://wynncraft.wiki.gg/wiki/Emeralds"
    );
  });
});
