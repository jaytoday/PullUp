export * from "./auth-schema";
import type {
  Assessment,
  ChangeSurface,
  CheckMode,
  ConcernCase,
  ConvergenceState,
  Finding,
  FollowUpConfidence,
  FollowUpKind,
  HardFailure,
  HumanApproval,
  PrEvidenceSections,
  ReviewDepth,
  RiskTier,
} from "@pullup/engine";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export interface RunWalkthrough {
  summary: string;
  files: Array<{ path: string; explanation: string }>;
  generatedAt: string;
}

export interface RunRepoInstructionsMeta {
  hasClaudeMd: boolean;
  hasReviewMd: boolean;
  sourceRef: string;
}

/**
 * Repositories PullUp has seen. `checkMode` starts as Report only (the check
 * never blocks a merge) until the owner switches it to Enforce.
 */
export const repos = sqliteTable("repos", {
  fullName: text("full_name").primaryKey(),
  checkMode: text("check_mode", { enum: ["report_only", "enforce"] }).$type<CheckMode>().notNull().default("report_only"),
  /** Review depth: Quick (fast model), Standard (deep reasoning on uncertainty), or Deep (AskWithAI Council). */
  reviewDepth: text("review_depth", { enum: ["quick", "standard", "deep"] }).$type<ReviewDepth>().notNull().default("standard"),
  /** Human GitHub logins allowed to use Low-risk (0 human approval) merges. Bots are always ignored. */
  trustedAuthors: text("trusted_authors", { mode: "json" }).$type<string[]>().notNull().default([]),
  /** Maximum automated review rounds on a pull request before escalating to a human reviewer. */
  maxRounds: integer("max_rounds").notNull().default(3),
  /** After round 1, inspect only newly changed lines since the previous reviewed commit. */
  diffOnlyAfterRound1: integer("diff_only_after_round_1", { mode: "boolean" }).notNull().default(true),
  /** Auto-tighten Low-risk merges to 1 human approval on revert spikes or AskWithAI drift. */
  circuitBreakerEnabled: integer("circuit_breaker_enabled", { mode: "boolean" }).notNull().default(true),
  /** Rolling 7-day revert-rate threshold (default 5%) that trips the circuit breaker. */
  revertRateThreshold: real("revert_rate_threshold").notNull().default(0.05),
  /** Timestamp when an owner explicitly reset the circuit breaker after reverts stabilized. */
  circuitBreakerResetAt: integer("circuit_breaker_reset_at", { mode: "timestamp_ms" }),
  /** Additional sensitive path globs configured in Advanced settings. */
  extraSensitiveGlobs: text("extra_sensitive_globs", { mode: "json" }).$type<string[]>().notNull().default([]),
  /** Whether `CLAUDE.md` / `REVIEW.md` were found on the repository's default branch. */
  hasClaudeMd: integer("has_claude_md", { mode: "boolean" }).notNull().default(false),
  hasReviewMd: integer("has_review_md", { mode: "boolean" }).notNull().default(false),
  /** Set for the demo repository fed by the synthetic generator. */
  synthetic: integer("synthetic", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/** One row per commit PullUp decides on. */
export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    repo: text("repo").notNull(),
    headSha: text("head_sha").notNull(),
    pull: integer("pull"),
    title: text("title").notNull().default(""),
    author: text("author").notNull().default(""),
    /** collecting → decided, or waiting (for a person or a fact); error when it could not be decided. */
    state: text("state", { enum: ["collecting", "decided", "waiting", "error"] }).notNull(),
    result: text("result", { enum: ["pass", "fail", "waiting"] }),
    reason: text("reason"),
    checkMode: text("check_mode", { enum: ["report_only", "enforce"] }).$type<CheckMode>().notNull().default("report_only"),
    /** Risk tier, change surface, and commit-pinned human approval tracking. */
    riskTier: text("risk_tier", { enum: ["low", "medium", "high"] }).$type<RiskTier>(),
    riskSummary: text("risk_summary"),
    changeSurface: text("change_surface", { enum: ["docs_or_flag", "product", "sensitive"] }).$type<ChangeSurface>(),
    requiredApprovals: integer("required_approvals").notNull().default(0),
    approvals: text("approvals", { mode: "json" }).$type<HumanApproval[]>().notNull().default([]),
    /** Severity-tagged findings (Important, Security, Nit, Pre-existing) from the review passes. */
    findings: text("findings", { mode: "json" }).$type<Finding[]>().notNull().default([]),
    /** Pull-request convergence state (round count, diff-only re-review, precedent hits). */
    reviewRound: integer("review_round").notNull().default(1),
    convergence: text("convergence", { mode: "json" }).$type<ConvergenceState | null>(),
    /** Extracted Testing, Risk, and How to revert sections from the pull request description. */
    prEvidence: text("pr_evidence", { mode: "json" }).$type<PrEvidenceSections | null>(),
    /** Review depth used for this run, plus whether default-branch instructions were loaded. */
    reviewDepth: text("review_depth", { enum: ["quick", "standard", "deep"] }).$type<ReviewDepth>().notNull().default("standard"),
    repoInstructions: text("repo_instructions", { mode: "json" }).$type<RunRepoInstructionsMeta | null>(),
    precedentHits: integer("precedent_hits").notNull().default(0),
    councilUsed: integer("council_used", { mode: "boolean" }).notNull().default(false),
    /** Cached on-demand plain-language module walkthrough ("Explain this slice"). */
    walkthrough: text("walkthrough", { mode: "json" }).$type<RunWalkthrough | null>(),
    /** Set when a reverted run has been promoted to AskWithAI's permanent regression suite. */
    promotedToEvalAt: integer("promoted_to_eval_at", { mode: "timestamp_ms" }),
    /** Which provider answered (`PULLUP_DECIDER`) and which agent harness ran. */
    decider: text("decider"),
    harness: text("harness"),
    hardFailures: text("hard_failures", { mode: "json" }).$type<HardFailure[]>().notNull().default([]),
    concerns: text("concerns", { mode: "json" }).$type<ConcernCase[]>().notNull().default([]),
    /** The agent's tool calls, for the run page. */
    agentSteps: text("agent_steps", { mode: "json" }).$type<Array<{ tool: string; summary: string; at: string }>>().notNull().default([]),
    /** Jobs and attempts as collected (no logs), for the run page. */
    ci: text("ci", { mode: "json" }).$type<Array<{ workflow: string; job: string; attempts: string[] }>>().notNull().default([]),
    /** The config used for the decision, so later answers use the same rules. */
    config: text("config", { mode: "json" }),
    notes: text("notes", { mode: "json" }).$type<string[]>().notNull().default([]),
    costUsd: real("cost_usd"),
    synthetic: integer("synthetic", { mode: "boolean" }).notNull().default(false),
    error: text("error"),
    checkRun: text("check_run", { mode: "json" }),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    rerunRequested: integer("rerun_requested", { mode: "boolean" }).notNull().default(false),
    /** Outcome facts: when the pull request merged, its merge commit hash, and whether it was reverted. */
    mergedAt: integer("merged_at", { mode: "timestamp_ms" }),
    mergeCommitSha: text("merge_commit_sha"),
    revertedAt: integer("reverted_at", { mode: "timestamp_ms" }),
    lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("runs_repo_sha").on(t.repo, t.headSha),
    index("runs_state").on(t.state),
    index("runs_pull").on(t.repo, t.pull),
    index("runs_merge_sha").on(t.repo, t.mergeCommitSha),
  ],
);

/** One assessment per flagged concern of a run: the typed answer and what became of it. */
export const assessments = sqliteTable(
  "assessments",
  {
    runId: text("run_id").notNull(),
    concern: text("concern").$type<Assessment["concern"]>().notNull(),
    provider: text("provider").notNull(),
    status: text("status").$type<Assessment["status"]>().notNull(),
    answer: text("answer").$type<Assessment["answer"]>(),
    final: integer("final", { mode: "boolean" }).notNull(),
    probability: real("probability"),
    citations: text("citations", { mode: "json" }).$type<Assessment["citations"]>().notNull().default([]),
    verified: text("verified", { mode: "json" }).$type<Assessment["verified"]>().notNull().default([]),
    synthetic: integer("synthetic", { mode: "boolean" }).notNull().default(false),
    decisionId: text("decision_id"),
    costUsd: real("cost_usd"),
    answeredBy: text("answered_by"),
    error: text("error"),
    inputRequest: text("input_request", { mode: "json" }).$type<{ field: string; question: string; expectedVersion: number } | null>(),
    /** The real outcome reported for this decision, and where it came from. */
    outcome: text("outcome", { enum: ["risky", "safe"] }),
    outcomeSource: text("outcome_source"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.concern] }), index("assessments_decision").on(t.decisionId)],
);

/** GitHub delivery ids already handled, so a redelivered webhook does nothing twice. */
export const deliveries = sqliteTable("deliveries", {
  id: text("id").primaryKey(),
  event: text("event").notNull(),
  receivedAt: integer("received_at", { mode: "timestamp_ms" }).notNull(),
});

/** The hash-chained record, one chain per repository. */
export const evidence = sqliteTable(
  "evidence",
  {
    scope: text("scope").notNull(),
    seq: integer("seq").notNull(),
    runId: text("run_id").notNull(),
    kind: text("kind").notNull(),
    at: text("at").notNull(),
    payload: text("payload", { mode: "json" }),
    prevHash: text("prev_hash"),
    hash: text("hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.seq] }), index("evidence_run").on(t.runId)],
);

/** Used permit nonces: a permit works once. */
export const permitNonces = sqliteTable("permit_nonces", {
  nonce: text("nonce").primaryKey(),
  expiresAt: text("expires_at").notNull(),
});

/** Small switches: the stop switch (`stopped`). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});

/** Auto-detected follow-up fix commits and command-line reverts linked back to earlier merged runs. */
export const outcomeSignals = sqliteTable(
  "outcome_signals",
  {
    id: text("id").primaryKey(),
    repo: text("repo").notNull(),
    targetRunId: text("target_run_id").notNull(),
    targetPull: integer("target_pull"),
    fixCommitSha: text("fix_commit_sha").notNull(),
    fixPull: integer("fix_pull"),
    fixMessage: text("fix_message").notNull(),
    matchedPhrase: text("matched_phrase").notNull(),
    kind: text("kind", {
      enum: ["github_revert_pr", "git_revert_commit", "fixes_trailer", "fix_commit_ref", "fix_pr_ref"],
    })
      .$type<FollowUpKind>()
      .notNull(),
    confidence: text("confidence", { enum: ["high", "medium"] }).$type<FollowUpConfidence>().notNull(),
    status: text("status", { enum: ["confirmed", "pending", "dismissed"] }).notNull(),
    detectedAt: integer("detected_at", { mode: "timestamp_ms" }).notNull(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("outcome_signals_unique").on(t.repo, t.targetRunId, t.fixCommitSha),
    index("outcome_signals_repo_status").on(t.repo, t.status),
    index("outcome_signals_target").on(t.targetRunId),
  ],
);

/**
 * Scoped API keys for the PullUp CLI and coding agents.
 * Keys may read runs/reviews/quality and update repository settings (`config:write`),
 * but never receive `review:approve` so an agent can never approve its own pull request.
 */
export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    label: text("label").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<Array<"read" | "config:write">>().notNull().default(["read", "config:write"]),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (t) => [uniqueIndex("api_keys_hash").on(t.keyHash), index("api_keys_user").on(t.userId)],
);

/** Single-use 15-minute setup tokens for Coding Agent Setup handoff prompts. */
export const agentHandoffs = sqliteTable(
  "agent_handoffs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["setup", "configure"] }).notNull().default("setup"),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    exchangedAt: integer("exchanged_at", { mode: "timestamp_ms" }),
    connectedAgent: text("connected_agent"),
    events: text("events", { mode: "json" })
      .$type<Array<{ at: string; step: string; detail: string }>>()
      .notNull()
      .default([]),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("agent_handoffs_token_hash").on(t.tokenHash), index("agent_handoffs_user").on(t.userId)],
);
