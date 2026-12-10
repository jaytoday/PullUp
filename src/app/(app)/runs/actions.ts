"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { runs, type RunWalkthrough } from "@/lib/db/schema";
import { appDeps } from "@/server/demo";
import { promoteRunToRegressionSuite } from "@/server/learning";
import { recordHumanApproval, resolveFinding } from "@/server/pipeline";
import { generateRunWalkthrough } from "@/server/walkthrough";

/**
 * The signed-in reviewer. `login` is keyed by the stable user id so renaming
 * yourself cannot fill a second approval slot; `name` is for showing only.
 */
async function requireReviewer(): Promise<{ login: string; name: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("Sign in first.");
  const name = session.user.name?.trim() || session.user.email.split("@")[0] || "reviewer";
  return { login: `app:${session.user.id}`, name };
}

/** Record a commit-pinned human approval or request-changes decision from the UI. */
export async function submitHumanReview(
  runId: string,
  state: "approved" | "changes_requested",
  reason?: string,
): Promise<{ accepted: boolean; why: string }> {
  if (state !== "approved" && state !== "changes_requested") return { accepted: false, why: "Unknown review state." };
  const { login, name } = await requireReviewer();
  const [row] = await db.select({ headSha: runs.headSha }).from(runs).where(eq(runs.id, runId));
  if (!row) return { accepted: false, why: "Run not found." };
  const deps = appDeps();
  const res = await recordHumanApproval(
    runId,
    {
      login,
      name,
      commitSha: row.headSha,
      state,
      isBot: false,
      submittedAt: deps.now().toISOString(),
      reason: (typeof reason === "string" && reason.trim()) || null,
    },
    deps,
    { source: "app" },
  );
  revalidatePath("/runs");
  revalidatePath(`/runs/${runId}`);
  revalidatePath("/reviews");
  revalidatePath("/quality");
  return res;
}

/** Mark a blocking finding as fixed or dismissed (with a written reason). */
export async function resolveRunFinding(
  runId: string,
  findingId: string,
  resolution: "fixed" | "dismissed",
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  if ((resolution !== "fixed" && resolution !== "dismissed") || typeof reason !== "string") return { ok: false, message: "Invalid input." };
  const { name } = await requireReviewer();
  const res = await resolveFinding(runId, findingId, resolution, name, reason, appDeps());
  revalidatePath("/runs");
  revalidatePath(`/runs/${runId}`);
  revalidatePath("/reviews");
  revalidatePath("/quality");
  return res;
}

/** Generate (or return cached) plain-language "Explain this slice" walkthrough for a run. */
export async function explainRunSlice(runId: string): Promise<RunWalkthrough | null> {
  await requireReviewer();
  const walkthrough = await generateRunWalkthrough(runId, appDeps());
  revalidatePath(`/runs/${runId}`);
  return walkthrough;
}

/** Promote a reverted pull request into AskWithAI's permanent regression test suite. */
export async function promoteRunToRegression(runId: string): Promise<{ promoted: boolean; message: string }> {
  await requireReviewer();
  const res = await promoteRunToRegressionSuite(runId, appDeps());
  revalidatePath("/runs");
  revalidatePath(`/runs/${runId}`);
  revalidatePath("/quality");
  return { promoted: res.promoted, message: res.message };
}
