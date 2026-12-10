import type { ParsedCiRun } from "./ci";
import type { ConcernCase } from "./concerns";
import type { ReviewDepth } from "./config";
import type { ChangeSurface, RiskTier } from "./risk";

/**
 * The input PullUp sends its `pullup/ci-review` runtime for one concern. It
 * matches `askwithai/runtime.yaml`'s input schema. `concern`, `blastRadius`,
 * `trustedAuthor`, `changeSurface`, `riskTier`, `reviewDepth`, and
 * `circuitBreakerTripped` are kept on AskWithAI's records for routing even
 * when inputs are not retained.
 */
export interface AssessInput extends Record<string, unknown> {
  concern: ConcernCase["concern"];
  repository: string;
  headSha: string;
  title: string;
  body: string;
  evidence: Array<{ source: "diff" | "log"; where: string; text: string }>;
  blastRadius: number;
  diffTruncated: boolean;
  trustedAuthor?: boolean;
  changeSurface?: ChangeSurface;
  riskTier?: RiskTier;
  reviewDepth?: ReviewDepth;
  reviewRound?: number;
  circuitBreakerTripped?: boolean;
  repoInstructions?: string;
}

export interface AssessInputExtra {
  trustedAuthor?: boolean;
  changeSurface?: ChangeSurface;
  riskTier?: RiskTier;
  reviewDepth?: ReviewDepth;
  reviewRound?: number;
  circuitBreakerTripped?: boolean;
  repoInstructions?: string;
}

const MAX_BODY = 2000;
/** Above this many diff characters, PullUp sends only the evidence and says the diff was cut. */
export const MAX_DIFF_CHARS = 200_000;

export function assessInput(c: ConcernCase, run: ParsedCiRun, extra?: AssessInputExtra): AssessInput {
  const base: AssessInput = {
    concern: c.concern,
    repository: run.repo,
    headSha: run.headSha,
    title: run.pull?.title ?? "",
    body: (run.pull?.body ?? "").slice(0, MAX_BODY),
    evidence: c.evidence.map((e) => ({ source: e.source, where: e.line === null ? e.where : `${e.where}:${e.line}`, text: e.text })),
    blastRadius: c.blastRadius,
    diffTruncated: run.diff.length > MAX_DIFF_CHARS,
  };
  if (extra) {
    if (extra.trustedAuthor !== undefined) base.trustedAuthor = extra.trustedAuthor;
    if (extra.changeSurface !== undefined) base.changeSurface = extra.changeSurface;
    if (extra.riskTier !== undefined) base.riskTier = extra.riskTier;
    if (extra.reviewDepth !== undefined) base.reviewDepth = extra.reviewDepth;
    if (extra.reviewRound !== undefined) base.reviewRound = extra.reviewRound;
    if (extra.circuitBreakerTripped !== undefined) base.circuitBreakerTripped = extra.circuitBreakerTripped;
    if (extra.repoInstructions) base.repoInstructions = extra.repoInstructions;
  }
  return base;
}
