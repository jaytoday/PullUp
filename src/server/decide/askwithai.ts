import type { AssessInput } from "@pullup/engine";
import { AskWithAI, createDecision, type Decision, DecisionNotReadyError } from "@askwithai/sdk";
import { z } from "zod";
import { type DecideOptions, failed, type ProviderAnswer } from "./types";

/**
 * Stage 2 onward: the SDK, with typed answers, traces, person reviews,
 * input requests and outcomes. Serving modes (parity, shadow, active) are
 * switched in AskWithAI, not here.
 */

export function askwithaiClient(env: Record<string, string | undefined> = process.env, fetchImpl?: typeof fetch): AskWithAI | null {
  const apiKey = env.ASKWITHAI_API_KEY?.trim();
  return apiKey ? new AskWithAI({ apiKey, baseUrl: env.ASKWITHAI_URL?.trim() || undefined, ...(fetchImpl ? { fetch: fetchImpl } : {}) }) : null;
}

export const runtimeRef = (env: Record<string, string | undefined> = process.env) => env.PULLUP_RUNTIME?.trim() ?? "";

const schema = z.object({ merge_risk: z.enum(["risky", "safe"]) });

/** A decision record as PullUp's assessment. */
export function fromDecision(d: Decision): ProviderAnswer {
  const q = d.decisions.merge_risk;
  const answer = (q?.answer ?? d.provisionalDecision?.merge_risk?.label ?? null) as "risky" | "safe" | null;
  const receipt = (d.receipt as { questions?: Record<string, { citations?: Array<{ quote: string; source?: string }> }> }).questions?.merge_risk;
  const input = d.inputRequests?.[0];
  return {
    provider: "askwithai",
    status: d.status === "running" ? "pending_review" : d.status,
    answer,
    final: d.status === "decided" && !!q?.final,
    probability: q?.probability ?? null,
    citations: receipt?.citations ?? [],
    synthetic: d.synthetic,
    decisionId: d.id,
    costUsd: d.costUsd,
    answeredBy: q?.answeredBy ?? null,
    error: d.status === "failed" ? "the decision failed" : null,
    inputRequest: input ? { field: input.field, question: input.question, expectedVersion: input.expectedVersion } : null,
  };
}

export async function askAskWithAI(input: AssessInput, o: DecideOptions): Promise<ProviderAnswer> {
  const env = o.env ?? process.env;
  const client = askwithaiClient(env, o.fetch);
  const runtime = runtimeRef(env);
  if (!client || !runtime) return failed("askwithai", "ASKWITHAI_API_KEY and PULLUP_RUNTIME are not set");
  // Big sensitive changes, High-risk changes, or Deep review depth always get deeper verification.
  const decide = createDecision<z.infer<typeof schema>, AssessInput>(client, {
    runtime,
    schema,
    escalateIf: (c) => c.blastRadius > 200 || c.reviewDepth === "deep" || c.riskTier === "high",
  });
  try {
    const r = await decide(input, { traceId: o.traceId, requestId: o.requestId, idempotencyKey: o.requestId, waitForMs: Number(env.PULLUP_DECIDE_WAIT_MS ?? 5000) });
    return r.decision ? fromDecision(r.decision) : failed("askwithai", "no decision record");
  } catch (e) {
    if (e instanceof DecisionNotReadyError) return fromDecision(e.decision);
    return failed("askwithai", (e as Error).message);
  }
}

export interface ReapprovalInput {
  repository: string;
  headSha: string;
  priorApprovedSha: string;
  reviewerComments: string[];
  incrementalDiff: string;
  pushedByBot: boolean;
  riskTier: "medium";
  blastRadius: number;
}

export interface ReapprovalAnswer {
  preserve: boolean;
  decisionId: string | null;
  answeredBy: string | null;
  synthetic: boolean;
  reason: string;
}

const reapprovalSchema = z.object({
  reapproval_needed: z.enum(["require_reapproval", "preserve_approval"]),
});

/**
 * Ask AskWithAI whether a scoped follow-up commit (for example from PR Steward)
 * stays strictly within prior reviewer comments and can carry over an existing
 * Medium-risk human approval. Always fails closed to `preserve: false` on any
 * error, pending review, non-final answer, or synthetic answer in Enforce mode.
 */
export async function askReapprovalNeeded(
  input: ReapprovalInput,
  o: DecideOptions & { mode: "report_only" | "enforce" },
): Promise<ReapprovalAnswer> {
  const env = o.env ?? process.env;
  const client = askwithaiClient(env, o.fetch);
  const runtime = runtimeRef(env);
  if (!client || !runtime) {
    return {
      preserve: false,
      decisionId: null,
      answeredBy: null,
      synthetic: false,
      reason: "AskWithAI is not configured for semantic re-approval checks.",
    };
  }
  const decide = createDecision<z.infer<typeof reapprovalSchema>, Record<string, unknown>>(client, {
    runtime,
    schema: reapprovalSchema,
  });
  const payload = {
    concern: "sensitive_change",
    repository: input.repository,
    headSha: input.headSha,
    title: `Scoped follow-up after approval on ${input.priorApprovedSha.slice(0, 7)}`,
    body: [
      `Prior approved commit: ${input.priorApprovedSha}`,
      `Pushed by bot/steward: ${input.pushedByBot ? "yes" : "no"}`,
      ...(input.reviewerComments.length ? [`Reviewer comments:\n${input.reviewerComments.join("\n---\n")}`] : []),
    ].join("\n\n"),
    evidence: [
      {
        source: "diff",
        where: `${input.priorApprovedSha.slice(0, 7)}...${input.headSha.slice(0, 7)}`,
        text: input.incrementalDiff.slice(0, 4000),
      },
    ],
    blastRadius: input.blastRadius,
    trustedAuthor: true,
    changeSurface: "product",
    riskTier: input.riskTier,
    reviewDepth: "standard",
    reviewRound: 2,
    circuitBreakerTripped: false,
  };
  try {
    const r = await decide(payload, {
      traceId: o.traceId,
      requestId: o.requestId,
      idempotencyKey: o.requestId,
      waitForMs: Number(env.PULLUP_DECIDE_WAIT_MS ?? 5000),
    });
    const d = r.decision;
    const q = d?.decisions.reapproval_needed;
    const final = d?.status === "decided" && !!q?.final;
    const synthetic = !!d?.synthetic;
    if (!d || !final || (o.mode === "enforce" && synthetic)) {
      return {
        preserve: false,
        decisionId: d?.id ?? null,
        answeredBy: q?.answeredBy ?? null,
        synthetic,
        reason: "Re-approval check was not final or was simulated; requiring fresh human approval.",
      };
    }
    const preserve = q?.answer === "preserve_approval";
    return {
      preserve,
      decisionId: d.id,
      answeredBy: q?.answeredBy ?? null,
      synthetic,
      reason: preserve
        ? `AskWithAI confirmed the follow-up commit stayed within scope (${q?.answeredBy ?? "askwithai"}).`
        : "AskWithAI requested fresh human re-approval for this follow-up commit.",
    };
  } catch (e) {
    return {
      preserve: false,
      decisionId: null,
      answeredBy: null,
      synthetic: false,
      reason: `Re-approval check failed (${(e as Error).message}); requiring fresh human approval.`,
    };
  }
}
