import { describe, expect, it } from "vitest";
import {
  DEFAULT_HERO_GRID_VARIATION,
  HERO_GRID_VARIATIONS,
  parseHeroGridVariation,
} from "./hero-grid-variations";

describe("parseHeroGridVariation", () => {
  it("falls back to the default variation when missing or invalid", () => {
    expect(parseHeroGridVariation(undefined)).toBe(DEFAULT_HERO_GRID_VARIATION);
    expect(parseHeroGridVariation("")).toBe(DEFAULT_HERO_GRID_VARIATION);
    expect(parseHeroGridVariation("0")).toBe(DEFAULT_HERO_GRID_VARIATION);
    expect(parseHeroGridVariation("11")).toBe(DEFAULT_HERO_GRID_VARIATION);
    expect(parseHeroGridVariation("2.5")).toBe(DEFAULT_HERO_GRID_VARIATION);
    expect(parseHeroGridVariation("abc")).toBe(DEFAULT_HERO_GRID_VARIATION);
  });

  it("parses valid variations 1 through 10 and array params", () => {
    for (let i = 1; i <= 10; i++) {
      expect(parseHeroGridVariation(String(i))).toBe(i);
      expect(HERO_GRID_VARIATIONS[i as keyof typeof HERO_GRID_VARIATIONS].id).toBe(i);
    }
    expect(parseHeroGridVariation(["4", "7"])).toBe(4);
  });
});
