"use client";

import { useEffect, useState } from "react";
import ShapeGrid from "../effects/shape-grid";
import {
  DEFAULT_HERO_GRID_VARIATION,
  HERO_GRID_VARIATIONS,
  type HeroGridVariation,
} from "./hero-grid-variations";

/*
 * The grid behind the landing page hero. It is drawn on a canvas, which cannot
 * read CSS variables directly, so the theme colors are looked up on mount and
 * whenever the active Astryx color scheme changes. As the visitor scrolls, the
 * grid tilts back like a floor, drifts, and flashes a ripple; the cells under
 * the pointer light up. With reduced motion the component draws a still grid.
 */

/** How bright the resting grid lines are, from 0 (hidden) to 1 (the theme's full border color). */
const GRID_OPACITY = 0.5;
/** How bright the cells get under the pointer and in the scroll ripple, from 0 (off) to 1 (strongest). */
const GRID_HIGHLIGHT = 0.6;

function themeColor(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

/** Scales the transparency of an `rgb()`, `rgba()`, `#rrggbb` or `#rrggbbaa` color; other formats use color-mix. */
function scaleAlpha(color: string, factor: number) {
  const rgb = color.match(
    /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/,
  );
  if (rgb) {
    return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${Number(rgb[4] ?? 1) * factor})`;
  }
  const hex = color.match(
    /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i,
  );
  if (hex) {
    const alpha = hex[4] ? parseInt(hex[4], 16) / 255 : 1;
    return `rgba(${parseInt(hex[1]!, 16)}, ${parseInt(hex[2]!, 16)}, ${parseInt(hex[3]!, 16)}, ${alpha * factor})`;
  }
  return factor >= 1
    ? color
    : `color-mix(in srgb, ${color} ${Math.round(factor * 100)}%, transparent)`;
}

function readGridColors() {
  return {
    line: scaleAlpha(
      themeColor("--color-border", "rgba(0, 212, 255, 0.35)"),
      GRID_OPACITY,
    ),
    hover: scaleAlpha(
      themeColor("--color-border-emphasized", "#00d4ff"),
      Math.min(1, GRID_HIGHLIGHT * 1.5),
    ),
  };
}

export function HeroGrid({
  variation = DEFAULT_HERO_GRID_VARIATION,
  introSpeed,
  restingOpacity,
}: {
  variation?: HeroGridVariation;
  /** Optional override for the opening animation speed multiplier (defaults to the variation's configured speed or 1). */
  introSpeed?: number;
  /** Optional opacity (0 to 1) the grid smoothly fades to after the opening animation ends. */
  restingOpacity?: number;
}) {
  const [colors, setColors] = useState<{ line: string; hover: string } | null>(
    null,
  );
  const config = HERO_GRID_VARIATIONS[variation];

  useEffect(() => {
    const update = () => setColors(readGridColors());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-astryx-scheme", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <div
      aria-hidden
      className="pullup-hero-grid"
      data-testid="hero-grid"
      data-grid-variation={config.id}
      data-grid-resting-opacity={restingOpacity}
    >
      {colors && (
        <ShapeGrid
          key={config.id}
          cellSize={44}
          direction="none"
          speed={0}
          lineColor={colors.line}
          hoverColor={colors.hover}
          fillOpacity={0.25 * GRID_HIGHLIGHT}
          glow={0.5 * GRID_HIGHLIGHT}
          clickCascade={false}
          introPattern={config.pattern}
          introDuration={config.duration}
          introSequence={config.sequence}
          introSpeed={introSpeed ?? config.speed ?? 1}
          restingOpacity={restingOpacity}
          fade={0.9}
          scrollTilt={50}
          scrollDrift={0.35}
          scrollGlow={GRID_HIGHLIGHT}
        />
      )}
    </div>
  );
}
