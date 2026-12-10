import { randomUUID } from "node:crypto";
import {
  appendEvidence,
  type Assessment,
  canPreservePriorApproval,
  type CheckMode,
  checkRunView,
  ciRunSchema,
  classifyRiskTier,
  CONCERN_LABEL,
  type ConcernCase,
  type Config,
  decideRun,
  deduplicateFindings,
  detectConcerns,
  detectStewardState,
  evaluateApprovals,
  evaluateConvergence,
  type Finding,
  findingFingerprint,
  findHardFailures,
  formatRepoInstructions,
  type HumanApproval,
  isBotCommitAuthor,
  isBotLogin,
  type ParsedCiRun,
  parseConfig,
  parseDiff,
  parsePrEvidence,
  type ReviewPass,
  type RiskClassification,
  verifiedQuotes,
} from "@pullup/engine";
import { collectRun, type GitHubApi, octokitApi, readDefaultBranchInstructions, repoOctokit, sendCheckRun, sendRerun, type SenderDeps } from "@pullup/github";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { assessments, repos, runs } from "@/lib/db/schema";
import { runAgent } from "./agent";
import { askMergeRisk, deciderOf, type ProviderAnswer } from "./decide";
import { askReapprovalNeeded, askwithaiClient, fromDecision, type ReapprovalAnswer, type ReapprovalInput } from "./decide/askwithai";
import { matureOutcomes, reportPersonAnswer } from "./outcomes";
import { getCircuitBreakerStatus } from "./quality";
import { evidenceStore, isStopped, nonceLedger } from "./stores";

/**
 * One commit, start to finish. Read the config and repository instructions
 * (`CLAUDE.md`, `REVIEW.md`) strictly from the default branch, collect CI once
 * the required workflows finished, classify risk tier and convergence round,
 * then:
 *   hard failure → fail (no model call);
 *   over the 3-round convergence cap → escalate to a human (no model call);
 *   no concern → pass automated checks (checking commit-pinned human approvals);
 *   otherwise the agent investigates and assesses each concern, and the
 *   fixed policy turns typed answers, verified findings, and approvals into
 *   pass, fail, or "wait for a person".
 * Every step goes on the tamper-evident record, and the "PullUp" check run is
 * posted through the governed sender.
 */

export const CHECK_NAME = "PullUp";
/** How long to wait for every required workflow before deciding without the missing ones. */
export const COLLECT_WAIT_MS = 60 * 60_000;
const LOCK_MS = 5 * 60_000;

export type Env = Record<string, string | undefined>;

export interface PipelineDeps {
  github: GitHubApi;
  env: Env;
  /** For tests and the demo: AskWithAI's faux server or a local AskWithAI. */
  fetch?: typeof fetch;
  /** Optional override for AskWithAI's semantic re-approval check (used in tests). */
  askReapproval?: (input: ReapprovalInput, opts: { traceId: string; requestId: string; mode: CheckMode }) => Promise<ReapprovalAnswer>;
  now: () => Date;
}

export function liveDeps(): PipelineDeps {
  return { github: octokitApi((repo) => repoOctokit(repo)), env: process.env, now: () => new Date() };
}

export function senderDeps(deps: PipelineDeps): SenderDeps {
  return { api: deps.github, permitKey: deps.env.PULLUP_PERMIT_KEY?.trim() || null, ledger: nonceLedger, evidence: evidenceStore, stopped: isStopped, now: deps.now };
}

const record = (repo: string, runId: string, kind: "collected" | "decided" | "assessed" | "answered" | "outcome", payload: unknown, now: Date) =>
  appendEvidence(evidenceStore, { scope: repo, runId, kind, at: now.toISOString(), payload });

/** A required workflow finished (or was rerun) for this commit: (re)open its run for collection. */
export async function noteWorkflowFinished(repo: string, headSha: string, pull: number | null, now: Date, opts: { synthetic?: boolean } = {}): Promise<string> {
  await db.insert(repos).values({ fullName: repo, createdAt: now, synthetic: opts.synthetic ?? false }).onConflictDoNothing();
  const [row] = await db
    .insert(runs)
    .values({ id: randomUUID(), repo, headSha, pull, state: "collecting", firstSeenAt: now, synthetic: opts.synthetic ?? false })
    .onConflictDoUpdate({ target: [runs.repo, runs.headSha], set: { state: "collecting", error: null } })
    .returning();
  if (pull !== null && row!.pull === null) await db.update(runs).set({ pull }).where(eq(runs.id, row!.id));
  return row!.id;
}

async function claim(runId: string, now: Date): Promise<boolean> {
  const got = await db
    .update(runs)
    .set({ lockedUntil: new Date(now.getTime() + LOCK_MS) })
    .where(and(eq(runs.id, runId), or(isNull(runs.lockedUntil), lt(runs.lockedUntil, now))))
    .returning();
  return got.length === 1;
}

export async function repoMode(repo: string): Promise<CheckMode> {
  const [r] = await db.select().from(repos).where(eq(repos.fullName, repo));
  return r?.checkMode ?? "report_only";
}

function mergeRepoSettings(base: Config, repoRow: typeof repos.$inferSelect | undefined): Config {
  if (!repoRow) return base;
  return {
    ...base,
    reviewDepth: repoRow.reviewDepth ?? base.reviewDepth,
    trustedAuthors: repoRow.trustedAuthors?.length ? repoRow.trustedAuthors : base.trustedAuthors,
    sensitivePaths: {
      ...base.sensitivePaths,
      extraGlobs: [...new Set([...base.sensitivePaths.extraGlobs, ...(repoRow.extraSensitiveGlobs ?? [])])],
    },
    convergence: {
      ...base.convergence,
      maxRounds: repoRow.maxRounds ?? base.convergence.maxRounds,
      diffOnlyAfterRound1: repoRow.diffOnlyAfterRound1 ?? base.convergence.diffOnlyAfterRound1,
    },
    circuitBreaker: {
      ...base.circuitBreaker,
      enabled: repoRow.circuitBreakerEnabled ?? base.circuitBreaker.enabled,
      revertRateThreshold: repoRow.revertRateThreshold ?? base.circuitBreaker.revertRateThreshold,
    },
  };
}

function toRow(runId: string, concern: Assessment["concern"], a: ProviderAnswer, run: ParsedCiRun, now: Date) {
  return {
    runId,
    concern,
    provider: a.provider,
    status: a.status,
    answer: a.answer,
    final: a.final,
    probability: a.probability,
    citations: a.citations,
    verified: verifiedQuotes(a.citations, run),
    synthetic: a.synthetic,
    decisionId: a.decisionId,
    costUsd: a.costUsd,
    answeredBy: a.answeredBy,
    error: a.error,
    inputRequest: a.inputRequest ?? null,
    updatedAt: now,
  };
}

function concernToPass(concern: ConcernCase["concern"]): ReviewPass {
  if (concern === "flaky_retry") return "ci_hygiene";
  if (concern === "sensitive_change") return "security_risk";
  return "bug_severity";
}

function buildFindingsFromAssessments(
  concerns: ConcernCase[],
  rows: Array<ReturnType<typeof toRow>>,
  reviewRound: number,
  mode: CheckMode,
): Finding[] {
  const out: Finding[] = [];
  for (const r of rows) {
    if (r.answer !== "risky" || !r.final) continue;
    if (mode === "enforce" && r.synthetic) continue;
    const c = concerns.find((x) => x.concern === r.concern);
    if (!c) continue;
    const pass = concernToPass(r.concern);
    const severity = r.concern === "sensitive_change" ? "security" : "important";
    const where = r.verified[0]?.source ?? c.evidence[0]?.where ?? "diff";
    const quote = r.verified[0]?.quote ?? r.citations[0]?.quote ?? c.evidence[0]?.text.slice(0, 180) ?? "";
    const title = `${CONCERN_LABEL[r.concern]}: ${c.summary.slice(0, 90)}`;
    const draft = {
      pass,
      severity,
      where,
      bugClass: r.concern,
      title,
    } as const;
    out.push({
      id: `f_${r.runId.slice(0, 8)}_${r.concern}_r${reviewRound}`,
      fingerprint: findingFingerprint(draft),
      pass,
      severity,
      title,
      summary: c.summary,
      where,
      quote,
      quoteVerified: r.verified.length > 0,
      bugClass: r.concern,
      answeredBy: r.answeredBy,
      decisionId: r.decisionId,
      costUsd: r.costUsd,
      roundIntroduced: reviewRound,
      status: "open",
    });
  }
  return out;
}

/**
 * Findings to carry into this round: the newest earlier processed run already
 * carries everything before it, so only its list is needed (older copies would
 * bring back findings resolved since). This run's own findings are merged in by
 * id so a re-check of the same commit keeps a person's fixed or dismissed mark.
 */
function carriedFindings(newestPrior: readonly Finding[], current: readonly Finding[]): Finding[] {
  const byId = new Map<string, Finding>();
  for (const f of [...newestPrior, ...current]) {
    const seen = byId.get(f.id);
    if (!seen || (seen.status === "open" && f.status !== "open")) byId.set(f.id, f);
  }
  return [...byId.values()];
}

/** GitHub permission levels whose reviews count, as in GitHub's own required reviews. */
const APPROVER_PERMISSIONS = ["admin", "maintain", "write"] as const;
/** The Pass and Fail buttons and `/pullup` commands settle a held run: listed reviewers or admins only. */
const ANSWER_PERMISSIONS = ["admin"] as const;

/**
 * Safety invariant #3, in one place: who may fill a human approval slot or
 * answer a held run. Never a bot, never the pull request's author (no
 * approving your own change); otherwise a listed reviewer, or someone whose
 * GitHub permission on the repository is in `permissions`.
 */
export async function reviewerAuthority(
  repo: string,
  login: string,
  opts: { config: Config; author: string | null | undefined; deps: PipelineDeps; permissions: readonly string[] },
): Promise<{ ok: boolean; why: string }> {
  if (isBotLogin(login)) return { ok: false, why: `Bots and automated agents (${login}) cannot act as a human reviewer.` };
  const who = login.trim().toLowerCase();
  if (opts.author && opts.author.trim().toLowerCase() === who) {
    return { ok: false, why: `${login} opened this pull request and cannot approve or pass their own change.` };
  }
  if (opts.config.reviewers.some((r) => r.trim().toLowerCase() === who)) return { ok: true, why: "listed reviewer" };
  const permission = await opts.deps.github.permission(repo, login).catch(() => "none");
  if (opts.permissions.includes(permission)) return { ok: true, why: `${permission} permission` };
  return { ok: false, why: `${login} is not a reviewer of ${repo} and lacks ${opts.permissions.join(" or ")} permission.` };
}

/** The run's config as processRun saw it, or the default branch's when the run was not processed yet. */
async function runConfig(row: typeof runs.$inferSelect, deps: PipelineDeps): Promise<Config | null> {
  if (row.config) return parseConfig(row.config);
  const raw = await deps.github.defaultBranchConfig(row.repo);
  return raw === null ? null : parseConfig(JSON.parse(raw));
}

function mergeApprovals(existing: readonly HumanApproval[], incoming: readonly HumanApproval[]): HumanApproval[] {
  const map = new Map<string, HumanApproval>();
  for (const a of [...existing, ...incoming]) {
    map.set(`${a.login.toLowerCase()}:${a.commitSha}:${a.submittedAt}`, a);
  }
  return [...map.values()].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

/** Process one run if no one else is. Returns the run's state afterwards. */
export async function processRun(runId: string, deps: PipelineDeps): Promise<string> {
  const now = deps.now();
  if (!(await claim(runId, now))) return "busy";
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return "missing";
  try {
    const rawConfig = await deps.github.defaultBranchConfig(row.repo);
    if (rawConfig === null) {
      await db.update(runs).set({ state: "error", error: "No .pullup/config.json on the default branch." }).where(eq(runs.id, runId));
      return "error";
    }
    const [repoRow] = await db.select().from(repos).where(eq(repos.fullName, row.repo));
    const config = mergeRepoSettings(parseConfig(JSON.parse(rawConfig)), repoRow);

    // Safety invariant #1: read CLAUDE.md and REVIEW.md strictly from the default branch.
    const instructions = await readDefaultBranchInstructions(deps.github, row.repo);
    const formattedInstructions = formatRepoInstructions(instructions);
    if (repoRow) {
      await db
        .update(repos)
        .set({ hasClaudeMd: formattedInstructions.hasClaudeMd, hasReviewMd: formattedInstructions.hasReviewMd })
        .where(eq(repos.fullName, row.repo));
    }

    const force = now.getTime() - row.firstSeenAt.getTime() >= COLLECT_WAIT_MS;
    const collected = await collectRun(deps.github, { repo: row.repo, headSha: row.headSha, pull: row.pull, config, force });
    if (collected.state === "waiting") return "collecting";
    const run = ciRunSchema.parse(collected.run);
    const ci = run.jobs.map((j) => ({ workflow: j.workflow, job: j.name, attempts: j.attempts.map((a) => a.conclusion) }));
    await record(row.repo, runId, "collected", { jobs: ci, notes: collected.notes }, now);

    // Determine review round & convergence guardrails from prior runs on this pull request.
    const priorRuns =
      row.pull === null
        ? []
        : (await db.select().from(runs).where(and(eq(runs.repo, row.repo), eq(runs.pull, row.pull))))
            // Only runs first seen before this one: re-checking an old commit must not count newer runs.
            .filter((r) => r.id !== row.id && r.firstSeenAt.getTime() < row.firstSeenAt.getTime())
            .sort((a, b) => b.firstSeenAt.getTime() - a.firstSeenAt.getTime());
    const reviewRound = priorRuns.length + 1;
    const previousReviewedSha = priorRuns[0]?.headSha ?? null;
    let convergence = evaluateConvergence({
      round: reviewRound,
      maxRounds: config.convergence.maxRounds,
      diffOnlyAfterRound1: config.convergence.diffOnlyAfterRound1,
      previousReviewedSha,
    });

    // Convergence guardrail #1: diff-only re-review after round 1 when commit-comparison diff is available.
    let reviewRun = run;
    let incrementalDiff: string | null = null;
    if (previousReviewedSha && deps.github.compareDiff) {
      const incremental = await deps.github.compareDiff(row.repo, previousReviewedSha, row.headSha).catch(() => null);
      if (incremental !== null && incremental.trim().length > 0) {
        incrementalDiff = incremental;
        if (convergence.diffOnly) {
          reviewRun = ciRunSchema.parse({ ...collected.run, diff: incremental });
        }
      }
    }

    // Risk tier always evaluates the full pull request diff so follow-up commits cannot downgrade risk.
    const fullDiffFiles = parseDiff(run.diff);
    const cbStatus = await getCircuitBreakerStatus(row.repo, { now });
    const risk = classifyRiskTier({
      files: fullDiffFiles,
      config,
      author: run.pull?.author,
      circuitBreakerTripped: cbStatus.tripped,
    });
    // Fail closed: a pull request diff that has text but parses to no files
    // still changes something PullUp cannot see, so it needs at least the
    // Medium approval count. Zero is only for an empty diff (no pull request,
    // or a pull request that changes nothing; a failed diff fetch throws).
    const blindDiff = row.pull !== null && run.diff.trim().length > 0 && fullDiffFiles.length === 0;
    const requiredApprovals = blindDiff
      ? Math.max(risk.requiredHumanApprovals, config.riskTiers.mediumApprovals)
      : fullDiffFiles.length === 0
        ? 0
        : risk.requiredHumanApprovals;
    const prEvidence = parsePrEvidence(run.pull?.body);

    const ghReviews =
      row.pull !== null && deps.github.pullReviews ? await deps.github.pullReviews(row.repo, row.pull).catch(() => []) : [];
    const author = run.pull?.author ?? row.author ?? null;
    const allowedReviews: HumanApproval[] = [];
    for (const review of ghReviews) {
      if (review.isBot) continue;
      const ok = await reviewerAuthority(row.repo, review.login, { config, author, deps, permissions: APPROVER_PERMISSIONS });
      if (ok.ok) allowedReviews.push(review);
    }
    const mergedApprovals = mergeApprovals(row.approvals, allowedReviews);

    const hardFailures = findHardFailures(reviewRun, config);
    const concerns = hardFailures.length || convergence.escalatedToHuman ? [] : detectConcerns(reviewRun, config);
    const mode = repoRow?.checkMode ?? "report_only";
    let rerunRequested = false;

    const result = concerns.length
      ? await runAgent(
          {
            run: reviewRun,
            config,
            concerns,
            hardFailures,
            assessExtra: {
              trustedAuthor: risk.trustedAuthor,
              changeSurface: risk.surface,
              riskTier: risk.tier,
              reviewDepth: config.reviewDepth,
              reviewRound,
              circuitBreakerTripped: cbStatus.tripped,
              repoInstructions: formattedInstructions.text || undefined,
            },
            assess: (c, input) => askMergeRisk(input, { traceId: row.headSha, requestId: `pullup:${runId}:${c.concern}`, env: deps.env, fetch: deps.fetch }),
            answerInput: async (decisionId, field, value, expectedVersion) => {
              const client = askwithaiClient(deps.env, deps.fetch);
              if (!client) throw new Error("AskWithAI is not configured");
              return fromDecision(await client.answerInput(decisionId, { field, value, expectedVersion }));
            },
            readFile: async (path) => (await deps.github.readFiles(row.repo, { sha: row.headSha }, [path]))[0]?.text ?? null,
            rerun: row.rerunRequested
              ? undefined
              : async (workflow) => {
                  const ids = collected.rerunnable;
                  for (const id of ids) await sendRerun(senderDeps(deps), runId, { repo: row.repo, workflowRunId: id });
                  rerunRequested = ids.length > 0;
                  return ids.length ? `Rerun requested for ${workflow}.` : "Nothing to rerun.";
                },
          },
          deps.env,
        )
      : null;

    if (rerunRequested) {
      // A new attempt is coming: decide again once it finishes.
      await db.update(runs).set({ rerunRequested: true, state: "collecting", agentSteps: result?.steps ?? [] }).where(eq(runs.id, runId));
      return "collecting";
    }

    await db.delete(assessments).where(eq(assessments.runId, runId));
    const assessmentRows = concerns.map((c) => toRow(runId, c.concern, result!.answers.get(c.concern)!, reviewRun, now));
    for (const aRow of assessmentRows) await db.insert(assessments).values(aRow);

    const answers = [...(result?.answers.values() ?? [])];
    const cost = answers.some((a) => a.costUsd === null && a.provider === "askwithai") ? null : answers.reduce((s, a) => s + (a.costUsd ?? 0), 0);
    const precedentHits = answers.filter((a) => a.answeredBy === "precedent").length;
    const councilUsed =
      config.reviewDepth === "deep" && concerns.length > 0
        ? true
        : answers.some((a) => a.answeredBy === "council");

    // Convergence guardrail #2: suppress duplicate findings already posted or resolved on earlier rounds.
    const newestProcessedPrior = priorRuns.find((r) => r.riskTier !== null);
    const previousFindings = carriedFindings(newestProcessedPrior?.findings ?? [], row.findings);
    const incomingFindings = buildFindingsFromAssessments(concerns, assessmentRows, reviewRound, mode);
    const deduped = config.convergence.deduplicateFindings
      ? deduplicateFindings(previousFindings, incomingFindings)
      : { merged: [...previousFindings, ...incomingFindings], added: incomingFindings, suppressedCount: 0 };

    // Steward awareness & opt-in semantic re-approval preservation for scoped Medium-risk follow-up commits.
    const headCommitByBot = isBotCommitAuthor(run.headCommitAuthor);
    const stewardState = detectStewardState(run.pull?.labels);
    let finalApprovals = mergedApprovals;
    let approvalCarryOver: { preserved: boolean; fromSha: string | null; decisionId: string | null; reason: string } | null = null;

    if (requiredApprovals > 0 && newestProcessedPrior) {
      const currentEval = evaluateApprovals(mergedApprovals, row.headSha, requiredApprovals, { author });
      if (!currentEval.satisfied) {
        const priorCombinedApprovals = mergeApprovals(newestProcessedPrior.approvals, mergedApprovals);
        const incrementalFiles = incrementalDiff ? parseDiff(incrementalDiff) : [];
        const eligibility = canPreservePriorApproval({
          config,
          priorRiskTier: newestProcessedPrior.riskTier,
          currentRiskTier: risk.tier,
          trustedAuthor: risk.trustedAuthor,
          circuitBreakerTripped: cbStatus.tripped,
          incrementalFiles,
          newConcernKinds: concerns.map((c) => c.concern),
          approvals: priorCombinedApprovals,
          priorSha: newestProcessedPrior.headSha,
          currentHeadSha: row.headSha,
          author,
        });
        if (eligibility.eligible && incrementalDiff) {
          const reapprovalInput: ReapprovalInput = {
            repository: row.repo,
            headSha: row.headSha,
            priorApprovedSha: eligibility.priorApprovedSha,
            reviewerComments: eligibility.priorApprovals
              .map((a) => (a.reason ? `${a.login}: ${a.reason}` : ""))
              .filter(Boolean),
            incrementalDiff,
            pushedByBot: headCommitByBot,
            riskTier: "medium",
            blastRadius: risk.blastRadius,
          };
          const reapprovalOpts = {
            traceId: row.headSha,
            requestId: `pullup:${runId}:reapproval_needed`,
            mode,
          };
          const check = deps.askReapproval
            ? await deps.askReapproval(reapprovalInput, reapprovalOpts)
            : await askReapprovalNeeded(reapprovalInput, { ...reapprovalOpts, env: deps.env, fetch: deps.fetch });
          approvalCarryOver = {
            preserved: check.preserve,
            fromSha: eligibility.priorApprovedSha,
            decisionId: check.decisionId,
            reason: check.reason,
          };
          if (check.preserve) {
            const carried: HumanApproval[] = eligibility.priorApprovals.map((a) => ({
              ...a,
              commitSha: row.headSha,
              submittedAt: now.toISOString(),
              carriedOverFrom: eligibility.priorApprovedSha,
              carriedOverDecisionId: check.decisionId,
            }));
            finalApprovals = mergeApprovals(mergedApprovals, carried);
          }
        }
      }
    }

    convergence = {
      ...convergence,
      precedentHits,
      suppressedDuplicates: deduped.suppressedCount,
    };

    const runNotes = [...collected.notes, ...(result?.error ? [`The agent stopped early: ${result.error}`] : [])];
    if (stewardState.working) {
      runNotes.push("PR Steward is currently working on this pull request.");
    }
    if (headCommitByBot && risk.tier === "high" && risk.touchedSensitiveCategories.some((c) => c === "CI configuration" || c === "Agent and review policy")) {
      runNotes.push("A bot or PR Steward commit touched CI or agent policy files; High-risk human approvals are required.");
    }
    if (approvalCarryOver?.preserved && approvalCarryOver.fromSha) {
      runNotes.push(`Carried over prior human approval from ${approvalCarryOver.fromSha.slice(0, 7)} (${approvalCarryOver.reason})`);
    }
    if (blindDiff && requiredApprovals > risk.requiredHumanApprovals) {
      runNotes.push(`The pull request diff was empty or could not be read, so at least ${requiredApprovals} human approval${requiredApprovals === 1 ? " is" : "s are"} required.`);
    }
    if (cbStatus.tripped && risk.circuitBreakerApplied) {
      runNotes.push(cbStatus.reason ?? "Circuit breaker active: Low-risk merges require 1 human approval.");
    }

    await record(
      row.repo,
      runId,
      "assessed",
      {
        hardFailures,
        concerns: concerns.map((c) => c.concern),
        harness: result?.harness ?? null,
        riskTier: risk.tier,
        reviewRound,
        precedentHits,
        councilUsed,
        headCommitByBot,
        stewardState,
        approvalCarryOver,
        answers: answers.map((a) => ({ provider: a.provider, status: a.status, answer: a.answer, decisionId: a.decisionId, synthetic: a.synthetic, answeredBy: a.answeredBy })),
      },
      deps.now(),
    );

    await db
      .update(runs)
      .set({
        title: run.pull?.title ?? "",
        author: run.pull?.author ?? "",
        checkMode: mode,
        riskTier: risk.tier,
        riskSummary: risk.reason,
        changeSurface: risk.surface,
        requiredApprovals,
        approvals: finalApprovals,
        findings: deduped.merged,
        reviewRound,
        convergence,
        prEvidence,
        reviewDepth: config.reviewDepth,
        repoInstructions: {
          hasClaudeMd: formattedInstructions.hasClaudeMd,
          hasReviewMd: formattedInstructions.hasReviewMd,
          sourceRef: instructions.sourceRef,
        },
        precedentHits,
        councilUsed,
        decider: concerns.length ? deciderOf(deps.env) : null,
        harness: result?.harness ?? null,
        hardFailures,
        concerns,
        agentSteps: result?.steps.map((s) => ({ tool: s.tool, summary: s.summary, at: s.at })) ?? [],
        ci,
        config,
        notes: runNotes,
        costUsd: cost,
        synthetic: row.synthetic || answers.some((a) => a.synthetic),
        error: null,
      })
      .where(eq(runs.id, runId));
    return await decideAndPost(runId, deps);
  } catch (err) {
    await db.update(runs).set({ state: "error", error: (err as Error).message }).where(eq(runs.id, runId));
    return "error";
  } finally {
    await db.update(runs).set({ lockedUntil: null }).where(eq(runs.id, runId));
  }
}

export async function loadAssessments(runId: string): Promise<Assessment[]> {
  const rows = await db.select().from(assessments).where(eq(assessments.runId, runId));
  return rows.map((r) => ({ concern: r.concern, provider: r.provider, status: r.status, answer: r.answer, final: r.final, probability: r.probability, citations: r.citations, verified: r.verified, synthetic: r.synthetic, decisionId: r.decisionId, costUsd: r.costUsd, answeredBy: r.answeredBy, error: r.error }));
}

function buildRiskFromRow(row: typeof runs.$inferSelect): RiskClassification | undefined {
  if (!row.riskTier) return undefined;
  return {
    tier: row.riskTier,
    surface: row.changeSurface ?? "product",
    requiredHumanApprovals: row.requiredApprovals,
    baseRequiredApprovals: row.requiredApprovals,
    trustedAuthor: row.riskTier === "low",
    blastRadius: 0,
    touchedSensitiveCategories: [],
    circuitBreakerApplied: row.notes.some((n) => n.toLowerCase().includes("circuit breaker")),
    reason: row.riskSummary ?? `${row.riskTier} risk`,
  };
}

/**
 * Apply the fixed policy to the run's assessments, findings, convergence state,
 * and commit-pinned human approvals, then post the check run.
 */
export async function finishRun(runId: string, deps: PipelineDeps): Promise<string> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return "missing";
  // Only a run processRun already decided can be decided again. A run still
  // collecting has default values (no risk tier, 0 required approvals), and
  // deciding it would post a passing check and stop it from ever being collected.
  if (!row.riskTier || (row.state !== "waiting" && row.state !== "decided")) return row.state;
  return decideAndPost(runId, deps);
}

async function decideAndPost(runId: string, deps: PipelineDeps): Promise<string> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return "missing";
  const list = await loadAssessments(runId);
  const risk = buildRiskFromRow(row);
  const approvals =
    row.requiredApprovals > 0 || row.approvals.length > 0
      ? evaluateApprovals(row.approvals, row.headSha, row.requiredApprovals, { author: row.author || null })
      : undefined;
  const decision = decideRun(row.hardFailures, list, row.checkMode, {
    risk,
    approvals,
    findings: row.findings.length ? row.findings : undefined,
    convergence: row.convergence ?? undefined,
  });
  const view = checkRunView(decision, list, row.checkMode, row.notes);
  const waiting = row.checkMode === "enforce" && decision.result === "waiting";
  const sent = await sendCheckRun(senderDeps(deps), runId, {
    repo: row.repo,
    headSha: row.headSha,
    name: CHECK_NAME,
    ...view,
    ...(waiting
      ? {
          actions: [
            { label: "Pass", identifier: "pass", description: "Pass this run (reviewers or admins)" },
            { label: "Fail", identifier: "fail", description: "Fail this run (reviewers or admins)" },
          ],
        }
      : {}),
    detailsUrl: deps.env.PULLUP_URL ? `${deps.env.PULLUP_URL.replace(/\/+$/, "")}/runs/${runId}` : undefined,
  });
  await record(row.repo, runId, "decided", { result: decision.result, reason: decision.reason, concerns: decision.concerns }, deps.now());
  const state = decision.result === "waiting" ? "waiting" : "decided";
  await db.update(runs).set({ state, result: decision.result, reason: decision.reason, checkRun: sent, decidedAt: deps.now() }).where(eq(runs.id, runId));
  return state;
}

/**
 * Records a commit-pinned human approval (from GitHub webhook or Reviews UI).
 * Safety invariant #3: bots and coding agents are always rejected.
 */
export async function recordHumanApproval(
  runId: string,
  approval: HumanApproval,
  deps: PipelineDeps,
  opts: {
    /**
     * "github" (the default): a GitHub review, checked against the repository's
     * reviewers and permissions. "app": a signed-in PullUp user, whose session is
     * the authority; their login must be the stable `app:<user id>`.
     */
    source?: "github" | "app";
    /** The pull request's author when the caller knows it (the webhook does). */
    author?: string | null;
  } = {},
): Promise<{ accepted: boolean; why: string }> {
  if (approval.isBot || isBotLogin(approval.login) || isBotLogin(approval.name)) {
    return { accepted: false, why: `Bots and automated agents (${approval.name ?? approval.login}) cannot satisfy a human approval slot.` };
  }
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return { accepted: false, why: "No such run." };
  const author = opts.author || row.author || null;
  if ((opts.source ?? "github") === "app") {
    if (!approval.login.startsWith("app:")) return { accepted: false, why: "In-app approvals must use the signed-in user's id." };
  } else {
    const config = await runConfig(row, deps);
    if (!config) return { accepted: false, why: "No .pullup/config.json on the default branch." };
    const ok = await reviewerAuthority(row.repo, approval.login, { config, author, deps, permissions: APPROVER_PERMISSIONS });
    if (!ok.ok) return { accepted: false, why: ok.why };
  }
  const merged = mergeApprovals(row.approvals, [approval]);
  await db.update(runs).set({ approvals: merged }).where(eq(runs.id, runId));
  await record(row.repo, row.id, "answered", { kind: "human_approval", ...approval }, deps.now());
  // A run still collecting only stores the approval; processRun applies it when it decides.
  if (row.state === "waiting" || row.state === "decided") await finishRun(row.id, deps);
  return { accepted: true, why: `Recorded ${approval.state} from ${approval.login} on commit ${approval.commitSha.slice(0, 7)}.` };
}

/**
 * Marks a blocking finding as fixed or dismissed (with a written reason), then
 * re-evaluates the run's check status.
 */
export async function resolveFinding(
  runId: string,
  findingId: string,
  resolution: "fixed" | "dismissed",
  login: string,
  reason: string,
  deps: PipelineDeps,
): Promise<{ ok: boolean; message: string }> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return { ok: false, message: "Run not found." };
  const idx = row.findings.findIndex((f) => f.id === findingId);
  if (idx === -1) return { ok: false, message: "Finding not found." };
  if (resolution === "dismissed" && !reason.trim()) {
    return { ok: false, message: "Please provide a short reason when dismissing a blocking finding." };
  }
  const now = deps.now();
  const updated = row.findings.map((f) =>
    f.id === findingId
      ? { ...f, status: resolution, resolvedBy: login, resolvedReason: reason.trim() || null, resolvedAt: now.toISOString() }
      : f,
  );
  await db.update(runs).set({ findings: updated }).where(eq(runs.id, runId));
  await record(row.repo, runId, "answered", { kind: "finding_resolved", findingId, resolution, by: login, reason }, now);
  await finishRun(runId, deps);
  return { ok: true, message: `Marked finding ${resolution}.` };
}

/**
 * Waiting runs: read each open AskWithAI decision again (a person may have
 * answered in AskWithAI, or a deadline passed), and settle the run when
 * something changed.
 */
export async function refreshWaiting(deps: PipelineDeps): Promise<number> {
  const client = askwithaiClient(deps.env, deps.fetch);
  if (!client) return 0;
  let changed = 0;
  for (const row of await db.select().from(runs).where(eq(runs.state, "waiting"))) {
    let touched = false;
    for (const a of await db.select().from(assessments).where(and(eq(assessments.runId, row.id), eq(assessments.final, false)))) {
      if (!a.decisionId) continue;
      const fresh = fromDecision(await client.getDecision(a.decisionId));
      if (fresh.status === a.status && fresh.answer === a.answer && fresh.final === a.final) continue;
      const run = ciRunSchema.parse({ repo: row.repo, headSha: row.headSha, jobs: [], diff: "" });
      // Keep the quotes PullUp checked when it decided; a person's answer needs none.
      const updated = { ...toRow(row.id, a.concern, fresh, run, deps.now()), verified: fresh.answer === a.answer ? a.verified : [] };
      await db.update(assessments).set(updated).where(and(eq(assessments.runId, row.id), eq(assessments.concern, a.concern)));
      touched = true;
    }
    if (touched) {
      await finishRun(row.id, deps);
      changed++;
    }
  }
  return changed;
}

export type PersonAnswer = "pass" | "fail";

/** `/pullup pass <reason>` or `/pullup fail <reason>` in a pull request comment. */
export function parsePullupCommand(body: string): { value: PersonAnswer; reason: string } | null {
  const m = /^\s*\/pullup\s+(pass|fail)\b[ \t]*(.*)/i.exec(body);
  return m ? { value: m[1]!.toLowerCase() as PersonAnswer, reason: m[2]!.trim() } : null;
}

export async function latestRunForPull(repo: string, pull: number) {
  const [row] = (await db.select().from(runs).where(and(eq(runs.repo, repo), eq(runs.pull, pull)))).sort((a, b) => b.firstSeenAt.getTime() - a.firstSeenAt.getTime());
  return row ?? null;
}

/**
 * A Pass or Fail button on the check, or a `/pullup` comment, from GitHub
 * user `login`. Only the repository's listed reviewers or its admins count,
 * and never the pull request's author.
 * Each open AskWithAI review on the run is settled with the person's label
 * (fail means risky, pass means safe); assessments without an AskWithAI
 * review (a baseline provider, a failed call) take the answer directly.
 */
export async function answerFromGithub(runId: string, login: string, value: PersonAnswer, reason: string, via: string, deps: PipelineDeps): Promise<{ accepted: boolean; why: string }> {
  if (isBotLogin(login)) return { accepted: false, why: `Bots (${login}) cannot answer a human review.` };
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return { accepted: false, why: "No such run." };
  if (row.state !== "waiting") return { accepted: false, why: "This run is not waiting for a person." };
  const config = parseConfig(row.config ?? { requiredWorkflows: ["ci"] }) as Config;
  const allowed = await reviewerAuthority(row.repo, login, { config, author: row.author || null, deps, permissions: ANSWER_PERMISSIONS });
  if (!allowed.ok) return { accepted: false, why: allowed.why };
  const label = value === "fail" ? "risky" : "safe";
  const client = askwithaiClient(deps.env, deps.fetch);
  const pending = client ? (await client.listReviews("pending")).data : [];
  const now = deps.now();
  let answeredDirectly = false;
  for (const a of await db.select().from(assessments).where(and(eq(assessments.runId, row.id), eq(assessments.final, false)))) {
    const review = a.decisionId ? pending.find((r) => r.decisionId === a.decisionId && r.requestKind !== "input") : undefined;
    if (client && review) {
      await client.settleReview(review.id, { decision: label, reason: `${reason || "No reason given"} (GitHub ${via} by ${login})`, expectedVersion: review.version });
      const fresh = fromDecision(await client.getDecision(a.decisionId!));
      await db.update(assessments).set({ status: fresh.status, answer: fresh.answer, final: fresh.final, answeredBy: `person:${login}`, synthetic: false, verified: [], updatedAt: now }).where(and(eq(assessments.runId, row.id), eq(assessments.concern, a.concern)));
    } else {
      await db.update(assessments).set({ status: "decided", answer: label, final: true, answeredBy: `person:${login}`, synthetic: false, error: null, verified: [], updatedAt: now }).where(and(eq(assessments.runId, row.id), eq(assessments.concern, a.concern)));
      answeredDirectly = true;
    }
  }
  if (value === "pass" && row.requiredApprovals > 0) {
    const nextApprovals = mergeApprovals(row.approvals, [
      { login, commitSha: row.headSha, state: "approved", isBot: false, submittedAt: now.toISOString(), reason: reason || null },
    ]);
    await db.update(runs).set({ approvals: nextApprovals }).where(eq(runs.id, row.id));
  }
  // Answers AskWithAI did not see as a review still teach it: report them as outcomes.
  if (answeredDirectly) await reportPersonAnswer(deps, row.id, label);
  await record(row.repo, row.id, "answered", { by: login, via, value, reason }, now);
  await finishRun(row.id, deps);
  return { accepted: true, why: `Recorded ${value} from ${login}.` };
}

/** The worker's minute: runs still collecting, then waiting runs whose decisions may have moved, then outcomes that are due. */
export async function processOpenRuns(deps: PipelineDeps): Promise<number> {
  const open = await db.select({ id: runs.id }).from(runs).where(eq(runs.state, "collecting"));
  for (const r of open) await processRun(r.id, deps);
  await refreshWaiting(deps).catch((e: Error) => console.error("pullup: refreshing waiting runs:", e.message));
  await matureOutcomes(deps).catch((e: Error) => console.error("pullup: reporting outcomes:", e.message));
  return open.length;
}
