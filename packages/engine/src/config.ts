import { z } from "zod";
import { SENSITIVE_CATEGORIES, type SensitiveCategory } from "./paths";

/**
 * A repository's `.pullup/config.json`, always read from the default branch,
 * never from the pull request, so a pull request cannot loosen the checks it
 * is judged by. Used in the browser too (the settings page), so no Node modules.
 */

export const CONCERNS = ["flaky_retry", "deleted_tests", "sensitive_change"] as const;
export type Concern = (typeof CONCERNS)[number];

export const CONCERN_LABEL: Record<Concern, string> = {
  flaky_retry: "Flaky retry",
  deleted_tests: "Deleted or weakened tests",
  sensitive_change: "Sensitive change",
};

export const REVIEW_DEPTHS = ["quick", "standard", "deep"] as const;
export type ReviewDepth = (typeof REVIEW_DEPTHS)[number];

export const REVIEW_DEPTH_LABEL: Record<ReviewDepth, string> = {
  quick: "Quick",
  standard: "Standard",
  deep: "Deep",
};

export const REVIEW_DEPTH_DESCRIPTION: Record<ReviewDepth, string> = {
  quick: "Fast model only for routine checks with lowest latency and cost.",
  standard: "Fast model first, escalating uncertain or sensitive changes to deep reasoning.",
  deep: "Enables AskWithAI's multi-model Council so diverse models vote on high-stakes bug and security findings.",
};

const sensitiveIds = Object.keys(SENSITIVE_CATEGORIES) as [SensitiveCategory, ...SensitiveCategory[]];

export const configSchema = z.object({
  /** Workflows that must finish before PullUp decides. A required workflow that never ran is a hard failure. */
  requiredWorkflows: z.array(z.string().min(1)).min(1),
  flaky: z
    .object({
      /** Tests known to fail now and then. A failure of only these tests is a concern to judge, not a hard failure. */
      knownTests: z.array(z.string()).default([]),
      /** Rerun a required workflow's failed jobs once (costs CI minutes; off by default). The agent's `rerun_job` tool needs this. */
      rerun: z.boolean().default(false),
    })
    .default({ knownTests: [], rerun: false }),
  /** Switch a concern off. All three are on by default. */
  concerns: z.object({ flaky_retry: z.boolean().default(true), deleted_tests: z.boolean().default(true), sensitive_change: z.boolean().default(true) }).default({ flaky_retry: true, deleted_tests: true, sensitive_change: true }),
  sensitivePaths: z
    .object({
      /** Categories to leave out (all are on by default). */
      off: z.array(z.enum(sensitiveIds)).default([]),
      /** More globs that count as sensitive, for example `src/billing/**`. */
      extraGlobs: z.array(z.string().min(1)).default([]),
    })
    .default({ off: [], extraGlobs: [] }),
  /** GitHub logins whose Pass and Fail buttons and `/pullup` comments settle a review. Repository admins always may. */
  reviewers: z.array(z.string().min(1)).default([]),
  /** Human GitHub logins eligible for zero-human Low-risk merges once automated checks pass. Bots are always ignored. */
  trustedAuthors: z.array(z.string().min(1)).default([]),
  /** Review depth controls how AskWithAI routes uncertain or high-stakes findings (Quick, Standard, or Deep / Council). */
  reviewDepth: z.enum(REVIEW_DEPTHS).default("standard"),
  /** Risk-tiered approval counts and optional path overrides. */
  riskTiers: z
    .object({
      lowApprovals: z.number().int().min(0).max(2).default(0),
      mediumApprovals: z.number().int().min(1).max(3).default(1),
      highApprovals: z.number().int().min(1).max(4).default(2),
      highRiskBlastRadius: z.number().int().min(1).default(20),
      docsGlobs: z.array(z.string().min(1)).default([]),
    })
    .default({ lowApprovals: 0, mediumApprovals: 1, highApprovals: 2, highRiskBlastRadius: 20, docsGlobs: [] }),
  /** Pull-request convergence guardrails to stop coding agents and reviewers from looping. */
  convergence: z
    .object({
      maxRounds: z.number().int().min(1).max(10).default(3),
      diffOnlyAfterRound1: z.boolean().default(true),
      deduplicateFindings: z.boolean().default(true),
    })
    .default({ maxRounds: 3, diffOnlyAfterRound1: true, deduplicateFindings: true }),
  /** Automatic circuit breaker that steps Low-risk merges up to 1 human approval on revert spikes or AskWithAI drift. */
  circuitBreaker: z
    .object({
      enabled: z.boolean().default(true),
      revertRateThreshold: z.number().min(0.01).max(1).default(0.05),
      windowDays: z.number().int().min(1).max(30).default(7),
    })
    .default({ enabled: true, revertRateThreshold: 0.05, windowDays: 7 }),
  /** Approval policy extensions (opt-in semantic carry-over on scoped Medium-risk follow-up commits). */
  approvals: z
    .object({
      preserveOnScopedFix: z.boolean().default(false),
    })
    .default({ preserveOnScopedFix: false }),
});

export type Config = z.infer<typeof configSchema>;
export type ConfigInput = z.input<typeof configSchema>;

export function parseConfig(raw: unknown): Config {
  return configSchema.parse(raw);
}
