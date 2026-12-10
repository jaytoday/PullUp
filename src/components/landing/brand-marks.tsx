"use client";

import { useId } from "react";

const DECISION_TREE_A_PATHS = [
  "M 467.00 445.00 L 467.00 326.00 L 394.00 326.00 L 512.00 150.00 L 630.00 326.00 L 557.00 326.00 L 557.00 445.00 Z",
  "M 552.10 356.43 L 392.29 670.06 L 448.42 698.67 L 279.56 792.20 L 255.97 600.60 L 312.10 629.20 L 471.90 315.57 Z",
  "M 552.10 315.57 L 711.90 629.20 L 768.03 600.60 L 744.44 792.20 L 575.58 698.67 L 631.71 670.06 L 471.90 356.43 Z",
  "M 396.85 562.00 L 627.15 562.00 L 664.86 636.00 L 359.14 636.00 Z",
] as const;

/** PullUp mark: a crisp "P" stroke rising into a merge dot, themed with Cyanotype tokens. */
export function PullUpMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      style={{ flexShrink: 0, display: "block" }}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        fill="var(--color-background-muted)"
        stroke="var(--color-border-emphasized)"
        strokeWidth="1.5"
      />
      <path
        d="M10 22.5V9.5h6.5a4 4 0 0 1 0 8H13.5"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.5" cy="22" r="2.6" fill="var(--color-text-primary)" />
    </svg>
  );
}

/** The circular yellow AskWithAI decision-tree "A" mark, matching askwith.ai. */
export function AskWithAIMark({ size = 20 }: { size?: number }) {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const sheenId = `${uid}-sheen`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      style={{ flexShrink: 0, display: "block" }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="18%" y1="6%" x2="82%" y2="96%">
          <stop offset="0%" stopColor="#FFDB4D" />
          <stop offset="50%" stopColor="#FFCC00" />
          <stop offset="100%" stopColor="#E6AE00" />
        </linearGradient>
        <radialGradient id={sheenId} cx="34%" cy="20%" r="70%">
          <stop offset="0%" stopColor="#FFFBE0" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#FFFBE0" stopOpacity="0" />
          <stop offset="100%" stopColor="#8A6200" stopOpacity="0.14" />
        </radialGradient>
      </defs>
      <circle cx="512" cy="512" r="504" fill={`url(#${bgId})`} />
      <circle cx="512" cy="512" r="504" fill={`url(#${sheenId})`} />
      <circle
        cx="512"
        cy="512"
        r="497"
        fill="none"
        stroke="#FFF9D6"
        strokeOpacity="0.30"
        strokeWidth="6"
      />
      <g fill="#FFFFFF">
        {DECISION_TREE_A_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
