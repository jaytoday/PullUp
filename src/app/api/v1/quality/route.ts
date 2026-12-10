import { NextResponse } from "next/server";
import { migrateDb } from "@/lib/db/client";
import { authenticateApiKey } from "@/server/agent-auth";
import { computeQualityScorecard } from "@/server/quality";

/** GET /api/v1/quality: fetch PullUp's Human Time vs. Safety Guardrails quality scorecard. */
export async function GET(req: Request) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required." }, { status: 401 });
  }
  const repo = new URL(req.url).searchParams.get("repo")?.trim() || undefined;
  const scorecard = await computeQualityScorecard(repo);
  return NextResponse.json({ scorecard });
}
