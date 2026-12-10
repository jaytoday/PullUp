import { NextResponse } from "next/server";
import { migrateDb } from "@/lib/db/client";
import { authenticateApiKey } from "@/server/agent-auth";
import { listRuns } from "@/server/views";

/** GET /api/v1/reviews: list PullUp runs waiting on a human reviewer (read-only). */
export async function GET(req: Request) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required." }, { status: 401 });
  }
  const url = new URL(req.url);
  const repo = url.searchParams.get("repo")?.trim() || null;
  let items = (await listRuns(200)).filter((r) => r.state === "waiting" || r.result === "waiting");
  if (repo) items = items.filter((r) => r.repo.toLowerCase() === repo.toLowerCase());
  return NextResponse.json({ reviews: items });
}
