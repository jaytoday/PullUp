import { NextResponse } from "next/server";
import { pullUpSkillsIndex } from "@/server/agent-docs";

/** GET /.well-known/agent-skills/index.json: agent-skills v0.2 discovery index. */
export function GET() {
  return NextResponse.json(pullUpSkillsIndex(), {
    headers: { "cache-control": "public, max-age=300" },
  });
}
