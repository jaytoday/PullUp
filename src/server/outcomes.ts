import { randomUUID } from "node:crypto";
import { and, desc, eq, isNotNull, isNull, like, lte, ne, or } from "drizzle-orm";
import { appendEvidence, detectFollowUpReferences, type DetectedFollowUp } from "@pullup/engine";
import { db } from "@/lib/db/client";
import { assessments, outcomeSignals, runs } from "@/lib/db/schema";
import { askwithaiClient } from "./decide/askwithai";
import type { PipelineDeps } from "./pipeline";
import { evidenceStore } from "./stores";

/**
 * What really happened, reported to AskWithAI so it can measure and improve
 * the runtime:
 * - a pull request merged and not reverted within 7 days: `safe`;
 * - a merged pull request that was reverted (GitHub Revert PR or `git revert`): `risky`;
 * - a follow-up fix commit referencing an earlier merged commit hash: `risky`
 *   (auto-confirmed within 14 days, queued for one-click confirmation if older or ambiguous);
 * - a person's answer in GitHub on a decision that had no AskWithAI review: their label.
 * Each report has an idempotency key, so a repeat is counted once. Only
 * decisions with an AskWithAI decision id can be reported.
 */

export const SAFE_AFTER_MS = 7 * 86_400_000;
export const AUTO_CONFIRM_WINDOW_MS = 14 * 86_400_000;

export type OutcomeSignalRow = typeof outcomeSignals.$inferSelect;

async function report(
  deps: PipelineDeps,
  runId: string,
  label: "risky" | "safe",
  source: string,
  opts: { allowCorrection?: boolean; note?: string } = {},
): Promise<number> {
  const client = askwithaiClient(deps.env, deps.fetch);
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!client || !run) return 0;

  const outcomeFilter = opts.allowCorrection
    ? or(isNull(assessments.outcome), ne(assessments.outcome, label))
    : isNull(assessments.outcome);

  const targets = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.runId, runId), isNotNull(assessments.decisionId), outcomeFilter));

  let n = 0;
  for (const a of targets) {
    await client.reportOutcome(a.decisionId!, {
      labels: { merge_risk: label },
      key: `pullup:${source}:${runId}:${a.concern}`,
      ...(opts.note ? { note: opts.note } : {}),
    });
    await db
      .update(assessments)
      .set({ outcome: label, outcomeSource: source })
      .where(and(eq(assessments.runId, runId), eq(assessments.concern, a.concern)));
    n++;
  }
  if (n) {
    await appendEvidence(evidenceStore, {
      scope: run.repo,
      runId,
      kind: "outcome",
      at: deps.now().toISOString(),
      payload: { label, source, decisions: n },
    });
  }
  return n;
}

/** A pull request merged. Stores `mergeCommitSha` when provided so later fix commits can resolve it. */
export async function noteMerged(repo: string, pull: number, at: Date, mergeCommitSha?: string | null) {
  await db.update(runs).set({ mergedAt: at }).where(and(eq(runs.repo, repo), eq(runs.pull, pull), isNull(runs.mergedAt)));
  if (mergeCommitSha?.trim()) {
    await db
      .update(runs)
      .set({ mergeCommitSha: mergeCommitSha.trim().toLowerCase() })
      .where(and(eq(runs.repo, repo), eq(runs.pull, pull)));
  }
}

/** A merged revert pull request named the original one ("Reverts owner/repo#123"): every decision on it was risky. */
export async function noteReverted(repo: string, pull: number, at: Date, deps: PipelineDeps): Promise<number> {
  let n = 0;
  for (const r of await db.select().from(runs).where(and(eq(runs.repo, repo), eq(runs.pull, pull)))) {
    await db.update(runs).set({ revertedAt: at }).where(eq(runs.id, r.id));
    n += await report(deps, r.id, "risky", "revert", { allowCorrection: true });
  }
  return n;
}

/** GitHub's revert pull request says "Reverts owner/repo#123" in its body. */
export function revertedPull(body: string, repo: string): number | null {
  const m = detectFollowUpReferences(body, repo).find((item) => item.kind === "github_revert_pr");
  return m?.targetPull ?? null;
}

/** A person answered in GitHub on a decision with no AskWithAI review: their answer is the outcome. */
export function reportPersonAnswer(deps: PipelineDeps, runId: string, label: "risky" | "safe") {
  return report(deps, runId, label, "person");
}

/** Merged at least 7 days ago and never reverted: safe. */
export async function matureOutcomes(deps: PipelineDeps): Promise<number> {
  const due = await db
    .select()
    .from(runs)
    .where(and(isNotNull(runs.mergedAt), isNull(runs.revertedAt), lte(runs.mergedAt, new Date(deps.now().getTime() - SAFE_AFTER_MS))));
  let n = 0;
  for (const r of due) n += await report(deps, r.id, "safe", "merged");
  return n;
}

/** Resolves a parsed follow-up reference to an unambiguous, previously merged target pull request or run. */
async function resolveTargetRuns(
  repo: string,
  match: DetectedFollowUp,
  fixCommitSha: string,
  fixPull: number | null,
  fixAt: Date,
) {
  let candidates: Array<typeof runs.$inferSelect> = [];
  if (match.targetShaPrefix) {
    const prefix = `${match.targetShaPrefix.toLowerCase()}%`;
    candidates = await db
      .select()
      .from(runs)
      .where(and(eq(runs.repo, repo), isNotNull(runs.mergedAt), or(like(runs.mergeCommitSha, prefix), like(runs.headSha, prefix))));
  } else if (match.targetPull !== null) {
    candidates = await db
      .select()
      .from(runs)
      .where(and(eq(runs.repo, repo), eq(runs.pull, match.targetPull), isNotNull(runs.mergedAt)));
  }

  const normalizedFixSha = fixCommitSha.toLowerCase();
  const eligible = candidates.filter((r) => {
    if (!r.mergedAt || r.mergedAt.getTime() > fixAt.getTime()) return false;
    if (fixPull !== null && r.pull === fixPull) return false;
    if (r.headSha.toLowerCase() === normalizedFixSha) return false;
    if (r.mergeCommitSha?.toLowerCase() === normalizedFixSha) return false;
    return true;
  });

  if (!eligible.length) return null;

  // Group by pull request (or standalone run) and bail out if a short prefix is ambiguous.
  const distinctTargets = new Set(eligible.map((r) => (r.pull !== null ? `pull:${r.pull}` : `run:${r.id}`)));
  if (distinctTargets.size !== 1) return null;

  // Load all runs for the matched pull request so every decision on it receives the outcome.
  const first = eligible[0]!;
  const allForTarget =
    first.pull !== null
      ? await db.select().from(runs).where(and(eq(runs.repo, repo), eq(runs.pull, first.pull)))
      : eligible;

  allForTarget.sort((a, b) => b.firstSeenAt.getTime() - a.firstSeenAt.getTime());
  const latestRun = allForTarget[0]!;
  const mergedAt = first.mergedAt!;
  return { latestRun, allRuns: allForTarget, mergedAt };
}

export interface ProcessFollowUpResult {
  reverted: number;
  confirmedSignals: number;
  pendingSignals: number;
  reportedDecisions: number;
}

/**
 * Inspects a merged pull request's title/body or a commit pushed to the default branch
 * for references to earlier buggy commits or pull requests.
 */
export async function processFollowUpText(
  input: {
    repo: string;
    text: string;
    fixCommitSha: string;
    fixPull?: number | null;
    at: Date;
  },
  deps: PipelineDeps,
): Promise<ProcessFollowUpResult> {
  const result: ProcessFollowUpResult = {
    reverted: 0,
    confirmedSignals: 0,
    pendingSignals: 0,
    reportedDecisions: 0,
  };

  const matches = detectFollowUpReferences(input.text, input.repo);
  if (!matches.length) return result;

  const fixPull = input.fixPull ?? null;
  const fixMessage = input.text.trim().split(/\r?\n/)[0]?.slice(0, 200) ?? "";

  for (const match of matches) {
    if (match.kind === "github_revert_pr" && match.targetPull !== null) {
      result.reportedDecisions += await noteReverted(input.repo, match.targetPull, input.at, deps);
      result.reverted++;
      continue;
    }

    const resolved = await resolveTargetRuns(input.repo, match, input.fixCommitSha, fixPull, input.at);
    if (!resolved) continue;

    const ageMs = input.at.getTime() - resolved.mergedAt.getTime();
    const isGitRevert = match.kind === "git_revert_commit";
    const effectiveConfidence =
      isGitRevert ? "high" : match.confidence === "high" && ageMs <= AUTO_CONFIRM_WINDOW_MS ? "high" : "medium";
    const status = effectiveConfidence === "high" ? "confirmed" : "pending";

    const inserted = await db
      .insert(outcomeSignals)
      .values({
        id: randomUUID(),
        repo: input.repo,
        targetRunId: resolved.latestRun.id,
        targetPull: resolved.latestRun.pull,
        fixCommitSha: input.fixCommitSha.toLowerCase(),
        fixPull,
        fixMessage,
        matchedPhrase: match.matchedPhrase,
        kind: match.kind,
        confidence: effectiveConfidence,
        status,
        detectedAt: input.at,
        resolvedAt: status === "confirmed" ? input.at : null,
      })
      .onConflictDoNothing()
      .returning();

    if (!inserted.length) continue;

    if (status === "confirmed") {
      result.confirmedSignals++;
      const source = isGitRevert ? "git_revert" : "fix_commit";
      const note = isGitRevert
        ? `Auto-detected git revert commit ${input.fixCommitSha.slice(0, 10)}: ${fixMessage}`
        : `Auto-detected follow-up fix commit ${input.fixCommitSha.slice(0, 10)}: ${fixMessage}`;

      for (const r of resolved.allRuns) {
        if (isGitRevert) {
          await db.update(runs).set({ revertedAt: input.at }).where(eq(runs.id, r.id));
        }
        result.reportedDecisions += await report(deps, r.id, "risky", source, { allowCorrection: true, note });
      }
      await appendEvidence(evidenceStore, {
        scope: input.repo,
        runId: resolved.latestRun.id,
        kind: "outcome",
        at: input.at.toISOString(),
        payload: {
          action: isGitRevert ? "auto_detected_git_revert" : "auto_detected_follow_up_fix",
          fixCommitSha: input.fixCommitSha.toLowerCase(),
          fixPull,
          matchedPhrase: match.matchedPhrase,
          confidence: effectiveConfidence,
        },
      });
    } else {
      result.pendingSignals++;
    }
  }

  return result;
}

/** Confirms or dismisses a medium-confidence follow-up fix signal from the Quality screen. */
export async function resolveFollowUpSignal(
  signalId: string,
  action: "confirm" | "dismiss",
  deps: PipelineDeps,
): Promise<{ ok: boolean; message: string; reportedDecisions: number }> {
  const [signal] = await db.select().from(outcomeSignals).where(eq(outcomeSignals.id, signalId));
  if (!signal) return { ok: false, message: "Follow-up signal not found.", reportedDecisions: 0 };
  if (signal.status !== "pending") {
    return { ok: true, message: `Signal was already ${signal.status}.`, reportedDecisions: 0 };
  }

  const now = deps.now();
  const nextStatus = action === "confirm" ? "confirmed" : "dismissed";
  await db.update(outcomeSignals).set({ status: nextStatus, resolvedAt: now }).where(eq(outcomeSignals.id, signalId));

  let reportedDecisions = 0;
  if (action === "confirm") {
    const targetRuns =
      signal.targetPull !== null
        ? await db.select().from(runs).where(and(eq(runs.repo, signal.repo), eq(runs.pull, signal.targetPull)))
        : await db.select().from(runs).where(eq(runs.id, signal.targetRunId));

    const note = `Confirmed follow-up fix commit ${signal.fixCommitSha.slice(0, 10)}: ${signal.fixMessage}`;
    for (const r of targetRuns) {
      reportedDecisions += await report(deps, r.id, "risky", "fix_commit", { allowCorrection: true, note });
    }
    await appendEvidence(evidenceStore, {
      scope: signal.repo,
      runId: signal.targetRunId,
      kind: "outcome",
      at: now.toISOString(),
      payload: {
        action: "confirmed_follow_up_fix",
        signalId,
        fixCommitSha: signal.fixCommitSha,
        reportedDecisions,
      },
    });
    return {
      ok: true,
      message: "Confirmed as a missed bug and reported to AskWithAI.",
      reportedDecisions,
    };
  }

  return { ok: true, message: "Dismissed suggested follow-up fix.", reportedDecisions: 0 };
}

/** Lists pending medium-confidence follow-up fix signals for `/quality`. */
export async function listPendingFollowUpSignals(repo?: string | null): Promise<OutcomeSignalRow[]> {
  return repo
    ? db
        .select()
        .from(outcomeSignals)
        .where(and(eq(outcomeSignals.repo, repo), eq(outcomeSignals.status, "pending")))
        .orderBy(desc(outcomeSignals.detectedAt))
    : db
        .select()
        .from(outcomeSignals)
        .where(eq(outcomeSignals.status, "pending"))
        .orderBy(desc(outcomeSignals.detectedAt));
}

/** Lists confirmed or pending follow-up signals linked to a run or its pull request. */
export async function listFollowUpSignalsForRun(repo: string, runId: string, pull: number | null): Promise<OutcomeSignalRow[]> {
  const filter =
    pull !== null
      ? and(eq(outcomeSignals.repo, repo), or(eq(outcomeSignals.targetRunId, runId), eq(outcomeSignals.targetPull, pull)))
      : and(eq(outcomeSignals.repo, repo), eq(outcomeSignals.targetRunId, runId));

  return db.select().from(outcomeSignals).where(filter).orderBy(desc(outcomeSignals.detectedAt));
}
