import { createFauxAskWithAI } from "@askwithai/sdk/testing";
import { type CiRun, type ConfigInput } from "@pullup/engine";
import { FakeGitHub } from "@pullup/github";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db, migrateDb } from "@/lib/db/client";
import { assessments, outcomeSignals, repos, runs } from "@/lib/db/schema";
import { loadGitHub } from "./demo-github";
import { MERGE_RISK } from "./decide/types";
import {
  listPendingFollowUpSignals,
  matureOutcomes,
  noteMerged,
  processFollowUpText,
  resolveFollowUpSignal,
} from "./outcomes";
import { noteWorkflowFinished, type PipelineDeps, processRun } from "./pipeline";
import { computeQualityScorecard, getCircuitBreakerStatus } from "./quality";

beforeAll(migrateDb);

const QUESTION = { key: "merge_risk", type: "binary" as const, prompt: MERGE_RISK.instructions, labels: ["risky", "safe"] };
const CONFIG: ConfigInput = { requiredWorkflows: ["ci"], flaky: { knownTests: [] }, reviewers: ["sam"] };
const ok = { conclusion: "success" as const };
const flaky = () => ({
  jobs: [
    {
      workflow: "ci",
      name: "test",
      attempts: [{ conclusion: "failure" as const, failedTests: ["auth.spec.ts > login"], logExcerpt: "ECONNRESET" }, ok],
    },
  ],
});

let seq = 0;

function makeWorld(repo: string, nowRef: { current: Date }) {
  const faux = createFauxAskWithAI({
    runtimes: { "acme/ci-review": { questions: [QUESTION] } },
    answer: () => "safe",
  });
  const github = new FakeGitHub();
  github.config.set(repo, JSON.stringify(CONFIG));
  const env = {
    ASKWITHAI_API_KEY: "wai_test_faux_key_000000000000",
    ASKWITHAI_URL: faux.url,
    PULLUP_RUNTIME: "acme/ci-review",
    PULLUP_DECIDER: "askwithai",
    PULLUP_PERMIT_KEY: "test-permit-key",
  };
  const deps: PipelineDeps = { github, env, fetch: faux.fetch, now: () => nowRef.current };

  const runFlakyPr = async (pullNumber: number, headSha: string) => {
    seq++;
    const pr: CiRun & { pull: NonNullable<CiRun["pull"]> } = {
      repo,
      headSha,
      diff: "",
      ...flaky(),
      pull: { number: pullNumber, title: `Change #${pullNumber} (${seq})`, body: "", labels: [], author: "alice" },
    };
    loadGitHub(github, pr);
    await db
      .insert(repos)
      .values({ fullName: repo, createdAt: nowRef.current, checkMode: "enforce", circuitBreakerEnabled: true, revertRateThreshold: 0.05 })
      .onConflictDoNothing();
    const id = await noteWorkflowFinished(repo, headSha, pullNumber, nowRef.current);
    await processRun(id, deps);
    const [row] = await db.select().from(runs).where(eq(runs.id, id));
    return row!;
  };

  return { faux, deps, runFlakyPr };
}

describe("auto-detected follow-up fix commits and git reverts", () => {
  it("resolves a squash-merged commit hash within 14 days, reports risky, updates incidents7d, and keeps the circuit breaker revert-only", async () => {
    const repo = `acme/followup-${Date.now()}-1`;
    const t0 = new Date("2026-11-20T12:00:00Z");
    const nowRef = { current: t0 };
    const w = makeWorld(repo, nowRef);

    const run = await w.runFlakyPr(10, "1111111aaaaaaa1111111aaaaaaa1111111aaaaa");
    await noteMerged(repo, 10, t0, "deadbeef99887766554433221100aabbccddeeff");

    // 2 days later, a follow-up fix commit references the squash-merge hash prefix.
    nowRef.current = new Date(t0.getTime() + 2 * 86_400_000);
    const res = await processFollowUpText(
      {
        repo,
        text: "fix null session crash from deadbeef99",
        fixCommitSha: "cafebabe00000000000000000000000000000001",
        at: nowRef.current,
      },
      w.deps,
    );

    expect(res).toEqual({ reverted: 0, confirmedSignals: 1, pendingSignals: 0, reportedDecisions: 1 });
    expect(w.faux.outcomes()).toHaveLength(1);
    expect(w.faux.outcomes()[0]!.labels).toEqual({ merge_risk: "risky" });

    // Incidents include the confirmed follow-up fix, but the circuit breaker stays revert-only.
    const scorecard = await computeQualityScorecard(repo, nowRef.current);
    expect(scorecard.safetyGuardrails.revertedCount7d).toBe(0);
    expect(scorecard.safetyGuardrails.followUpFixes7d).toBe(1);
    expect(scorecard.safetyGuardrails.incidents7d).toBe(1);

    const cb = await getCircuitBreakerStatus(repo, { now: nowRef.current });
    expect(cb.tripped).toBe(false);
    expect(cb.revertedCount7d).toBe(0);

    // The original run is not marked revertedAt.
    const [updatedRun] = await db.select().from(runs).where(eq(runs.id, run.id));
    expect(updatedRun?.revertedAt).toBeNull();
  });

  it("reports a late risky correction if a Fixes: commit arrives on day 10 after 7-day safe maturation", async () => {
    const repo = `acme/followup-${Date.now()}-2`;
    const t0 = new Date("2026-11-01T12:00:00Z");
    const nowRef = { current: t0 };
    const w = makeWorld(repo, nowRef);

    const run = await w.runFlakyPr(20, "2222222bbbbbbb2222222bbbbbbb2222222bbbbb");
    await noteMerged(repo, 20, t0, "abcdef1234567890abcdef1234567890abcdef12");

    // Day 8: matures as safe.
    nowRef.current = new Date(t0.getTime() + 8 * 86_400_000);
    expect(await matureOutcomes(w.deps)).toBe(1);
    expect(w.faux.outcomes().map((o) => o.labels)).toEqual([{ merge_risk: "safe" }]);

    // Day 10 (still inside the 14-day auto-confirm window): Fixes: trailer arrives.
    nowRef.current = new Date(t0.getTime() + 10 * 86_400_000);
    const res = await processFollowUpText(
      {
        repo,
        text: "Handle edge case in parser\n\nFixes: abcdef1234",
        fixCommitSha: "cafebabe00000000000000000000000000000002",
        at: nowRef.current,
      },
      w.deps,
    );

    expect(res.confirmedSignals).toBe(1);
    expect(res.reportedDecisions).toBe(1);
    expect(w.faux.outcomes().map((o) => o.labels)).toEqual([{ merge_risk: "safe" }, { merge_risk: "risky" }]);

    const [a] = await db.select().from(assessments).where(eq(assessments.runId, run.id));
    expect(a?.outcome).toBe("risky");
    expect(a?.outcomeSource).toBe("fix_commit");
  });

  it("queues matches older than 14 days as pending and reports risky only after confirmation", async () => {
    const repo = `acme/followup-${Date.now()}-3`;
    const t0 = new Date("2026-10-01T12:00:00Z");
    const nowRef = { current: t0 };
    const w = makeWorld(repo, nowRef);

    await w.runFlakyPr(30, "3333333ccccccc3333333ccccccc3333333ccccc");
    await noteMerged(repo, 30, t0, "feedface11223344556677889900aabbccddeeff");

    // Day 20 (> 14 days): queued as pending, nothing reported yet.
    nowRef.current = new Date(t0.getTime() + 20 * 86_400_000);
    const res = await processFollowUpText(
      {
        repo,
        text: "fix stale cache key from feedface11",
        fixCommitSha: "cafebabe00000000000000000000000000000003",
        at: nowRef.current,
      },
      w.deps,
    );
    expect(res).toEqual({ reverted: 0, confirmedSignals: 0, pendingSignals: 1, reportedDecisions: 0 });
    expect(w.faux.outcomes()).toHaveLength(0);

    const pending = await listPendingFollowUpSignals(repo);
    expect(pending).toHaveLength(1);

    // Human confirms it on /quality -> reports risky.
    const confirmed = await resolveFollowUpSignal(pending[0]!.id, "confirm", w.deps);
    expect(confirmed.ok).toBe(true);
    expect(confirmed.reportedDecisions).toBe(1);
    expect(w.faux.outcomes()).toHaveLength(1);
    expect(w.faux.outcomes()[0]!.labels).toEqual({ merge_risk: "risky" });
    expect(await listPendingFollowUpSignals(repo)).toHaveLength(0);
  });

  it("treats command-line git revert commits as true reverts that also trip the circuit breaker", async () => {
    const repo = `acme/followup-${Date.now()}-4`;
    const t0 = new Date("2026-11-22T12:00:00Z");
    const nowRef = { current: t0 };
    const w = makeWorld(repo, nowRef);

    const run = await w.runFlakyPr(40, "4444444ddddddd4444444ddddddd4444444ddddd");
    await noteMerged(repo, 40, t0, "0123456789abcdef0123456789abcdef01234567");

    nowRef.current = new Date(t0.getTime() + 3_600_000);
    const res = await processFollowUpText(
      {
        repo,
        text: 'Revert "Change #40"\n\nThis reverts commit 0123456789abcdef.',
        fixCommitSha: "cafebabe00000000000000000000000000000004",
        at: nowRef.current,
      },
      w.deps,
    );
    expect(res.confirmedSignals).toBe(1);
    expect(res.reportedDecisions).toBe(1);

    const [updatedRun] = await db.select().from(runs).where(eq(runs.id, run.id));
    expect(updatedRun?.revertedAt).not.toBeNull();

    const cb = await getCircuitBreakerStatus(repo, { now: nowRef.current });
    expect(cb.tripped).toBe(true);
    expect(cb.revertedCount7d).toBe(1);

    const signals = await db.select().from(outcomeSignals).where(eq(outcomeSignals.repo, repo));
    expect(signals[0]?.kind).toBe("git_revert_commit");
  });
});
