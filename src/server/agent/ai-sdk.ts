import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_MAX_STEPS, runAiSdkInvestigator } from "@askwithai/investigator";
import type { LanguageModel } from "ai";
import type { AgentSession } from "./tools";

export const MAX_STEPS = DEFAULT_MAX_STEPS;
export const MAX_OUTPUT_TOKENS = DEFAULT_MAX_OUTPUT_TOKENS;

export const agentPrompt = () => readFileSync(join(process.cwd(), "src/server/agent/prompt.md"), "utf8");

/** The default harness: a Vercel AI SDK tool loop on a cheap model, capped at 12 steps. */
export async function runAiSdk(session: AgentSession, env: Record<string, string | undefined> = process.env, model?: LanguageModel): Promise<void> {
  await runAiSdkInvestigator({
    tools: session.tools(),
    system: agentPrompt(),
    prompt: `Review CI for ${session.ctx.run.repo} at ${session.ctx.run.headSha}. Start with get_ci_summary.`,
    env,
    model,
    maxSteps: MAX_STEPS,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  });
}
