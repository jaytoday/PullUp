import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "@pullup/engine";
import { FakeGitHub } from "@pullup/github";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { assessments, repos, runs } from "@/lib/db/schema";
import type { SyntheticPull } from "../../scripts/synthetic";
import { SYNTHETIC_CLAUDE_MD, SYNTHETIC_CONFIG, SYNTHETIC_REPO, SYNTHETIC_REVIEW_MD } from "../../scripts/synthetic";
import { askwithaiClient } from "./decide/askwithai";
import { loadGitHub } from "./demo-github";
import { setLearningCandidate } from "./learning";
import { finishRun, liveDeps, noteWorkflowFinished, type PipelineDeps, processRun } from "./pipeline";
import { getCircuitBreakerStatus, resetCircuitBreaker } from "./quality";
import { getSetting, setSetting } from "./stores";

/**
 * Demo mode (`PULLUP_DEMO=1`): synthetic pull requests from
 * data/synthetic/pulls.jsonl plus a curated showcase set go through the real
 * pipeline on a fake GitHub client, so every screen fills with real records
 * showcasing all five pillars (risk tiers, Deep/Council review, convergence &
 * `$0 precedent` cache, Human-Time vs. Safety-Guardrail scorecard + circuit
 * breaker, and AskWithAI learning loops) without live GitHub or paid API keys.
 */

export const isDemo = (env: Record<string, string | undefined> = process.env) => env.PULLUP_DEMO === "1";

const g = globalThis as unknown as { __pullupDemoGitHub?: FakeGitHub };
export function demoGitHub(): FakeGitHub {
  if (!g.__pullupDemoGitHub) {
    const gh = new FakeGitHub();
    gh.config.set(SYNTHETIC_REPO, JSON.stringify(SYNTHETIC_CONFIG));
    gh.files.set(SYNTHETIC_REPO, {
      "CLAUDE.md": SYNTHETIC_CLAUDE_MD,
      "REVIEW.md": SYNTHETIC_REVIEW_MD,
    });
    gh.permissions.set("sam-reviewer", "admin");
    gh.permissions.set("priya-lead", "admin");
    g.__pullupDemoGitHub = gh;
  }
  return g.__pullupDemoGitHub;
}

/** The dependencies the app runs with: the fake GitHub in demo mode, the real one otherwise. */
export function appDeps(): PipelineDeps {
  return isDemo() ? { ...liveDeps(), github: demoGitHub() } : liveDeps();
}

let pulls: SyntheticPull[] | null = null;
export function syntheticPulls(): SyntheticPull[] {
  if (pulls) return pulls;
  const file = join(process.cwd(), "data/synthetic/pulls.jsonl");
  pulls = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as SyntheticPull) : [];
  return pulls;
}

/**
 * Seeds curated showcase runs (Low/Medium/High tiers, Round 2 `$0 precedent`
 * hit, Round 4 human escalation, Deep/Council security finding with verified
 * quote, reverted PR for regression promotion, and an "Improvement ready"
 * learned candidate) once per demo reset.
 */
async function ensureDemoShowcase(deps: PipelineDeps) {
  const seededKey = "demo:showcase_seeded";
  if (await getSetting<boolean>(seededKey, false)) return;

  const gh = deps.github as FakeGitHub;
  const now = deps.now();
  await db
    .insert(repos)
    .values({
      fullName: SYNTHETIC_REPO,
      createdAt: now,
      synthetic: true,
      trustedAuthors: ["alice", "bao", "carmen"],
      reviewDepth: "standard",
      hasClaudeMd: true,
      hasReviewMd: true,
    })
    .onConflictDoNothing();

  const ok = { conclusion: "success" as const };
  const ciOk = [
    { workflow: "ci", name: "build", attempts: [ok] },
    { workflow: "ci", name: "test", attempts: [ok] },
  ];

  // 1. Low-risk docs PR by trusted author alice -> 0 human approvals, auto-pass.
  const lowPr = {
    repo: SYNTHETIC_REPO,
    headSha: "demo_low_001a",
    jobs: ciOk,
    diff: "--- a/docs/checkout-guide.md\n+++ b/docs/checkout-guide.md\n@@ -1,1 +1,2 @@\n # Checkout\n+Added rollback instructions for feature flags.\n",
    pull: {
      number: 901,
      title: "Docs: document feature-flag rollback steps",
      body: "## Testing\nVerified markdown links locally.\n\n## Risk\nDocumentation only.\n\n## How to revert\nRevert this commit.",
      labels: ["docs"],
      author: "alice",
    },
  };
  loadGitHub(gh, lowPr);
  const lowId = await noteWorkflowFinished(SYNTHETIC_REPO, lowPr.headSha, lowPr.pull.number, new Date(now.getTime() - 36 * 3_600_000), { synthetic: true });
  await processRun(lowId, deps);
  await db.update(runs).set({ mergedAt: new Date(now.getTime() - 35 * 3_600_000) }).where(eq(runs.id, lowId));

  // 2. Medium-risk product PR on Round 2 of 3 with $0 precedent cache hit and 1 human approval.
  const medR1 = {
    repo: SYNTHETIC_REPO,
    headSha: "demo_med_002a",
    jobs: ciOk,
    diff: "--- a/src/cart/discount.ts\n+++ b/src/cart/discount.ts\n@@ -1,3 +1,4 @@\n export function applyDiscount(total: number, pct: number) {\n+  if (pct < 0) return total;\n   return Math.round(total * (1 - pct));\n }\n",
    pull: {
      number: 902,
      title: "Guard negative discount percentages in cart",
      body: "## Testing\nAdded unit tests in `cart/discount.test.ts`.\n\n## Risk\nCart totals calculation.\n\n## How to revert\nRevert commit; stateless helper.",
      labels: [],
      author: "bao",
    },
  };
  loadGitHub(gh, medR1);
  const medR1Id = await noteWorkflowFinished(SYNTHETIC_REPO, medR1.headSha, medR1.pull.number, new Date(now.getTime() - 24 * 3_600_000), { synthetic: true });
  await processRun(medR1Id, deps);

  const medR2 = {
    ...medR1,
    headSha: "demo_med_002b",
    diff: "--- a/src/cart/discount.ts\n+++ b/src/cart/discount.ts\n@@ -1,3 +1,3 @@\n export function applyDiscount(total: number, pct: number) {\n   if (pct < 0 || pct > 1) return total;\n   return Math.round(total * (1 - pct));\n }\n",
  };
  loadGitHub(gh, medR2);
  gh.compareDiffs.set(
    `${SYNTHETIC_REPO}:${medR1.headSha}..${medR2.headSha}`,
    "--- a/src/cart/discount.ts\n+++ b/src/cart/discount.ts\n@@ -2,1 +2,1 @@\n-  if (pct < 0) return total;\n+  if (pct < 0 || pct > 1) return total;\n",
  );
  gh.reviews.set(`${SYNTHETIC_REPO}#902`, [
    { login: "sam-reviewer", commitSha: medR2.headSha, state: "approved", submittedAt: new Date(now.getTime() - 20 * 3_600_000).toISOString(), reason: "Clean bounds check." },
  ]);
  const medR2Id = await noteWorkflowFinished(SYNTHETIC_REPO, medR2.headSha, medR2.pull.number, new Date(now.getTime() - 21 * 3_600_000), { synthetic: true });
  await processRun(medR2Id, deps);
  await db
    .update(runs)
    .set({
      precedentHits: 1,
      convergence: {
        round: 2,
        maxRounds: 3,
        diffOnly: true,
        previousReviewedSha: medR1.headSha,
        escalatedToHuman: false,
        precedentHits: 1,
        suppressedDuplicates: 1,
        reason: "Round 2 of 3: reviewing only newly changed lines since commit demo_me. 1 concern resolved from AskWithAI Precedent Cache ($0).",
      },
      mergedAt: new Date(now.getTime() - 18 * 3_600_000),
    })
    .where(eq(runs.id, medR2Id));

  // 3. High-risk auth + migration PR with Deep/Council verified Security finding + collapsed Nit + 1 of 2 human approvals.
  const highPr = {
    repo: SYNTHETIC_REPO,
    headSha: "demo_high_003b",
    jobs: ciOk,
    diff:
      "--- a/src/auth/session.ts\n+++ b/src/auth/session.ts\n@@ -1,1 +1,1 @@\n-const SESSION_TTL_SECONDS = 3600;\n+const SESSION_TTL_SECONDS = 86400 * 30;\n" +
      "--- /dev/null\n+++ b/db/migrations/0091_session_tokens.sql\n@@ -0,0 +1,1 @@\n+ALTER TABLE sessions ADD COLUMN refresh_token text;\n",
    pull: {
      number: 903,
      title: "Extend session TTL and add refresh_token column",
      body: "## Testing\nRan auth integration suite in staging.\n\n## Risk\nTouches sign-in session lifetime and database schema.\n\n## How to revert\nRevert app deploy first; keep additive column.",
      labels: ["security"],
      author: "carmen",
    },
  };
  loadGitHub(gh, highPr);
  gh.reviews.set(`${SYNTHETIC_REPO}#903`, [
    { login: "sam-reviewer", commitSha: "demo_high_003a", state: "approved", submittedAt: new Date(now.getTime() - 5 * 3_600_000).toISOString(), reason: "LGTM on earlier commit" },
    { login: "priya-lead", commitSha: highPr.headSha, state: "approved", submittedAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(), reason: "Migration looks additive." },
    { login: "claude[bot]", commitSha: highPr.headSha, state: "approved", isBot: true, submittedAt: new Date(now.getTime() - 1 * 3_600_000).toISOString(), reason: "Automated bot check" },
  ]);
  const highId = await noteWorkflowFinished(SYNTHETIC_REPO, highPr.headSha, highPr.pull.number, new Date(now.getTime() - 3 * 3_600_000), { synthetic: true });
  await processRun(highId, deps);
  const showcaseFindings: Finding[] = [
    {
      id: "f_demo_sec_ttl",
      fingerprint: "security_risk:security:src/auth/session.ts:session-ttl-extension",
      pass: "security_risk",
      severity: "security",
      title: "Session lifetime extended from 1 hour to 30 days",
      summary: "Increasing SESSION_TTL_SECONDS 720x widens stolen-cookie exposure without token rotation or revocation checks.",
      where: "src/auth/session.ts:2",
      quote: "const SESSION_TTL_SECONDS = 86400 * 30;",
      quoteVerified: true,
      bugClass: "session-ttl-extension",
      answeredBy: "council",
      decisionId: "dec_demo_council_903",
      costUsd: 0.042,
      roundIntroduced: 1,
      status: "open",
    },
    {
      id: "f_demo_nit_name",
      fingerprint: "bug_severity:nit:db/migrations/0091_session_tokens.sql:index-naming",
      pass: "bug_severity",
      severity: "nit",
      title: "Consider adding a comment documenting refresh_token expiry",
      summary: "Non-blocking documentation note for future maintainers.",
      where: "db/migrations/0091_session_tokens.sql:1",
      quote: "ALTER TABLE sessions ADD COLUMN refresh_token text;",
      quoteVerified: true,
      bugClass: "docs-comment",
      answeredBy: "fast",
      decisionId: "dec_demo_fast_903",
      costUsd: 0.001,
      roundIntroduced: 1,
      status: "open",
    },
  ];
  await db
    .update(runs)
    .set({
      findings: showcaseFindings,
      reviewDepth: "deep",
      councilUsed: true,
    })
    .where(eq(runs.id, highId));
  await finishRun(highId, deps);

  // 4. Reverted PR ready for one-click "Promote to AskWithAI regression suite".
  const revPr = {
    repo: SYNTHETIC_REPO,
    headSha: "demo_rev_004a",
    jobs: ciOk,
    diff: "--- a/src/orders/sync.ts\n+++ b/src/orders/sync.ts\n@@ -1,1 +1,1 @@\n-  for (const u of updates) await apply(u);\n+  await Promise.all(updates.map((u) => apply(u)));\n",
    pull: {
      number: 904,
      title: "Parallelize order inventory sync",
      body: "## Testing\nRan order sync locally.\n\n## Risk\nConcurrent inventory updates.\n\n## How to revert\nRevert commit immediately if duplicate inventory counts appear.",
      labels: [],
      author: "dev",
    },
  };
  loadGitHub(gh, revPr);
  const revId = await noteWorkflowFinished(SYNTHETIC_REPO, revPr.headSha, revPr.pull.number, new Date(now.getTime() - 48 * 3_600_000), { synthetic: true });
  await processRun(revId, deps);
  await db
    .update(runs)
    .set({
      mergedAt: new Date(now.getTime() - 40 * 3_600_000),
      revertedAt: new Date(now.getTime() - 12 * 3_600_000),
    })
    .where(eq(runs.id, revId));

  // 5. Seed a ready AskWithAI learned improvement candidate with a REVIEW.md preview.
  await setLearningCandidate({
    id: "cand_demo_ttl_01",
    repo: SYNTHETIC_REPO,
    title: "Require explicit rotation check when session TTL exceeds 24 hours",
    summary: "AskWithAI's Learning loop analyzed 18 settled pull requests and 2 reverts in acme/shop and proposed a tighter security rubric rule.",
    replayImpact: "Catches 3 of 3 missed session-TTL regressions on replay · 0 new false positives across 24 settled PRs.",
    proposedRule: "- Require token rotation or explicit security-owner sign-off whenever `SESSION_TTL_SECONDS` or cookie `MAX_AGE` exceeds 24 hours.",
    reviewMdDiff:
      "--- a/REVIEW.md\n+++ b/REVIEW.md\n@@ -1,3 +1,4 @@\n # REVIEW.md\n - Always flag session or cookie TTL increases in `src/auth/**` as Security findings.\n+- Require token rotation or explicit security-owner sign-off whenever `SESSION_TTL_SECONDS` or cookie `MAX_AGE` exceeds 24 hours.\n - Always flag removed permission checks or weakened test assertions as blocking.",
    status: "ready",
    createdAt: now.toISOString(),
  });

  await setSetting(seededKey, true);
}

/** Play the next `size` synthetic pull requests through the pipeline: one split, or (by default) every pull request that is not a hard case. */
export async function playBatch(size = 20, deps: PipelineDeps = appDeps(), split?: SyntheticPull["split"]) {
  await ensureDemoShowcase(deps);
  const all = syntheticPulls().filter((p) => (split ? p.split === split : p.split !== "hard"));
  const key = `demo:cursor:${split ?? "all"}`;
  const cursor = await getSetting<number>(key, 0);
  const batch = all.slice(cursor, cursor + size);
  await db.insert(repos).values({ fullName: SYNTHETIC_REPO, createdAt: deps.now(), synthetic: true }).onConflictDoNothing();
  const results: Record<string, number> = {};
  for (const p of batch) {
    loadGitHub(deps.github as FakeGitHub, p.run);
    const id = await noteWorkflowFinished(SYNTHETIC_REPO, p.run.headSha, p.run.pull.number, deps.now(), { synthetic: true });
    const state = await processRun(id, deps);
    results[state] = (results[state] ?? 0) + 1;
  }
  await setSetting(key, cursor + batch.length);
  return { played: batch.length, remaining: all.length - cursor - batch.length, results };
}

/**
 * Demo simulator: marks recent synthetic runs as merged + reverted so the
 * rolling 7-day revert rate exceeds 5% and trips the automatic circuit breaker
 * live on `/quality`.
 */
export async function simulateRevertSpike(deps: PipelineDeps = appDeps()) {
  await ensureDemoShowcase(deps);
  const now = deps.now();
  const recent = await db
    .select()
    .from(runs)
    .where(and(eq(runs.repo, SYNTHETIC_REPO), eq(runs.synthetic, true)))
    .orderBy(desc(runs.firstSeenAt))
    .limit(6);

  let reverted = 0;
  for (let i = 0; i < recent.length; i++) {
    const r = recent[i]!;
    const mergedAt = r.mergedAt ?? new Date(now.getTime() - (i + 1) * 3_600_000);
    const shouldRevert = i < 2;
    await db
      .update(runs)
      .set({
        mergedAt,
        revertedAt: shouldRevert ? now : r.revertedAt,
      })
      .where(eq(runs.id, r.id));
    if (shouldRevert) reverted++;
  }
  const status = await getCircuitBreakerStatus(SYNTHETIC_REPO, { now });
  return { simulatedReverts: reverted, circuitBreaker: status };
}

/** Resets the demo repository's circuit breaker so Low-risk merges can resume 0-human passes. */
export async function resetDemoCircuitBreaker(deps: PipelineDeps = appDeps()) {
  const status = await resetCircuitBreaker(SYNTHETIC_REPO, deps.now());
  return { circuitBreaker: status };
}

/**
 * Report what "really happened" for every decided synthetic run, from the
 * generator's ground truth: the outcome AskWithAI would get from a merge that
 * stayed (safe) or a revert (risky). Marked synthetic; idempotent.
 */
export async function reportDemoOutcomes(deps: PipelineDeps = appDeps()) {
  const client = askwithaiClient(deps.env, deps.fetch);
  if (!client) return { reported: 0, note: "AskWithAI is not configured." };
  const truth = new Map(syntheticPulls().map((p) => [p.run.headSha, p.truth]));
  let reported = 0;
  for (const r of await db.select().from(runs).where(eq(runs.synthetic, true))) {
    const t = truth.get(r.headSha);
    if (!t) continue;
    for (const a of await db.select().from(assessments).where(and(eq(assessments.runId, r.id), isNull(assessments.outcome)))) {
      const label = t[a.concern];
      if (!a.decisionId || !label) continue;
      await client.reportOutcome(a.decisionId, { labels: { merge_risk: label }, key: `pullup:synthetic:${r.id}:${a.concern}`, note: "Synthetic ground truth from PullUp's demo generator." });
      await db.update(assessments).set({ outcome: label, outcomeSource: "synthetic" }).where(and(eq(assessments.runId, r.id), eq(assessments.concern, a.concern)));
      reported++;
    }
  }
  return { reported };
}

/** Clear the demo's runs so it can start again (the demo repository only). */
export async function resetDemo() {
  const ids = (await db.select({ id: runs.id }).from(runs).where(eq(runs.synthetic, true))).map((r) => r.id);
  for (const id of ids) await db.delete(assessments).where(eq(assessments.runId, id));
  await db.delete(runs).where(eq(runs.synthetic, true));
  await db.update(repos).set({ circuitBreakerResetAt: null }).where(and(eq(repos.fullName, SYNTHETIC_REPO), isNotNull(repos.circuitBreakerResetAt)));
  for (const split of ["all", "tune", "holdout", "hard"]) await setSetting(`demo:cursor:${split}`, 0);
  await setSetting("demo:showcase_seeded", false);
  await setSetting("learning:candidate", null);
  await setSetting("learning:regression_cases", []);
  g.__pullupDemoGitHub = undefined;
  return { cleared: ids.length };
}
