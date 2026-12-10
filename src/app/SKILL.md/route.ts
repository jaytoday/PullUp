import { readPullUpSkillMarkdown } from "@/server/agent-docs";

/** GET /SKILL.md: public skill file teaching coding agents how to install, configure, and run PullUp. */
export function GET() {
  return new Response(readPullUpSkillMarkdown(), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
