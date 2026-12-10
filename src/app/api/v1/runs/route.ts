import { NextResponse } from "next/server";
import { migrateDb } from "@/lib/db/client";
import { authenticateApiKey } from "@/server/agent-auth";
import { listRuns } from "@/server/views";

/** GET /api/v1/runs: list recent PullUp runs, optionally filtered by repo, pr, sha, or state. */
export async function GET(req: Request) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required." }, { status: 401 });
  }
  const url = new URL(req.url);
  const repo = url.searchParams.get("repo")?.trim() || null;
  const prParam = url.searchParams.get("pr")?.trim();
  const pr = prParam ? Number(prParam) : null;
  const sha = url.searchParams.get("sha")?.trim() || null;
  const state = url.searchParams.get("state")?.trim() || null;
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50)));

  let items = await listRuns(200);
  if (repo) items = items.filter((r) => r.repo.toLowerCase() === repo.toLowerCase());
  if (pr !== null && Number.isFinite(pr)) items = items.filter((r) => r.pull === pr);
  if (sha) items = items.filter((r) => r.headSha.startsWith(sha));
  if (state) items = items.filter((r) => r.state === state);

  return NextResponse.json({ runs: items.slice(0, limit) });
}
