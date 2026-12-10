import { NextResponse } from "next/server";
import { db, migrateDb } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { authenticateApiKey } from "@/server/agent-auth";

/** GET /api/v1/repos: list repositories PullUp tracks and their current settings. */
export async function GET(req: Request) {
  await migrateDb();
  const agent = await authenticateApiKey(req, "read");
  if (!agent) {
    return NextResponse.json({ error: "Valid PullUp API key required (Authorization: Bearer pullup_...)." }, { status: 401 });
  }
  const rows = await db.select().from(repos);
  return NextResponse.json({ repos: rows });
}
