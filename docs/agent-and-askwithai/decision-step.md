# The decision step

Back to [The agent and AskWithAI](README.md). Code: `src/server/decide/`.

One function, `askMergeRisk(input)`, sits behind the agent's `assess` tool. `PULLUP_DECIDER` picks the provider:

| `PULLUP_DECIDER` | Calls | Notes |
|---|---|---|
| `jev` | Jev's System One API at `JEV_BASE_URL` (`jev.ts`, about 40 lines) | The baseline. Pointing `JEV_BASE_URL` at `{askwithai}/v1/runtimes/{owner}/ci-review` with an AskWithAI key is adoption step 1. |
| `gemini` | The Gemini Decisions API at `GEMINI_DECISIONS_BASE_URL` (`gemini.ts`) | The other baseline; the same swap works through AskWithAI's Gemini endpoint. |
| `askwithai` | `createDecision` from `@askwithai/sdk` (`askwithai.ts`) | Typed answers, person reviews, input requests and outcomes. Always asks for a deeper look (`escalateIf`) when the blast radius is over 200 lines, the risk tier is High, or the review depth is Deep. Waits up to `PULLUP_DECIDE_WAIT_MS` (5 seconds by default) for an answer before moving on. |

The two baseline clients stay in the repository so a reader can see exactly what "before" looked like. Both send the same question as `askwithai/runtime.yaml` (`MERGE_RISK` in `types.ts`): AskWithAI's compatible endpoints match questions by key or exact wording. When the base address points at AskWithAI, the response's `AskWithAI-Decision-Id` header is kept, so outcomes can be reported even before moving to the SDK.

Every call has an idempotency key (`pullup:<run>:<concern>`), and an error becomes a failed assessment, never an answer. The serving mode (parity, shadow, active) is switched in AskWithAI, not in PullUp.

## The input

`concern`, `repository`, `headSha`, `title`, `body` (cut at 2,000 characters), `evidence[]` (`source`, `where`, `text`), `blastRadius` (changed lines in sensitive paths, capped at 500) and `diffTruncated` (true when the diff is over 200,000 characters). PullUp also sends `riskTier`, `changeSurface` (docs or flag, product, or sensitive), `trustedAuthor`, `reviewDepth`, `reviewRound`, `circuitBreakerTripped`, and `repoInstructions` (the default branch's `CLAUDE.md` and `REVIEW.md`). Code: `packages/engine/src/assess-input.ts`; the same fields are the `inputSchema` in `askwithai/runtime.yaml`.
