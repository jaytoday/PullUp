import { NextResponse } from "next/server";
import { isAgentId, pullUpAgentGuide } from "@/server/agent-docs";

type Ctx = { params: Promise<{ agent: string }> };

/** GET /agents/<agent>.md: public, credential-free setup instructions for Claude Code, Codex, Cursor, or MCP. */
export async function GET(req: Request, { params }: Ctx) {
  const { agent } = await params;
  const slug = agent.replace(/\.md$/i, "");
  if (!isAgentId(slug)) {
    return NextResponse.json(
      { error: { code: "not_found", message: `Unknown agent guide "${agent}".` } },
      { status: 404 },
    );
  }
  const origin = new URL(req.url).origin;
  return new Response(pullUpAgentGuide(slug, origin), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
