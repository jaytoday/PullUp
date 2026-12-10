import type { Config } from "./config";
import { blastRadius, sensitiveGroups } from "./concerns";
import type { DiffFile } from "./diff";
import { AGENT_INSTRUCTION_GLOBS, matchesAny } from "./paths";

/**
 * Low / Medium / High risk-tier classification scaled to blast radius and
 * change surface. Runs in both Node and the browser (no Node modules).
 *
 * Safety invariants enforced here:
 * - Bots and AI agents never count as trusted human authors.
 * - Sensitive paths (sign-in, permissions, payments, migrations, secrets, CI)
 *   never qualify for Low risk (0 human approvals).
 * - When the automatic circuit breaker is tripped, Low-risk changes step up
 *   from 0 human approvals to 1 human approval until revert rates recover.
 */

export const RISK_TIERS = ["low", "medium", "high"] as const;
export type RiskTier = (typeof RISK_TIERS)[number];

export const RISK_TIER_LABEL: Record<RiskTier, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const CHANGE_SURFACES = ["docs_or_flag", "product", "sensitive"] as const;
export type ChangeSurface = (typeof CHANGE_SURFACES)[number];

export const CHANGE_SURFACE_LABEL: Record<ChangeSurface, string> = {
  docs_or_flag: "Docs, copy, or feature-flagged",
  product: "Product code",
  sensitive: "Sensitive area",
};

export const DOCS_AND_INTERNAL_GLOBS = [
  "**/*.md",
  "**/*.mdx",
  "docs/**",
  "LICENSE*",
  "CHANGELOG*",
];

const FEATURE_FLAG_PATTERN = /\b(?:isFeatureEnabled|featureFlags|useFeatureFlag|getFeatureFlag|FEATURE_FLAGS|FLAGS)\b/;

const HIGH_RISK_CATEGORY_LABELS = new Set([
  "Sign-in and permissions",
  "Database migrations",
  "Payment code",
  "Secrets and environment files",
  "CI configuration",
  "Agent and review policy",
]);

const BOT_LOGIN_PATTERNS = [
  /\[bot\]$/i,
  /(?:^|[-_])bot$/i,
  /^dependabot$/i,
  /^renovate$/i,
  /^github-actions$/i,
  /^pullup(?:-app|-ci)?$/i,
  /^claude(?:-code|-bot|-agent)?$/i,
  /^codex(?:-bot|-agent)?$/i,
  /^copilot(?:-swe-agent)?$/i,
  /^cursor-agent$/i,
  /^devin(?:-ai)?$/i,
];

/** Returns true when a GitHub login belongs to a bot or automated coding agent. */
export function isBotLogin(login: string | null | undefined): boolean {
  const trimmed = (login ?? "").trim();
  if (!trimmed) return false;
  return BOT_LOGIN_PATTERNS.some((re) => re.test(trimmed));
}

const BOT_EMAIL_PATTERNS = [
  /^noreply@anthropic\.com$/i,
  /\[bot\]@users\.noreply\.github\.com$/i,
  /^action@github\.com$/i,
  /^dependabot@users\.noreply\.github\.com$/i,
];

/** Returns true when a git commit's author/committer metadata belongs to a bot or PR Steward. */
export function isBotCommitAuthor(
  author?: { name?: string | null; email?: string | null; login?: string | null } | null,
): boolean {
  if (!author) return false;
  if (isBotLogin(author.login) || isBotLogin(author.name)) return true;
  const email = (author.email ?? "").trim();
  if (email && BOT_EMAIL_PATTERNS.some((re) => re.test(email))) return true;
  return false;
}

export const STEWARD_LABELS = {
  watching: "claude-pr-steward-watching",
  working: "claude-pr-steward-is-working",
} as const;

export interface StewardState {
  watching: boolean;
  working: boolean;
}

/** Detects whether Claude PR Steward is watching or actively working on a pull request from its labels. */
export function detectStewardState(labels?: readonly string[] | null): StewardState {
  const set = new Set((labels ?? []).map((l) => l.trim().toLowerCase()));
  return {
    watching: set.has(STEWARD_LABELS.watching),
    working: set.has(STEWARD_LABELS.working),
  };
}

/** Returns true when the pull request author is a human on the repository's trusted authors list. */
export function isTrustedAuthor(author: string | null | undefined, config: Config): boolean {
  const trimmed = (author ?? "").trim().toLowerCase();
  if (!trimmed || isBotLogin(trimmed)) return false;
  return config.trustedAuthors.some((a) => a.trim().toLowerCase() === trimmed);
}

/** A change git reported only in a header (binary, mode change) or a pure rename: no text shows what it does. */
function opaqueChange(f: DiffFile): boolean {
  return !!f.binary || !!f.modeChanged || (f.lines.length === 0 && f.status === "modified");
}

/** Docs or internal-only: both the new and old path are docs, readable text, and never executable agent instructions. */
function isDocsFile(f: DiffFile, docsGlobs: string[]): boolean {
  if (f.binary || f.modeChanged) return false;
  return [f.path, f.oldPath].every(
    (p) => !p || (matchesAny(p, AGENT_INSTRUCTION_GLOBS) === null && matchesAny(p, docsGlobs) !== null),
  );
}

/**
 * Additive and feature-flagged: nothing removed, and every changed code file
 * adds its own flag guard. One flagged line in one file must not vouch for
 * unflagged code in another.
 */
function isAdditiveFeatureFlagged(files: DiffFile[], docsGlobs: string[]): boolean {
  const code = files.filter((f) => !isDocsFile(f, docsGlobs));
  if (!code.length) return false;
  for (const f of code) {
    if (f.status === "deleted" || opaqueChange(f)) return false;
    if (f.lines.some((l) => l.kind === "remove" && l.text.trim().length > 0)) return false;
    if (!f.lines.some((l) => l.kind === "add" && FEATURE_FLAG_PATTERN.test(l.text))) return false;
  }
  return true;
}

export interface RiskClassification {
  tier: RiskTier;
  surface: ChangeSurface;
  /** Final required human approvals after applying trusted-author and circuit-breaker rules. */
  requiredHumanApprovals: number;
  /** Baseline human approvals before circuit-breaker escalation. */
  baseRequiredApprovals: number;
  trustedAuthor: boolean;
  blastRadius: number;
  touchedSensitiveCategories: string[];
  circuitBreakerApplied: boolean;
  /** Plain-language summary explaining why this tier and approval count were assigned. */
  reason: string;
}

export function classifyRiskTier(input: {
  files: DiffFile[];
  config: Config;
  author?: string | null;
  circuitBreakerTripped?: boolean;
}): RiskClassification {
  const { files, config, author = "", circuitBreakerTripped = false } = input;
  const trusted = isTrustedAuthor(author, config);
  const groups = sensitiveGroups(config);
  const radius = blastRadius(files, config);

  const touchedCategories = new Set<string>();
  for (const f of files) {
    for (const p of new Set([f.path, f.oldPath].filter((x): x is string => !!x))) {
      const hit = groups.find((g) => matchesAny(p, g.globs));
      if (hit) touchedCategories.add(hit.label);
    }
  }

  const touchedList = [...touchedCategories];
  const lowApprovals = config.riskTiers.lowApprovals;
  const mediumApprovals = config.riskTiers.mediumApprovals;
  const highApprovals = config.riskTiers.highApprovals;

  if (touchedList.length > 0) {
    const hasHighCategory = touchedList.some((label) => HIGH_RISK_CATEGORY_LABELS.has(label));
    const isHigh = hasHighCategory || radius >= config.riskTiers.highRiskBlastRadius;
    const tier: RiskTier = isHigh ? "high" : "medium";
    const required = isHigh ? highApprovals : mediumApprovals;
    const labelSummary = touchedList.join(", ").toLowerCase();
    return {
      tier,
      surface: "sensitive",
      requiredHumanApprovals: required,
      baseRequiredApprovals: required,
      trustedAuthor: trusted,
      blastRadius: radius,
      touchedSensitiveCategories: touchedList,
      circuitBreakerApplied: false,
      reason: isHigh
        ? `High risk: touches ${labelSummary} (${radius} changed sensitive lines); requires ${required} human approvals.`
        : `Medium risk: touches ${labelSummary} (${radius} changed sensitive lines); requires ${required} human approval.`,
    };
  }

  const docsGlobs = [...DOCS_AND_INTERNAL_GLOBS, ...config.riskTiers.docsGlobs];
  const allDocsOrInternal = files.length > 0 && files.every((f) => isDocsFile(f, docsGlobs));
  const additiveFlagged = !allDocsOrInternal && isAdditiveFeatureFlagged(files, docsGlobs);

  if (allDocsOrInternal || additiveFlagged || files.length === 0) {
    const surfaceReason = allDocsOrInternal
      ? "documentation or internal tools only"
      : additiveFlagged
        ? "additive change behind a feature flag"
        : "no code diff";

    if (!trusted) {
      return {
        tier: "medium",
        surface: "docs_or_flag",
        requiredHumanApprovals: mediumApprovals,
        baseRequiredApprovals: mediumApprovals,
        trustedAuthor: false,
        blastRadius: 0,
        touchedSensitiveCategories: [],
        circuitBreakerApplied: false,
        reason: `Medium risk: ${surfaceReason}, but author is not on the trusted authors list; requires ${mediumApprovals} human approval.`,
      };
    }

    const circuitBreakerApplied = circuitBreakerTripped && lowApprovals === 0;
    const required = circuitBreakerApplied ? 1 : lowApprovals;
    return {
      tier: "low",
      surface: "docs_or_flag",
      requiredHumanApprovals: required,
      baseRequiredApprovals: lowApprovals,
      trustedAuthor: true,
      blastRadius: 0,
      touchedSensitiveCategories: [],
      circuitBreakerApplied,
      reason: circuitBreakerApplied
        ? `Low risk (${surfaceReason}), stepped up to 1 human approval because the revert-rate circuit breaker is active.`
        : `Low risk: ${surfaceReason} by a trusted author; 0 human approvals required once automated checks pass.`,
    };
  }

  return {
    tier: "medium",
    surface: "product",
    requiredHumanApprovals: mediumApprovals,
    baseRequiredApprovals: mediumApprovals,
    trustedAuthor: trusted,
    blastRadius: 0,
    touchedSensitiveCategories: [],
    circuitBreakerApplied: false,
    reason: `Medium risk: ordinary product code change; requires ${mediumApprovals} human approval.`,
  };
}
