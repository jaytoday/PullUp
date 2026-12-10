/**
 * Pull-request convergence guardrails.
 *
 * Prevents coding agents and automated reviewers from looping indefinitely on
 * the same pull request:
 * 1. Round 1 inspects the full pull request diff.
 * 2. Follow-up commits (Round 2..maxRounds) inspect only newly changed lines
 *    since the previous reviewed commit when `diffOnlyAfterRound1` is enabled.
 * 3. Duplicate findings already posted or resolved on earlier rounds are
 *    suppressed (see `findings.ts`).
 * 4. After `maxRounds` (default 3), automated re-review stops and escalates to
 *    a human reviewer to reconsider the overall approach.
 */

export interface ConvergenceState {
  round: number;
  maxRounds: number;
  diffOnly: boolean;
  previousReviewedSha: string | null;
  escalatedToHuman: boolean;
  precedentHits: number;
  suppressedDuplicates: number;
  reason: string;
}

export function evaluateConvergence(opts: {
  round: number;
  maxRounds: number;
  diffOnlyAfterRound1: boolean;
  previousReviewedSha: string | null;
  precedentHits?: number;
  suppressedDuplicates?: number;
}): ConvergenceState {
  const round = Math.max(1, Math.floor(opts.round));
  const maxRounds = Math.max(1, Math.floor(opts.maxRounds));
  const precedentHits = opts.precedentHits ?? 0;
  const suppressedDuplicates = opts.suppressedDuplicates ?? 0;

  if (round > maxRounds) {
    return {
      round,
      maxRounds,
      diffOnly: false,
      previousReviewedSha: opts.previousReviewedSha,
      escalatedToHuman: true,
      precedentHits,
      suppressedDuplicates,
      reason: `Reached the ${maxRounds}-round automated review cap (round ${round}). Escalating to a human reviewer to reconsider the overall approach.`,
    };
  }

  const diffOnly = round > 1 && opts.diffOnlyAfterRound1 && Boolean(opts.previousReviewedSha);
  const reason = round === 1
    ? `Round 1 of ${maxRounds}: reviewing full pull request diff.`
    : diffOnly
      ? `Round ${round} of ${maxRounds}: reviewing only newly changed lines since commit ${opts.previousReviewedSha!.slice(0, 7)}.`
      : `Round ${round} of ${maxRounds}: automated re-review.`;

  return {
    round,
    maxRounds,
    diffOnly,
    previousReviewedSha: opts.previousReviewedSha,
    escalatedToHuman: false,
    precedentHits,
    suppressedDuplicates,
    reason,
  };
}
