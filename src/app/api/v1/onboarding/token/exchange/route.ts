import { NextResponse } from "next/server";
import { migrateDb } from "@/lib/db/client";
import { exchangeHandoffToken, HandoffExchangeError } from "@/server/agent-auth";

/** POST /api/v1/onboarding/token/exchange: exchange a single-use 15-minute setup token for a scoped API key. */
export async function POST(req: Request) {
  await migrateDb();
  let agent: string | undefined;
  let label: string | undefined;
  try {
    const body = (await req.json()) as { agent?: unknown; label?: unknown };
    if (typeof body?.agent === "string") agent = body.agent;
    if (typeof body?.label === "string") label = body.label;
  } catch {
    // Optional JSON body.
  }

  try {
    const result = await exchangeHandoffToken(req.headers.get("authorization") ?? "", { agent, label });
    const baseUrl = process.env.PULLUP_PUBLIC_URL?.trim() || new URL(req.url).origin;
    return NextResponse.json({ ...result, baseUrl }, { status: 200 });
  } catch (error) {
    if (error instanceof HandoffExchangeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Could not exchange setup token." }, { status: 500 });
  }
}
