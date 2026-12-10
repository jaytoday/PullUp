import type { ApprovalSummary } from "./approvals";
import type { Concern } from "./config";
import type { ConvergenceState } from "./convergence";
import { blockingFindings, type Finding, isBlockingSeverity } from "./findings";
import type { HardFailure } from "./hard-failure";
import type { Citation } from "./quotes";
import type { RiskClassification } from "./risk";

/**
 * PullUp's fixed rule. The decision runtime advises; this code decides, from
 * the typed answers only, never from the agent's text:
 *
 * - a hard failure fails the run with no model call;
 * - `risky` with a quote that checks out fails the concern, and so does a
 *   person's `risky` (a person needs no quote);
 * - `safe` passes it;
 * - anything else waits for a person: a person review that is still open, a
 *   missing fact, `risky` with no checked quote, a failed call, or (in
 *   Enforce mode) a simulated answer. Enforce mode never passes on simulated
 *   answers.
 *
 * The run fails if any concern fails, waits if any concern waits, and passes
 * otherwise (including when nothing was tricky).
 */

export const CHECK_MODES = ["report_only", "enforce"] as const;
export type CheckMode = (typeof CHECK_MODES)[number];

export interface Assessment {
  concern: Concern;
  provider: string;
  /** decided, or still waiting for a person or a fact, or failed. */
  status: "decided" | "pending_review" | "input_required" | "paused" | "failed";
  /** The answer (provisional when `final` is false); null when there is none. */
  answer: "risky" | "safe" | null;
  final: boolean;
  /** Probability of `risky` when the provider gave one. */
  probability: number | null;
  citations: Citation[];
  /** Citations that checked out against the change and logs. */
  verified: Citation[];
  /** Answered by a demo engine: labeled "simulated" everywhere. */
  synthetic: boolean;
  decisionId: string | null;
  costUsd: number | null;
  /** Who answered inside AskWithAI (fast, reasoning, rules, precedent, a person), when known. */
  answeredBy: string | null;
  error: string | null;
}

/** AskWithAI marks a settled review "person"; PullUp marks a GitHub answer "person:<login>". */
export const isPerson = (answeredBy: string | null) => answeredBy === "person" || !!answeredBy?.startsWith("person:");

export type ConcernOutcome = "pass" | "fail" | "waiting";
export type RunResult = "pass" | "fail" | "waiting";

export function concernOutcome(a: Assessment, mode: CheckMode): { outcome: ConcernOutcome; reason: string } {
  if (a.status === "failed" || a.answer === null) return { outcome: "waiting", reason: `No answer (${a.error ?? a.status}); a person decides.` };
  if (!a.final) return { outcome: "waiting", reason: a.status === "input_required" ? "Waiting for a missing fact." : "Waiting for a person's review." };
  if (mode === "enforce" && a.synthetic) return { outcome: "waiting", reason: "The answer is simulated; Enforce mode waits for a person." };
  if (a.answer === "safe") return { outcome: "pass", reason: "Judged safe." };
  if (isPerson(a.answeredBy)) return { outcome: "fail", reason: `A person judged it risky (${a.answeredBy}).` };
  if (a.verified.length) return { outcome: "fail", reason: `Judged risky: "${a.verified[0]!.quote.slice(0, 120)}"` };
  return { outcome: "waiting", reason: "Judged risky, but no quote checked out against the change or logs; a person decides." };
}

/**
 * The findings list is the single place a person settles a model's `risky`
 * judgement: when the finding built from a concern was marked fixed or
 * dismissed (and no open blocking finding for that concern remains), the
 * concern stops failing or holding the run. A person's own `risky` answer
 * is never overridden this way.
 */
function resolvedByPerson(
  a: Assessment,
  outcome: { outcome: ConcernOutcome; reason: string },
  findings: readonly Finding[] | undefined,
): { outcome: ConcernOutcome; reason: string } {
  if (outcome.outcome === "pass" || a.answer !== "risky" || !a.final || isPerson(a.answeredBy) || !findings) return outcome;
  const mine = findings.filter((f) => f.bugClass === a.concern);
  if (mine.some((f) => f.status === "open" && isBlockingSeverity(f.severity))) return outcome;
  const resolved = mine.find((f) => f.status !== "open");
  if (!resolved) return outcome;
  const by = resolved.resolvedBy ? ` by ${resolved.resolvedBy}` : "";
  return { outcome: "pass", reason: `Finding marked ${resolved.status}${by}${resolved.resolvedReason ? `: ${resolved.resolvedReason}` : "."}` };
}

export type BlockerActionability = "none" | "fixable_by_commit" | "waiting_for_human" | "mixed";

export interface BlockerItem {
  kind: "hard_failure" | "finding" | "concern" | "approvals" | "changes_requested" | "round_limit" | "human_review";
  summary: string;
  where?: string;
  quote?: string;
}

export interface RunBlockers {
  actionability: BlockerActionability;
  commitFixable: BlockerItem[];
  humanOnly: BlockerItem[];
}

export interface RunDecision {
  result: RunResult;
  reason: string;
  hardFailures: HardFailure[];
  concerns: Array<{ concern: Concern; outcome: ConcernOutcome; reason: string }>;
  risk?: RiskClassification;
  approvals?: ApprovalSummary;
  convergence?: ConvergenceState;
  blockingFindings?: Finding[];
  blockers: RunBlockers;
}

export interface DecideRunOptions {
  risk?: RiskClassification;
  approvals?: ApprovalSummary;
  findings?: readonly Finding[];
  convergence?: ConvergenceState;
}

function buildBlockers(input: {
  hardFailures: HardFailure[];
  concerns: Array<{ concern: Concern; outcome: ConcernOutcome; reason: string }>;
  failedFindings: Finding[];
  unverifiedFindings: Finding[];
  approvals?: ApprovalSummary;
  convergence?: ConvergenceState;
}): RunBlockers {
  const commitFixable: BlockerItem[] = [];
  const humanOnly: BlockerItem[] = [];

  for (const hf of input.hardFailures) {
    commitFixable.push({ kind: "hard_failure", summary: hf.reason });
  }

  const coveredConcerns = new Set<string>();
  for (const f of input.failedFindings) {
    if (f.bugClass) coveredConcerns.add(f.bugClass);
    commitFixable.push({
      kind: "finding",
      summary: f.title,
      where: f.where,
      ...(f.quote ? { quote: f.quote } : {}),
    });
  }

  for (const c of input.concerns) {
    if (c.outcome === "fail" && !coveredConcerns.has(c.concern)) {
      commitFixable.push({ kind: "concern", summary: `${c.concern}: ${c.reason}` });
    } else if (c.outcome === "waiting") {
      humanOnly.push({ kind: "human_review", summary: `${c.concern}: ${c.reason}` });
    }
  }

  for (const f of input.unverifiedFindings) {
    humanOnly.push({
      kind: "human_review",
      summary: `${f.title} (unverified quote; a person decides)`,
      where: f.where,
    });
  }

  if (input.convergence?.escalatedToHuman && !input.approvals?.validApprovals.length) {
    humanOnly.push({ kind: "round_limit", summary: input.convergence.reason });
  }

  if (input.approvals) {
    if (input.approvals.changesRequestedBy.length > 0) {
      humanOnly.push({
        kind: "changes_requested",
        summary: `Changes requested by ${input.approvals.changesRequestedBy.join(", ")}.`,
      });
    } else if (!input.approvals.satisfied) {
      humanOnly.push({ kind: "approvals", summary: input.approvals.summary });
    }
  }

  const actionability: BlockerActionability =
    commitFixable.length > 0 && humanOnly.length > 0
      ? "mixed"
      : commitFixable.length > 0
        ? "fixable_by_commit"
        : humanOnly.length > 0
          ? "waiting_for_human"
          : "none";

  return { actionability, commitFixable, humanOnly };
}

export function decideRun(
  hardFailures: HardFailure[],
  assessments: Assessment[],
  mode: CheckMode,
  opts?: DecideRunOptions,
): RunDecision {
  const extra: Partial<RunDecision> = {};
  if (opts?.risk) extra.risk = opts.risk;
  if (opts?.approvals) extra.approvals = opts.approvals;
  if (opts?.convergence) extra.convergence = opts.convergence;

  if (hardFailures.length) {
    const blockers = buildBlockers({
      hardFailures,
      concerns: [],
      failedFindings: [],
      unverifiedFindings: [],
      approvals: opts?.approvals,
      convergence: opts?.convergence,
    });
    return { result: "fail", reason: hardFailures.map((f) => f.reason).join(" "), hardFailures, concerns: [], ...extra, blockers };
  }

  const concerns = assessments.map((a) => ({ concern: a.concern, ...resolvedByPerson(a, concernOutcome(a, mode), opts?.findings) }));
  const openBlocking = opts?.findings ? blockingFindings(opts.findings) : [];
  if (opts?.findings) extra.blockingFindings = openBlocking;

  const failedFindings = openBlocking.filter((f) => f.quoteVerified || isPerson(f.answeredBy));
  const unverifiedFindings = openBlocking.filter((f) => !f.quoteVerified && !isPerson(f.answeredBy));
  const blockers = buildBlockers({
    hardFailures,
    concerns,
    failedFindings,
    unverifiedFindings,
    approvals: opts?.approvals,
    convergence: opts?.convergence,
  });

  const failed = concerns.filter((c) => c.outcome === "fail");
  if (failed.length || failedFindings.length) {
    const parts: string[] = [];
    if (failed.length) parts.push(failed.map((c) => `${c.concern}: ${c.reason}`).join(" "));
    if (failedFindings.length) {
      parts.push(
        `${failedFindings.length} blocking finding${failedFindings.length === 1 ? "" : "s"} (${failedFindings.map((f) => f.title).join("; ")}).`,
      );
    }
    return { result: "fail", reason: parts.join(" "), hardFailures, concerns, ...extra, blockers };
  }

  // Escalation asks a person to look at the whole approach; one valid human
  // approval on this commit is that look. After it, the normal approvals rule applies.
  if (opts?.convergence?.escalatedToHuman && !opts.approvals?.validApprovals.length) {
    return { result: "waiting", reason: opts.convergence.reason, hardFailures, concerns, ...extra, blockers };
  }

  const waiting = concerns.filter((c) => c.outcome === "waiting");
  if (waiting.length || unverifiedFindings.length) {
    const parts: string[] = [];
    if (waiting.length) parts.push(`Waiting for a person on ${waiting.map((c) => c.concern).join(", ")}.`);
    if (unverifiedFindings.length) {
      parts.push(
        `${unverifiedFindings.length} blocking finding${unverifiedFindings.length === 1 ? "" : "s"} had no verified quote; a person decides.`,
      );
    }
    return { result: "waiting", reason: parts.join(" "), hardFailures, concerns, ...extra, blockers };
  }

  if (opts?.approvals && !opts.approvals.satisfied) {
    return { result: "waiting", reason: opts.approvals.summary, hardFailures, concerns, ...extra, blockers };
  }

  return {
    result: "pass",
    reason: concerns.length ? "Every concern was judged safe." : "Nothing tricky: every required check passed and no concern fired.",
    hardFailures,
    concerns,
    ...extra,
    blockers,
  };
}
