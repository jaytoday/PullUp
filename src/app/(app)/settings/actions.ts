"use server";

import { type CheckMode } from "@pullup/engine";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { applyRepoSettingsPatch, repoNameSchema, type RepoSettingsPatch } from "@/server/repo-settings";

async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("Sign in first.");
  return session;
}

export type { RepoSettingsPatch };

/** Switch a repository between Report only and Enforce. Signed-in users only. */
export async function setCheckMode(repo: string, mode: CheckMode) {
  await requireSession();
  const cleanRepo = repoNameSchema.parse(repo);
  if (mode !== "report_only" && mode !== "enforce") throw new Error("Unknown mode.");
  await db.update(repos).set({ checkMode: mode }).where(eq(repos.fullName, cleanRepo));
  revalidatePath("/settings");
  revalidatePath("/quality");
}

/** Update repository policy, review depth, trusted authors, or Advanced guardrails. */
export async function updateRepoSettings(
  repo: string,
  patch: RepoSettingsPatch,
): Promise<{ ok: boolean; ignoredBots: string[] }> {
  await requireSession();
  const res = await applyRepoSettingsPatch(repo, patch);
  revalidatePath("/settings");
  revalidatePath("/quality");
  return { ok: res.ok, ignoredBots: res.ignoredBots };
}
