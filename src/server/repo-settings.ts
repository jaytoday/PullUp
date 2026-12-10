import { CHECK_MODES, isBotLogin, REVIEW_DEPTHS, type CheckMode, type ReviewDepth } from "@pullup/engine";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";

export const repoNameSchema = z.string().trim().min(1).max(200);

/**
 * Shared validation for repository settings updates from both the Settings web
 * form and the authenticated `/api/v1/repos/[owner]/[repo]/settings` endpoint.
 */
export const settingsPatchSchema = z
  .object({
    checkMode: z.enum(CHECK_MODES),
    reviewDepth: z.enum(REVIEW_DEPTHS),
    trustedAuthors: z.array(z.string().max(100)).max(200),
    maxRounds: z.number().finite(),
    diffOnlyAfterRound1: z.boolean(),
    circuitBreakerEnabled: z.boolean(),
    revertRateThreshold: z.number().finite(),
    extraSensitiveGlobs: z.array(z.string().max(300)).max(200),
  })
  .partial()
  .strict();

export type RepoSettingsPatch = z.infer<typeof settingsPatchSchema>;

export async function applyRepoSettingsPatch(
  rawRepo: string,
  rawPatch: RepoSettingsPatch,
  opts: { upsertIfMissing?: boolean } = {},
): Promise<{ ok: boolean; ignoredBots: string[]; repo: typeof repos.$inferSelect | null }> {
  const repo = repoNameSchema.parse(rawRepo);
  const parsed = settingsPatchSchema.safeParse(rawPatch);
  if (!parsed.success) {
    throw new Error(`Invalid settings: ${parsed.error.issues[0]?.message ?? "bad input"}`);
  }
  const patch = parsed.data;
  const updates: Partial<typeof repos.$inferInsert> = {};
  const ignoredBots: string[] = [];

  if (patch.checkMode !== undefined) {
    updates.checkMode = patch.checkMode as CheckMode;
  }
  if (patch.reviewDepth !== undefined) {
    updates.reviewDepth = patch.reviewDepth as ReviewDepth;
  }
  if (patch.trustedAuthors !== undefined) {
    const clean: string[] = [];
    for (const raw of patch.trustedAuthors) {
      const login = raw.trim().replace(/^@/, "");
      if (!login) continue;
      if (isBotLogin(login)) {
        ignoredBots.push(login);
        continue;
      }
      if (!clean.includes(login)) clean.push(login);
    }
    updates.trustedAuthors = clean;
  }
  if (patch.maxRounds !== undefined) {
    updates.maxRounds = Math.min(10, Math.max(1, Math.round(patch.maxRounds)));
  }
  if (patch.diffOnlyAfterRound1 !== undefined) {
    updates.diffOnlyAfterRound1 = Boolean(patch.diffOnlyAfterRound1);
  }
  if (patch.circuitBreakerEnabled !== undefined) {
    updates.circuitBreakerEnabled = Boolean(patch.circuitBreakerEnabled);
  }
  if (patch.revertRateThreshold !== undefined) {
    updates.revertRateThreshold = Math.min(0.5, Math.max(0.01, Number(patch.revertRateThreshold)));
  }
  if (patch.extraSensitiveGlobs !== undefined) {
    updates.extraSensitiveGlobs = [...new Set(patch.extraSensitiveGlobs.map((g) => g.trim()).filter(Boolean))];
  }

  const [existing] = await db.select().from(repos).where(eq(repos.fullName, repo));
  if (!existing && opts.upsertIfMissing) {
    await db.insert(repos).values({
      fullName: repo,
      ...updates,
      createdAt: new Date(),
    });
  } else if (existing && Object.keys(updates).length > 0) {
    await db.update(repos).set(updates).where(eq(repos.fullName, repo));
  }

  const [updated] = await db.select().from(repos).where(eq(repos.fullName, repo));
  return { ok: true, ignoredBots, repo: updated ?? null };
}
