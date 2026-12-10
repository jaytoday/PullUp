import { appendEvidence } from "@pullup/engine";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { assessments, runs } from "@/lib/db/schema";
import { askwithaiClient } from "./decide/askwithai";
import type { PipelineDeps } from "./pipeline";
import { evidenceStore, getSetting, setSetting } from "./stores";

export interface PromotedRegressionCase {
  id: string;
  runId: string;
  repo: string;
  pull: number | null;
  title: string;
  headSha: string;
  promotedAt: string;
  reason: string;
}

export interface LearningCandidate {
  id: string;
  repo: string;
  title: string;
  summary: string;
  replayImpact: string;
  proposedRule: string;
  reviewMdDiff: string;
  status: "ready" | "promoted" | "dismissed";
  createdAt: string;
  promotedAt?: string | null;
  mirroredToReviewMd?: boolean;
}

const REGRESSION_CASES_KEY = "learning:regression_cases";
const CANDIDATE_KEY = "learning:candidate";

/**
 * Turns a reverted pull request into a permanent AskWithAI regression test case
 * so the same failure mode is caught on future pull requests.
 */
export async function promoteRunToRegressionSuite(
  runId: string,
  deps: PipelineDeps,
): Promise<{ promoted: boolean; message: string; caseItem?: PromotedRegressionCase }> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return { promoted: false, message: "Run not found." };
  if (row.promotedToEvalAt) {
    return { promoted: true, message: "Already promoted to the AskWithAI regression suite." };
  }

  const now = deps.now();
  const client = askwithaiClient(deps.env, deps.fetch);
  if (client) {
    const runAssessments = await db
      .select()
      .from(assessments)
      .where(and(eq(assessments.runId, runId), isNotNull(assessments.decisionId)));
    for (const a of runAssessments) {
      await client
        .reportOutcome(a.decisionId!, {
          labels: { merge_risk: "risky" },
          key: `pullup:regression:${runId}:${a.concern}`,
          note: "Promoted to permanent regression suite from reverted pull request in PullUp.",
        })
        .catch(() => null);
    }
  }

  await db.update(runs).set({ promotedToEvalAt: now }).where(eq(runs.id, runId));
  await appendEvidence(evidenceStore, {
    scope: row.repo,
    runId,
    kind: "outcome",
    at: now.toISOString(),
    payload: { action: "promoted_to_regression_suite", pull: row.pull, headSha: row.headSha },
  });

  const existing = await getSetting<PromotedRegressionCase[]>(REGRESSION_CASES_KEY, []);
  const caseItem: PromotedRegressionCase = {
    id: `reg_${row.headSha.slice(0, 8)}`,
    runId,
    repo: row.repo,
    pull: row.pull,
    title: row.title || `Pull request #${row.pull ?? row.headSha.slice(0, 7)}`,
    headSha: row.headSha,
    promotedAt: now.toISOString(),
    reason: row.reason ?? "Reverted after merge; added as a permanent risky regression case.",
  };
  await setSetting(REGRESSION_CASES_KEY, [caseItem, ...existing.filter((c) => c.runId !== runId)]);

  return {
    promoted: true,
    message: "Promoted to AskWithAI regression suite. Future runtime releases will replay this case before shipping.",
    caseItem,
  };
}

export async function listPromotedRegressionCases(): Promise<PromotedRegressionCase[]> {
  return getSetting<PromotedRegressionCase[]>(REGRESSION_CASES_KEY, []);
}

export async function getLearningCandidate(): Promise<LearningCandidate | null> {
  return getSetting<LearningCandidate | null>(CANDIDATE_KEY, null);
}

export async function setLearningCandidate(candidate: LearningCandidate | null): Promise<void> {
  await setSetting(CANDIDATE_KEY, candidate);
}

/**
 * Promotes a pending AskWithAI learned candidate and optionally records a
 * mirrored `REVIEW.md` rule update preview.
 */
export async function updateLearningCandidateStatus(
  candidateId: string,
  action: "promote" | "dismiss",
  opts: { mirrorToReviewMd?: boolean; now?: Date } = {},
): Promise<LearningCandidate | null> {
  const current = await getLearningCandidate();
  if (!current || current.id !== candidateId) return null;
  const updated: LearningCandidate = {
    ...current,
    status: action === "promote" ? "promoted" : "dismissed",
    promotedAt: action === "promote" ? (opts.now ?? new Date()).toISOString() : null,
    mirroredToReviewMd: action === "promote" ? Boolean(opts.mirrorToReviewMd) : false,
  };
  await setLearningCandidate(updated);
  return updated;
}
