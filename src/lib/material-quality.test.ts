import { describe, expect, it } from "vitest";
import { parseMaterialQualityTier } from "./material-quality";

describe("parseMaterialQualityTier", () => {
  it.each(["1", "2", "3"])("accepts material tier %s", (value) => {
    expect(parseMaterialQualityTier(value)).toBe(Number(value));
  });

  it.each([null, undefined, "", "0", "4", "1.5", "01", "all", "I"])(
    "ignores unsupported quality %s",
    (value) => {
      expect(parseMaterialQualityTier(value)).toBeNull();
    }
  );
});
