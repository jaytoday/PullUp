import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { migrateDb } from "@/lib/db/client";
import { listApiKeysForUser } from "@/server/agent-auth";

/** GET /api/keys: list active scoped coding-agent API keys for the signed-in user. */
export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  await migrateDb();
  const keys = await listApiKeysForUser(session.user.id);
  return NextResponse.json({ keys });
}
