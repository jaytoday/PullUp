import { NextResponse } from "next/server";
import { pullUpSkillsIndex } from "@/server/agent-docs";

/** GET /.well-known/skills/index.json: standard discovery index for `npx skills add <url>`. */
export function GET() {
  return NextResponse.json(pullUpSkillsIndex(), {
    headers: { "cache-control": "public, max-age=300" },
  });
}
