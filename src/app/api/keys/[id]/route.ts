import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { migrateDb } from "@/lib/db/client";
import { revokeApiKeyForUser } from "@/server/agent-auth";

type Ctx = { params: Promise<{ id: string }> };

/** DELETE /api/keys/[id]: revoke a scoped coding-agent API key. */
export async function DELETE(req: Request, { params }: Ctx) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  await migrateDb();
  const { id } = await params;
  const revoked = await revokeApiKeyForUser(id, session.user.id);
  if (!revoked) {
    return NextResponse.json({ error: "API key not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
