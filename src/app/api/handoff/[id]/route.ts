import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { migrateDb } from "@/lib/db/client";
import { getAgentHandoffStatus } from "@/server/agent-auth";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/handoff/[id]: poll whether the coding agent has exchanged its setup token. */
export async function GET(req: Request, { params }: Ctx) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  await migrateDb();
  const { id } = await params;
  const status = await getAgentHandoffStatus(id, session.user.id);
  if (!status) {
    return NextResponse.json({ error: "Handoff not found." }, { status: 404 });
  }
  return NextResponse.json(status);
}
