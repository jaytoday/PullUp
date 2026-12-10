import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { outcomeSignals, repos, runs } from "@/lib/db/schema";
import { getSetting, setSetting } from "./stores";

const DAY_MS = 86_400_000;

export interface CircuitBreakerStatus {
  repo: string;
  enabled: boolean;
  tripped: boolean;
  reason: string | null;
  revertRate7d: number;
  threshold: number;
  mergedCount7d: number;
  revertedCount7d: number;
  driftDetected: boolean;
  calibrationFailed: boolean;
  resetAt: string | null;
}

export interface QualityScorecard {
  repo: string | null;
  humanTime: {
    medianApprovals: number;
    p95Approvals: number;
    medianWaitMinutes: number | null;
    meanRoundsToPass: number;
    oneRoundPassRate: number;
    commentNoiseRate: number;
    precedentCacheHits: number;
    councilReviews: number;
    zeroHumanMerges: number;
  };
  safetyGuardrails: {
    revertRate7d: number;
    mergedCount7d: number;
    revertedCount7d: number;
    followUpFixes7d: number;
    incidents7d: number;
    calibrationStatus: "calibrated" | "drift" | "uncalibrated" | "unknown";
    driftStatus: "healthy" | "drifting" | "unknown";
    circuitBreaker: CircuitBreakerStatus;
  };
  totals: {
    totalRuns: number;
    pass: number;
    fail: number;
    waiting: number;
    errors: number;
    synthetic: number;
  };
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * Evaluates the automatic circuit breaker for a repository.
 * When enabled, Low-risk (0-human) merges step up to 1 human approval if the
 * rolling 7-day revert rate exceeds `revertRateThreshold` (default 5%) or if
 * AskWithAI reports live drift or failed calibration.
 */
export async function getCircuitBreakerStatus(
  repo: string,
  opts: { now?: Date; driftDetected?: boolean; calibrationFailed?: boolean } = {},
): Promise<CircuitBreakerStatus> {
  const now = opts.now ?? new Date();
  const [repoRow] = await db.select().from(repos).where(eq(repos.fullName, repo));
  const enabled = repoRow?.circuitBreakerEnabled ?? true;
  const threshold = repoRow?.revertRateThreshold ?? 0.05;
  const resetAt = repoRow?.circuitBreakerResetAt ?? null;

  const driftOverride = await getSetting<{ driftDetected?: boolean; calibrationFailed?: boolean }>(`circuit_breaker:signal:${repo}`, {});
  const driftDetected = opts.driftDetected ?? Boolean(driftOverride.driftDetected);
  const calibrationFailed = opts.calibrationFailed ?? Boolean(driftOverride.calibrationFailed);

  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const windowStart = resetAt && resetAt > sevenDaysAgo ? resetAt : sevenDaysAgo;

  const mergedRuns = await db
    .select({ id: runs.id, pull: runs.pull, mergedAt: runs.mergedAt, revertedAt: runs.revertedAt })
    .from(runs)
    .where(and(eq(runs.repo, repo), isNotNull(runs.mergedAt), gte(runs.mergedAt, windowStart)));

  // A merged pull request has one run per commit; count each pull request once
  // (a run with no pull request counts on its own).
  const byPull = new Map<string, boolean>();
  for (const r of mergedRuns) {
    const key = r.pull === null ? `run:${r.id}` : `pull:${r.pull}`;
    byPull.set(key, (byPull.get(key) ?? false) || r.revertedAt !== null);
  }
  const mergedCount7d = byPull.size;
  const revertedCount7d = [...byPull.values()].filter(Boolean).length;
  const revertRate7d = mergedCount7d > 0 ? revertedCount7d / mergedCount7d : 0;

  const revertTripped = enabled && mergedCount7d > 0 && revertRate7d > threshold;
  const signalTripped = enabled && (driftDetected || calibrationFailed);
  const tripped = revertTripped || signalTripped;

  let reason: string | null = null;
  if (revertTripped) {
    const pct = (revertRate7d * 100).toFixed(1);
    const threshPct = (threshold * 100).toFixed(0);
    reason = `7-day revert rate is ${pct}% (${revertedCount7d} of ${mergedCount7d} merged pull requests), above the ${threshPct}% threshold. Low-risk merges now require 1 human approval.`;
  } else if (driftDetected) {
    reason = "AskWithAI reported live model drift. Low-risk merges are stepped up to 1 human approval until calibration recovers.";
  } else if (calibrationFailed) {
    reason = "AskWithAI calibration check failed. Low-risk merges are stepped up to 1 human approval until calibration recovers.";
  }

  return {
    repo,
    enabled,
    tripped,
    reason,
    revertRate7d,
    threshold,
    mergedCount7d,
    revertedCount7d,
    driftDetected,
    calibrationFailed,
    resetAt: resetAt ? resetAt.toISOString() : null,
  };
}

/** Resets the circuit breaker window to `now` once revert rates or drift stabilize. */
export async function resetCircuitBreaker(repo: string, now: Date = new Date()): Promise<CircuitBreakerStatus> {
  await db.update(repos).set({ circuitBreakerResetAt: now }).where(eq(repos.fullName, repo));
  await setSetting(`circuit_breaker:signal:${repo}`, { driftDetected: false, calibrationFailed: false });
  return getCircuitBreakerStatus(repo, { now });
}

/** Sets or clears AskWithAI drift/calibration signals (used by monitor sync and demo simulator). */
export async function setDriftSignal(repo: string, signal: { driftDetected: boolean; calibrationFailed: boolean }) {
  await setSetting(`circuit_breaker:signal:${repo}`, signal);
}

/** Computes the two-sided Human Time vs. Safety Guardrails scorecard for `/quality`. */
export async function computeQualityScorecard(repo?: string, now: Date = new Date()): Promise<QualityScorecard> {
  const allRepos = await db.select().from(repos).orderBy(desc(repos.createdAt));
  const targetRepo = repo ?? allRepos[0]?.fullName ?? null;
  const allRuns = targetRepo
    ? await db.select().from(runs).where(eq(runs.repo, targetRepo))
    : await db.select().from(runs);

  const passRuns = allRuns.filter((r) => r.result === "pass");
  const approvalCounts = allRuns
    .filter((r) => r.state === "decided" || r.state === "waiting")
    .map((r) => r.requiredApprovals);

  const waitMinutes: number[] = [];
  for (const r of allRuns) {
    if (r.decidedAt && r.firstSeenAt) {
      const mins = Math.max(0, (r.decidedAt.getTime() - r.firstSeenAt.getTime()) / 60_000);
      waitMinutes.push(mins);
    }
  }

  // Group passing runs by pull request to measure rounds-to-pass cleanly.
  const maxRoundByPull = new Map<string, number>();
  for (const r of passRuns) {
    const key = r.pull !== null ? `${r.repo}#${r.pull}` : r.id;
    const prev = maxRoundByPull.get(key) ?? 0;
    if (r.reviewRound > prev) maxRoundByPull.set(key, r.reviewRound);
  }
  const passRounds = [...maxRoundByPull.values()];
  const meanRoundsToPass = passRounds.length ? passRounds.reduce((s, n) => s + n, 0) / passRounds.length : 1;
  const oneRoundPassRate = passRounds.length ? passRounds.filter((n) => n === 1).length / passRounds.length : 0;

  let fixedFindings = 0;
  let dismissedFindings = 0;
  let precedentCacheHits = 0;
  let councilReviews = 0;
  let zeroHumanMerges = 0;

  for (const r of allRuns) {
    precedentCacheHits += r.precedentHits;
    if (r.councilUsed) councilReviews++;
    if (r.riskTier === "low" && r.requiredApprovals === 0 && r.result === "pass") zeroHumanMerges++;
    for (const f of r.findings) {
      if (f.status === "fixed") fixedFindings++;
      else if (f.status === "dismissed") dismissedFindings++;
    }
  }
  const resolvedTotal = fixedFindings + dismissedFindings;
  const commentNoiseRate = resolvedTotal > 0 ? dismissedFindings / resolvedTotal : 0;

  const circuitBreaker = targetRepo
    ? await getCircuitBreakerStatus(targetRepo, { now })
    : {
        repo: "none",
        enabled: true,
        tripped: false,
        reason: null,
        revertRate7d: 0,
        threshold: 0.05,
        mergedCount7d: 0,
        revertedCount7d: 0,
        driftDetected: false,
        calibrationFailed: false,
        resetAt: null,
      };

  // Count confirmed follow-up fix commits in the rolling 7-day window for `incidents7d`.
  // The circuit breaker intentionally stays revert-only (see docs/using-pullup/quality-and-learning.md).
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const confirmedSignals7d = targetRepo
    ? await db
        .select({
          targetRunId: outcomeSignals.targetRunId,
          targetPull: outcomeSignals.targetPull,
          kind: outcomeSignals.kind,
        })
        .from(outcomeSignals)
        .where(
          and(
            eq(outcomeSignals.repo, targetRepo),
            eq(outcomeSignals.status, "confirmed"),
            gte(outcomeSignals.detectedAt, sevenDaysAgo),
          ),
        )
    : [];

  const revertedPullKeys7d = new Set<string>();
  for (const r of allRuns) {
    if (r.mergedAt && r.mergedAt >= sevenDaysAgo && r.revertedAt !== null) {
      revertedPullKeys7d.add(r.pull === null ? `run:${r.id}` : `pull:${r.pull}`);
    }
  }
  const followUpFixKeys7d = new Set<string>();
  for (const s of confirmedSignals7d) {
    if (s.kind === "git_revert_commit" || s.kind === "github_revert_pr") continue;
    followUpFixKeys7d.add(s.targetPull === null ? `run:${s.targetRunId}` : `pull:${s.targetPull}`);
  }
  const incidentKeys7d = new Set<string>([...revertedPullKeys7d, ...followUpFixKeys7d]);
  const followUpFixes7d = followUpFixKeys7d.size;
  const incidents7d = Math.max(circuitBreaker.revertedCount7d, incidentKeys7d.size);

  const calibrationStatus = circuitBreaker.calibrationFailed
    ? "uncalibrated"
    : circuitBreaker.driftDetected
      ? "drift"
      : allRuns.length > 0
        ? "calibrated"
        : "unknown";

  const driftStatus = circuitBreaker.driftDetected ? "drifting" : allRuns.length > 0 ? "healthy" : "unknown";

  return {
    repo: targetRepo,
    humanTime: {
      medianApprovals: Number(median(approvalCounts).toFixed(1)),
      p95Approvals: Number(percentile(approvalCounts, 95).toFixed(1)),
      medianWaitMinutes: waitMinutes.length ? Number(median(waitMinutes).toFixed(1)) : null,
      meanRoundsToPass: Number(meanRoundsToPass.toFixed(2)),
      oneRoundPassRate,
      commentNoiseRate,
      precedentCacheHits,
      councilReviews,
      zeroHumanMerges,
    },
    safetyGuardrails: {
      revertRate7d: circuitBreaker.revertRate7d,
      mergedCount7d: circuitBreaker.mergedCount7d,
      revertedCount7d: circuitBreaker.revertedCount7d,
      followUpFixes7d,
      incidents7d,
      calibrationStatus,
      driftStatus,
      circuitBreaker,
    },
    totals: {
      totalRuns: allRuns.length,
      pass: passRuns.length,
      fail: allRuns.filter((r) => r.result === "fail").length,
      waiting: allRuns.filter((r) => r.result === "waiting").length,
      errors: allRuns.filter((r) => r.state === "error").length,
      synthetic: allRuns.filter((r) => r.synthetic).length,
    },
  };
}
