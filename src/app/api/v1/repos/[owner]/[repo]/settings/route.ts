import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, migrateDb } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { authenticateApiKey } from "@/server/agent-auth";
import { applyRepoSettingsPatch, type RepoSettingsPatch } from "@/server/repo-settings";

type Ctx = { params: Promise<{ owner: string; repo: string }> };

/** GET /api/v1/repos/[owner]/[repo]/settings: read server-side PullUp settings for one repository. */
export async function GET(req: Request, { params }: Ctx) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required." }, { status: 401 });
  }
  const { owner, repo } = await params;
  const fullName = `${owner}/${repo}`;
  const [row] = await db.select().from(repos).where(eq(repos.fullName, fullName));
  if (!row) {
    return NextResponse.json({ error: `Repository "${fullName}" not found.` }, { status: 404 });
  }
  return NextResponse.json({ repo: row });
}

/** PATCH /api/v1/repos/[owner]/[repo]/settings: update repository policy settings (never allows self-approval). */
export async function PATCH(req: Request, { params }: Ctx) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "config:write");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key with config:write scope required." }, { status: 401 });
  }
  const { owner, repo } = await params;
  const fullName = `${owner}/${repo}`;
  let patch: RepoSettingsPatch;
  try {
    patch = (await req.json()) as RepoSettingsPatch;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const res = await applyRepoSettingsPatch(fullName, patch, { upsertIfMissing: true });
    return NextResponse.json(res, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid settings." },
      { status: 400 },
    );
  }
}
