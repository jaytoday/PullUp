import type { Config } from "./config";
import { sensitiveGroups } from "./concerns";
import type { DiffFile } from "./diff";
import { matchesAny } from "./paths";
import { isBotLogin, type RiskTier } from "./risk";

/**
 * Commit-pinned human approval evaluation.
 *
 * Safety invariants enforced here:
 * - A bot or AI agent can never satisfy a required human approval slot.
 * - Approvals are pinned to the exact commit hash (`headSha`). When a new
 *   commit lands on the pull request, prior approvals are automatically
 *   dismissed and must be re-confirmed.
 */

export type ApprovalState = "approved" | "changes_requested" | "dismissed";

export interface HumanApproval {
  /**
   * Stable identity of the approver: a GitHub login, or `app:<user id>` for an
   * approval given inside PullUp. Never an editable display name, so renaming
   * yourself cannot fill a second approval slot.
   */
  login: string;
  /** Name to show for in-app approvals; display only, never used to count approvals. */
  name?: string | null;
  commitSha: string;
  state: ApprovalState;
  isBot?: boolean;
  submittedAt: string;
  reason?: string | null;
  /** When set, this approval was carried over from a prior approved commit via AskWithAI's scoped-fix check. */
  carriedOverFrom?: string | null;
  /** AskWithAI decision ID that authorized carrying over this approval. */
  carriedOverDecisionId?: string | null;
}

export interface ApprovalSummary {
  requiredCount: number;
  validApprovals: HumanApproval[];
  dismissedApprovals: HumanApproval[];
  ignoredBotApprovals: HumanApproval[];
  /** Approvals by the pull request's own author: an author can never approve their own change. */
  ignoredAuthorApprovals: HumanApproval[];
  changesRequestedBy: string[];
  satisfied: boolean;
  summary: string;
}

export function evaluateApprovals(
  approvals: readonly HumanApproval[],
  currentHeadSha: string,
  requiredCount: number,
  opts: { author?: string | null } = {},
): ApprovalSummary {
  const author = opts.author?.trim().toLowerCase() || null;
  const ignoredBotApprovals: HumanApproval[] = [];
  const ignoredAuthorApprovals: HumanApproval[] = [];
  const dismissedApprovals: HumanApproval[] = [];
  const latestByHuman = new Map<string, HumanApproval>();

  const sorted = [...approvals].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));

  for (const item of sorted) {
    if (item.isBot || isBotLogin(item.login) || isBotLogin(item.name)) {
      ignoredBotApprovals.push(item);
      continue;
    }
    if (author && item.login.trim().toLowerCase() === author) {
      ignoredAuthorApprovals.push(item);
      continue;
    }
    if (item.commitSha !== currentHeadSha || item.state === "dismissed") {
      dismissedApprovals.push({ ...item, state: "dismissed" });
      continue;
    }
    latestByHuman.set(item.login.trim().toLowerCase(), item);
  }

  const validApprovals: HumanApproval[] = [];
  const changesRequestedBy: string[] = [];

  for (const latest of latestByHuman.values()) {
    if (latest.state === "approved") validApprovals.push(latest);
    else if (latest.state === "changes_requested") changesRequestedBy.push(latest.login);
  }

  const satisfied = changesRequestedBy.length === 0 && validApprovals.length >= requiredCount;
  const shortSha = currentHeadSha.slice(0, 7);

  let summary: string;
  if (changesRequestedBy.length > 0) {
    summary = `Changes requested on commit ${shortSha} by ${changesRequestedBy.join(", ")}.`;
  } else if (requiredCount === 0) {
    summary = validApprovals.length > 0
      ? `0 human approvals required (${validApprovals.length} optional approval on ${shortSha}).`
      : `0 human approvals required for this Low-risk change.`;
  } else if (satisfied) {
    const carried = validApprovals.find((a) => a.carriedOverFrom);
    const carryNote = carried?.carriedOverFrom ? ` (carried over from ${carried.carriedOverFrom.slice(0, 7)} via AskWithAI)` : "";
    summary = `${validApprovals.length} of ${requiredCount} human approval${requiredCount === 1 ? "" : "s"} confirmed on commit ${shortSha}${carryNote}.`;
  } else {
    const staleNote = dismissedApprovals.length > 0 ? ` (${dismissedApprovals.length} prior approval${dismissedApprovals.length === 1 ? "" : "s"} dismissed by new commit)` : "";
    summary = `Waiting for ${requiredCount - validApprovals.length} more human approval${requiredCount - validApprovals.length === 1 ? "" : "s"} on commit ${shortSha} (${validApprovals.length} of ${requiredCount})${staleNote}.`;
  }

  return {
    requiredCount,
    validApprovals,
    dismissedApprovals,
    ignoredBotApprovals,
    ignoredAuthorApprovals,
    changesRequestedBy,
    satisfied,
    summary,
  };
}

export type CarryOverEligibility =
  | { eligible: true; priorApprovedSha: string; priorApprovals: HumanApproval[] }
  | { eligible: false; reason: string };

/**
 * Deterministic hard-floor guard before asking AskWithAI whether a prior human
 * approval can carry over to a follow-up commit (for example, a scoped PR Steward push).
 *
 * Never eligible for High-risk PRs, untrusted authors, tripped circuit breakers,
 * open changes_requested reviews, or incremental diffs touching sensitive paths
 * or introducing deleted_tests / sensitive_change concerns.
 */
export function canPreservePriorApproval(input: {
  config: Config;
  priorRiskTier: RiskTier | null;
  currentRiskTier: RiskTier;
  trustedAuthor: boolean;
  circuitBreakerTripped: boolean;
  incrementalFiles: readonly DiffFile[];
  newConcernKinds: readonly string[];
  approvals: readonly HumanApproval[];
  priorSha: string | null;
  currentHeadSha: string;
  author?: string | null;
}): CarryOverEligibility {
  if (!input.config.approvals.preserveOnScopedFix) {
    return { eligible: false, reason: "Scoped-fix approval carry-over is disabled for this repository." };
  }
  if (!input.priorSha || input.priorSha === input.currentHeadSha) {
    return { eligible: false, reason: "No earlier commit to carry approvals over from." };
  }
  if (input.priorRiskTier !== "medium" || input.currentRiskTier !== "medium") {
    return { eligible: false, reason: "Approval carry-over is only allowed for Medium-risk pull requests." };
  }
  if (!input.trustedAuthor) {
    return { eligible: false, reason: "Pull request author is not on the trusted authors list." };
  }
  if (input.circuitBreakerTripped) {
    return { eligible: false, reason: "Revert-rate circuit breaker is active." };
  }
  if (input.incrementalFiles.length === 0) {
    return { eligible: false, reason: "Incremental diff between commits is unavailable or empty." };
  }
  if (input.newConcernKinds.includes("deleted_tests") || input.newConcernKinds.includes("sensitive_change")) {
    return { eligible: false, reason: "Follow-up commit raised a deleted_tests or sensitive_change concern." };
  }

  const groups = sensitiveGroups(input.config);
  for (const f of input.incrementalFiles) {
    for (const p of new Set([f.path, f.oldPath].filter((x): x is string => !!x))) {
      const hit = groups.find((g) => matchesAny(p, g.globs));
      if (hit) {
        return { eligible: false, reason: `Follow-up commit touched sensitive path (${hit.label}: ${p}).` };
      }
    }
  }

  const priorEval = evaluateApprovals(input.approvals, input.priorSha, 1, { author: input.author });
  if (priorEval.changesRequestedBy.length > 0) {
    return { eligible: false, reason: "A reviewer requested changes on the prior commit." };
  }
  const currentEval = evaluateApprovals(input.approvals, input.currentHeadSha, 1, { author: input.author });
  if (currentEval.changesRequestedBy.length > 0) {
    return { eligible: false, reason: "A reviewer requested changes on the current commit." };
  }
  if (priorEval.validApprovals.length === 0) {
    return { eligible: false, reason: "No valid human approval existed on the prior commit." };
  }

  return { eligible: true, priorApprovedSha: input.priorSha, priorApprovals: priorEval.validApprovals };
}
