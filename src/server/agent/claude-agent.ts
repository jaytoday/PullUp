import { runClaudeAgentInvestigator } from "@askwithai/investigator";
import { agentPrompt, MAX_STEPS } from "./ai-sdk";
import type { AgentSession } from "./tools";

/**
 * The same agent on the Claude Agent SDK (`AGENT_HARNESS=claude-agent`).
 * PullUp's tools are served as an in-process MCP server; the agent gets no
 * other tools (no shell, no file edits), and the same 12-turn cap.
 */
export async function runClaudeAgent(session: AgentSession, env: Record<string, string | undefined> = process.env): Promise<void> {
  await runClaudeAgentInvestigator({
    serverName: "pullup",
    tools: session.tools(),
    system: agentPrompt(),
    prompt: `Review CI for ${session.ctx.run.repo} at ${session.ctx.run.headSha}. Start with get_ci_summary.`,
    env,
    maxSteps: MAX_STEPS,
  });
}
