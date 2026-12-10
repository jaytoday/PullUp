import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AGENT_IDS,
  buildAgentInstallGuide,
  buildSkillsIndex,
  type AgentId,
} from "@askwithai/cli-kit";

export const PULLUP_CLI_PACKAGE = "@pullup/cli";
export const PULLUP_DOCS_URL = process.env.PULLUP_DOCS_URL?.trim() || "https://docs.pullup.ai";

export const PULLUP_SKILL_DESCRIPTION =
  "Install, configure, and run PullUp CI merge-readiness checks from Claude Code, Codex, Cursor, or another coding agent.";

export function isAgentId(value: string): value is AgentId {
  return (AGENT_IDS as readonly string[]).includes(value);
}

/** Read the canonical bundled `skills/pullup/SKILL.md` from the repository root. */
export function readPullUpSkillMarkdown(): string {
  const path = resolve(process.cwd(), "skills/pullup/SKILL.md");
  return readFileSync(path, "utf8");
}

/** Standard discovery manifest for `npx skills add <url>`. */
export function pullUpSkillsIndex() {
  return buildSkillsIndex({
    name: "pullup",
    description: PULLUP_SKILL_DESCRIPTION,
    files: ["SKILL.md"],
  });
}

/** Public, credential-free per-agent setup guide served at `/agents/<agent>.md`. */
export function pullUpAgentGuide(agent: AgentId, origin: string): string {
  return buildAgentInstallGuide(agent, {
    appName: "pullup",
    displayName: "PullUp",
    origin: process.env.PULLUP_PUBLIC_URL?.trim() || origin,
    docsUrl: PULLUP_DOCS_URL,
    cliPackage: PULLUP_CLI_PACKAGE,
    cliBin: "pullup",
    relatedSkills: ["AskWithAI/skills"],
    summary:
      "Connect your coding agent to PullUp so it handles CI checks automatically after each push and lets you configure PullUp rules conversationally.",
  });
}
