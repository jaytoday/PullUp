import { NextResponse } from "next/server";
import { migrateDb } from "@/lib/db/client";
import { authenticateApiKey } from "@/server/agent-auth";
import { getRun } from "@/server/views";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/runs/[id]: fetch full run details, findings, quotes, and walkthrough. */
export async function GET(req: Request, { params }: Ctx) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required." }, { status: 401 });
  }
  const { id } = await params;
  const run = await getRun(id);
  if (!run) {
    return NextResponse.json({ error: `Run "${id}" not found.` }, { status: 404 });
  }
  return NextResponse.json({ run });
}
