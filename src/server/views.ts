import { decideRun, evaluateApprovals } from "@pullup/engine";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { assessments, outcomeSignals, runs } from "@/lib/db/schema";
import type { OutcomeSignalView, RunView } from "@/lib/view-types";
import { listFollowUpSignalsForRun } from "./outcomes";

type Row = typeof runs.$inferSelect;
type ARow = typeof assessments.$inferSelect;
type SRow = typeof outcomeSignals.$inferSelect;

export function toSignalView(s: SRow): OutcomeSignalView {
  return {
    id: s.id,
    repo: s.repo,
    targetRunId: s.targetRunId,
    targetPull: s.targetPull,
    fixCommitSha: s.fixCommitSha,
    fixPull: s.fixPull,
    fixMessage: s.fixMessage,
    matchedPhrase: s.matchedPhrase,
    kind: s.kind,
    confidence: s.confidence,
    status: s.status,
    detectedAt: s.detectedAt.toISOString(),
    resolvedAt: s.resolvedAt ? s.resolvedAt.toISOString() : null,
  };
}

/** Runs of the same pull request share this key; a run without a pull request stands alone. */
function pullKey(r: { id: string; repo: string; pull: number | null }) {
  return r.pull === null ? r.id : `${r.repo}#${r.pull}`;
}

function view(r: Row, list: ARow[], latestRunId: string = r.id, signals: SRow[] = []): RunView {
  const mappedAssessments = list.map((a) => ({
    concern: a.concern,
    provider: a.provider,
    status: a.status,
    answer: a.answer,
    final: a.final,
    probability: a.probability,
    citations: a.citations,
    verified: a.verified,
    synthetic: a.synthetic,
    decisionId: a.decisionId,
    costUsd: a.costUsd,
    answeredBy: a.answeredBy,
    error: a.error,
  }));
  const approvalsSummary =
    r.requiredApprovals > 0 || r.approvals.length > 0
      ? evaluateApprovals(r.approvals, r.headSha, r.requiredApprovals, { author: r.author || null })
      : undefined;
  const configMaxRounds = (r.config as { convergence?: { maxRounds?: number } } | null)?.convergence?.maxRounds;
  const maxRounds = r.convergence?.maxRounds ?? configMaxRounds ?? 3;
  const roundsRemaining = Math.max(0, maxRounds - r.reviewRound);
  const blockers =
    r.state === "collecting" || r.state === "error"
      ? { actionability: "none" as const, commitFixable: [], humanOnly: [] }
      : decideRun(r.hardFailures, mappedAssessments, r.checkMode, {
          approvals: approvalsSummary,
          findings: r.findings.length ? r.findings : undefined,
          convergence: r.convergence ?? undefined,
        }).blockers;

  return {
    isLatestForPull: latestRunId === r.id,
    latestRunId,
    id: r.id,
    repo: r.repo,
    pull: r.pull,
    title: r.title,
    author: r.author,
    headSha: r.headSha,
    state: r.state,
    result: r.result ?? null,
    reason: r.reason,
    checkMode: r.checkMode,
    riskTier: r.riskTier ?? null,
    riskSummary: r.riskSummary ?? null,
    changeSurface: r.changeSurface ?? null,
    requiredApprovals: r.requiredApprovals,
    approvals: r.approvals,
    findings: r.findings,
    reviewRound: r.reviewRound,
    roundsRemaining,
    actionability: blockers.actionability,
    commitFixable: blockers.commitFixable,
    humanOnly: blockers.humanOnly,
    convergence: r.convergence ?? null,
    prEvidence: r.prEvidence ?? null,
    reviewDepth: r.reviewDepth,
    repoInstructions: r.repoInstructions ?? null,
    precedentHits: r.precedentHits,
    councilUsed: r.councilUsed,
    walkthrough: r.walkthrough ?? null,
    mergedAt: r.mergedAt ? r.mergedAt.toISOString() : null,
    revertedAt: r.revertedAt ? r.revertedAt.toISOString() : null,
    promotedToEvalAt: r.promotedToEvalAt ? r.promotedToEvalAt.toISOString() : null,
    decider: r.decider,
    harness: r.harness,
    costUsd: r.costUsd,
    synthetic: r.synthetic,
    error: r.error,
    firstSeenAt: r.firstSeenAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    concerns: r.concerns,
    hardFailures: r.hardFailures,
    agentSteps: r.agentSteps,
    ci: r.ci,
    notes: r.notes,
    assessments: mappedAssessments,
    followUpSignals: signals.map(toSignalView),
  };
}

export async function listRuns(limit = 200): Promise<RunView[]> {
  const rows = await db.select().from(runs).orderBy(desc(runs.firstSeenAt)).limit(limit);
  const runIds = rows.map((r) => r.id);
  const [list, sigs] = rows.length
    ? await Promise.all([
        db.select().from(assessments).where(inArray(assessments.runId, runIds)),
        db.select().from(outcomeSignals).where(inArray(outcomeSignals.targetRunId, runIds)),
      ])
    : [[], []];
  // Rows are newest first, so the first row seen for a pull request is its newest commit.
  const latest = new Map<string, string>();
  for (const r of rows) if (!latest.has(pullKey(r))) latest.set(pullKey(r), r.id);
  return rows.map((r) =>
    view(
      r,
      list.filter((a) => a.runId === r.id),
      latest.get(pullKey(r)),
      sigs.filter((s) => s.targetRunId === r.id || (r.pull !== null && s.repo === r.repo && s.targetPull === r.pull)),
    ),
  );
}

export async function getRun(id: string): Promise<RunView | null> {
  const [r] = await db.select().from(runs).where(eq(runs.id, id));
  if (!r) return null;
  const [[newest], assessRows, sigRows] = await Promise.all([
    r.pull === null
      ? Promise.resolve([r])
      : db
          .select({ id: runs.id })
          .from(runs)
          .where(and(eq(runs.repo, r.repo), eq(runs.pull, r.pull)))
          .orderBy(desc(runs.firstSeenAt))
          .limit(1),
    db.select().from(assessments).where(eq(assessments.runId, id)),
    listFollowUpSignalsForRun(r.repo, r.id, r.pull),
  ]);
  return view(r, assessRows, newest?.id ?? r.id, sigRows);
}

/** Counts for the quality page, from PullUp's own records. */
export async function runCounts() {
  const rows = await db.select({ result: runs.result, state: runs.state, synthetic: runs.synthetic }).from(runs);
  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  return { total: rows.length, pass: count((r) => r.result === "pass"), fail: count((r) => r.result === "fail"), waiting: count((r) => r.result === "waiting"), errors: count((r) => r.state === "error"), synthetic: count((r) => r.synthetic) };
}
