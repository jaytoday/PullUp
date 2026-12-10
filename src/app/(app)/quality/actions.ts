"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { updateLearningCandidateStatus, type LearningCandidate } from "@/server/learning";
import { resolveFollowUpSignal } from "@/server/outcomes";
import { liveDeps } from "@/server/pipeline";
import { resetCircuitBreaker } from "@/server/quality";

async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("Sign in first.");
  return session;
}

// Server actions accept any JSON from the browser, so inputs are checked at runtime.
const repoName = z.string().trim().min(1).max(200);

/** Toggle the automatic revert-spike circuit breaker for a repository. */
export async function toggleCircuitBreaker(repo: string, enabled: boolean): Promise<{ ok: boolean }> {
  await requireSession();
  repo = repoName.parse(repo);
  enabled = z.boolean().parse(enabled);
  await db.update(repos).set({ circuitBreakerEnabled: Boolean(enabled) }).where(eq(repos.fullName, repo));
  revalidatePath("/quality");
  revalidatePath("/settings");
  return { ok: true };
}

/** Reset a tripped circuit breaker once 7-day reverts or drift stabilize. */
export async function resetRepoCircuitBreaker(repo: string): Promise<{ ok: boolean }> {
  await requireSession();
  await resetCircuitBreaker(repoName.parse(repo));
  revalidatePath("/quality");
  revalidatePath("/runs");
  return { ok: true };
}

/** Promote or dismiss an AskWithAI learned candidate (optionally mirroring into REVIEW.md). */
export async function actOnLearningCandidate(
  candidateId: string,
  action: "promote" | "dismiss",
  mirrorToReviewMd = false,
): Promise<LearningCandidate | null> {
  await requireSession();
  candidateId = z.string().min(1).max(200).parse(candidateId);
  action = z.enum(["promote", "dismiss"]).parse(action);
  mirrorToReviewMd = z.boolean().parse(mirrorToReviewMd);
  const updated = await updateLearningCandidateStatus(candidateId, action, { mirrorToReviewMd });
  revalidatePath("/quality");
  return updated;
}

/** Confirm or dismiss an auto-detected medium-confidence follow-up fix commit. */
export async function actOnFollowUpSignal(
  signalId: string,
  action: "confirm" | "dismiss",
): Promise<{ ok: boolean; message: string; reportedDecisions: number }> {
  await requireSession();
  signalId = z.string().min(1).max(200).parse(signalId);
  action = z.enum(["confirm", "dismiss"]).parse(action);
  const res = await resolveFollowUpSignal(signalId, action, liveDeps());
  revalidatePath("/quality");
  revalidatePath("/runs");
  return res;
}
