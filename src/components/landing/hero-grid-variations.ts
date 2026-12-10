import type {
  ShapeGridIntroPattern,
  ShapeGridIntroStep,
} from "../effects/shape-grid";

export type HeroGridVariation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** Default opening grid animation variation for the landing page when no `grid-variation` query parameter is set. */
export const DEFAULT_HERO_GRID_VARIATION: HeroGridVariation = 2;

export interface HeroGridVariationConfig {
  id: HeroGridVariation;
  name: string;
  pattern?: ShapeGridIntroPattern;
  duration?: number;
  /** Optional speed multiplier for the opening animation (1 = normal, 1.2 = 1.2x faster). */
  speed?: number;
  sequence?: ShapeGridIntroStep[];
}

export const HERO_GRID_VARIATIONS: Record<
  HeroGridVariation,
  HeroGridVariationConfig
> = {
  1: { id: 1, name: "Current quick radial", pattern: "radial", speed: 1.2 },
  2: {
    id: 2,
    name: "Slow radial pulse with echo",
    pattern: "radial-echo",
    duration: 3.2,
  },
  3: {
    id: 3,
    name: "Horizontal scan sweep",
    pattern: "scan-sweep",
    duration: 3.8,
  },
  4: {
    id: 4,
    name: "Diamond decision cascade",
    pattern: "diamond-cascade",
    duration: 4.5,
  },
  5: {
    id: 5,
    name: "Organic cluster wakeup",
    pattern: "cluster-wakeup",
    duration: 5.5,
    speed: 2.25,
  },
  6: {
    id: 6,
    name: "Quick radial then horizontal scan sweep",
    sequence: [
      { pattern: "radial", startAt: 0, duration: 0.85 },
      { pattern: "scan-sweep", startAt: 0.8, duration: 3.8 },
    ],
  },
  7: {
    id: 7,
    name: "Horizontal scan sweep then diamond decision cascade",
    sequence: [
      { pattern: "scan-sweep", startAt: 0, duration: 2.6 },
      { pattern: "diamond-cascade", startAt: 2.45, duration: 3.9 },
    ],
  },
  8: {
    id: 8,
    name: "Slow radial pulse then organic cluster wakeup",
    sequence: [
      { pattern: "radial-echo", startAt: 0, duration: 2.6 },
      { pattern: "cluster-wakeup", startAt: 2.45, duration: 4.3 },
    ],
  },
  9: {
    id: 9,
    name: "Diamond decision cascade then horizontal scan sweep",
    sequence: [
      { pattern: "diamond-cascade", startAt: 0, duration: 2.72 },
      { pattern: "scan-sweep", startAt: 1.55, duration: 2.72 },
    ],
  },
  10: {
    id: 10,
    name: "Organic cluster wakeup then slow radial pulse with echo",
    sequence: [
      { pattern: "cluster-wakeup", startAt: 0, duration: 4.0 },
      { pattern: "radial-echo", startAt: 3.85, duration: 3.3 },
    ],
  },
};

export function parseHeroGridVariation(
  value?: string | string[],
  fallback: HeroGridVariation = DEFAULT_HERO_GRID_VARIATION,
): HeroGridVariation {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10) {
    return parsed as HeroGridVariation;
  }
  return fallback;
}
