import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { migrateDb } from "@/lib/db/client";
import { createAgentHandoff } from "@/server/agent-auth";

/** POST /api/handoff: issue a single-use 15-minute setup token for the signed-in user's coding agent. */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  await migrateDb();
  let kind: "setup" | "configure" = "setup";
  try {
    const body = (await req.json()) as { kind?: unknown };
    if (body?.kind === "configure") kind = "configure";
  } catch {
    // Empty body defaults to "setup".
  }
  const created = await createAgentHandoff(session.user.id, kind);
  return NextResponse.json(created, { status: 201 });
}
