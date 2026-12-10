import { type InvestigatorHarness, runInvestigator, selectHarness } from "@askwithai/investigator";
import type { LanguageModel } from "ai";
import { runAgentRunWorkflow } from "./agentrun";
import { agentPrompt, MAX_OUTPUT_TOKENS, MAX_STEPS } from "./ai-sdk";
import { runScripted } from "./scripted";
import { type AgentContext, AgentSession } from "./tools";
import { failed } from "../decide/types";

export { AgentSession, type AgentContext, type AgentStep, repositoryFact } from "./tools";

export type Harness = InvestigatorHarness;

/** The scripted planner unless a harness is chosen and a model key is set; demo mode is always scripted. */
export function harnessOf(env: Record<string, string | undefined> = process.env): Harness {
  return selectHarness(env, { demoEnvKey: "PULLUP_DEMO" });
}

/**
 * Run the agent over the flagged concerns. Whatever happens, every concern
 * ends with an assessment: one the agent never made, or a loop that failed,
 * becomes a "failed" assessment, which the policy sends to a person.
 */
export async function runAgent(ctx: AgentContext, env: Record<string, string | undefined> = process.env, model?: LanguageModel) {
  const session = new AgentSession(ctx);
  const harness = harnessOf(env);
  const { error } = await runInvestigator({
    harness,
    serverName: "pullup",
    tools: session.tools(),
    system: agentPrompt(),
    prompt: `Review CI for ${session.ctx.run.repo} at ${session.ctx.run.headSha}. Start with get_ci_summary.`,
    env,
    model,
    maxSteps: MAX_STEPS,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    runScripted: () => runScripted(session),
    runAgentRun: () => runAgentRunWorkflow(session, env),
  });
  for (const c of ctx.concerns) {
    if (!session.answers.has(c.concern)) session.answers.set(c.concern, failed("agent", error ? `the agent stopped: ${error}` : "the agent did not assess this concern"));
  }
  return { harness, steps: session.steps, answers: session.answers, error };
}
