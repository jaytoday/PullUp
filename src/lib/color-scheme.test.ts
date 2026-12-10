import { describe, expect, it } from "vitest";
import {
  COLOR_SCHEME_INIT_SCRIPT,
  DEFAULT_COLOR_SCHEME_ID,
  resolveSchemeSelection,
} from "./color-scheme";

describe("resolveSchemeSelection", () => {
  it("defaults to Lagoon dark when no scheme is provided", () => {
    expect(DEFAULT_COLOR_SCHEME_ID).toBe("lagoon");
    expect(resolveSchemeSelection(null)).toEqual({ schemeId: "lagoon", mode: "dark" });
    expect(resolveSchemeSelection("")).toEqual({ schemeId: "lagoon", mode: "dark" });
    expect(resolveSchemeSelection("lagoon")).toEqual({ schemeId: "lagoon", mode: "dark" });
  });

  it("resolves known dark, light, and Cyanotype schemes", () => {
    expect(resolveSchemeSelection("cyanotype")).toEqual({ schemeId: "cyanotype", mode: "dark" });
    expect(resolveSchemeSelection("ember")).toEqual({ schemeId: "ember", mode: "dark" });
    expect(resolveSchemeSelection("  Paper  ")).toEqual({ schemeId: "paper", mode: "light" });
    expect(resolveSchemeSelection("dossier")).toEqual({ schemeId: "dossier", mode: "dark" });
  });

  it("supports explicit mode overrides for adaptive or custom testing", () => {
    expect(resolveSchemeSelection("dossier", "light")).toEqual({ schemeId: "dossier", mode: "light" });
    expect(resolveSchemeSelection("paper", "dark")).toEqual({ schemeId: "paper", mode: "dark" });
  });

  it("falls back to default when the scheme id is unknown", () => {
    expect(resolveSchemeSelection("not-a-real-scheme")).toEqual({ schemeId: "lagoon", mode: "dark" });
  });

  it("bakes known schemes and default into the head init script", () => {
    expect(COLOR_SCHEME_INIT_SCRIPT).toContain("lagoon");
    expect(COLOR_SCHEME_INIT_SCRIPT).toContain("paper");
    expect(COLOR_SCHEME_INIT_SCRIPT).toContain("data-astryx-scheme");
  });
});
