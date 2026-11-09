import { describe, expect, it } from "vitest";

import { extractWynnbuilderHash } from "./wynnbuilder-hash";

describe("extractWynnbuilderHash", () => {
  const hash = "CW0dp000000000000000000000";

  it("extracts bare hashes and Wynnbuilder URLs", () => {
    expect(extractWynnbuilderHash(hash)).toBe(hash);
    expect(
      extractWynnbuilderHash(`https://wynnbuilder.github.io/builder/#${hash}`)
    ).toBe(hash);
  });

  it("ignores the description included by Copy for sharing", () => {
    expect(
      extractWynnbuilderHash(
        `https://wynnbuilder.github.io/builder/#${hash}\n> Wynnbuilder build:\n> Third Eye`
      )
    ).toBe(hash);
    expect(extractWynnbuilderHash(`${hash}\nWynnBuilder build:\n> Third Eye`)).toBe(
      hash
    );
  });

  it("preserves every character in the Wynnbuilder base64 alphabet", () => {
    expect(extractWynnbuilderHash("C0azAZ9+-+Z-\nWynnBuilder build:")).toBe(
      "C0azAZ9+-+Z-"
    );
  });

  it("returns an empty string for missing hashes", () => {
    expect(extractWynnbuilderHash("")).toBe("");
    expect(extractWynnbuilderHash("# \nWynnBuilder build:")).toBe("");
  });
});
