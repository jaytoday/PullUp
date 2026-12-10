# Code layout

Back to [Development](README.md).

| Path | What is there |
|---|---|
| `packages/engine` | Pure code with no network or database: CI types (`ci.ts`), the diff parser (`diff.ts`), sensitive paths (`paths.ts`), the config schema (`config.ts`), risk tiers (`risk.ts`), commit-pinned approvals (`approvals.ts`), findings and duplicate checks (`findings.ts`), review rounds (`convergence.ts`), default-branch instructions and pull request sections (`instructions.ts`), hard failures, concern detectors (`concerns.ts`), the assess input, the quote check (`quotes.ts`), the fixed rule (`policy.ts`), the check text (`check-run.ts`), permits and the tamper-evident record. `browser.ts` is the part screens may import |
| `packages/github` | GitHub: App sign-in, webhook signatures, collecting a commit's CI, default-branch files, commit comparisons and reviews (`collect.ts`, `api.ts`), the governed sender (`send.ts`), and a fake GitHub for tests and demo mode (`fake.ts`) |
| `src/server/pipeline.ts` | One run from collection to the check: rounds, approvals and who may give them (`reviewerAuthority`, `recordHumanApproval`), findings, waiting runs, GitHub answers |
| `src/server/quality.ts` | The scorecard and the revert-rate circuit breaker |
| `src/server/learning.ts` | Promoting a reverted pull request to the regression suite, and the "Improvement ready" candidate |
| `src/server/walkthrough.ts` | "Explain this slice": a plain-language summary built from the diff |
| `src/server/agent/` | The agent: tools and guardrails (`tools.ts`), the AI SDK loop, the Claude Agent SDK loop, the AgentRun workflow, the scripted planner, `prompt.md` |
| `src/server/decide/` | The decision step: Jev, Gemini Decisions and AskWithAI providers |
| `src/server/outcomes.ts` | Merges, reverts and person answers reported to AskWithAI |
| `src/server/demo.ts`, `demo-github.ts` | Demo mode: the showcase pull requests and synthetic batches through the real pipeline on the fake GitHub |
| `src/server/views.ts`, `connection.ts`, `stores.ts`, `worker-loop.ts` | What the screens read (including each pull request's newest commit), the AskWithAI connection status, settings and the record store, and the worker's minute |
| `src/app/` | Pages (`(app)/` for signed-in screens, including `error.tsx`), their server actions (`actions.ts`), and routes: the GitHub webhook, the web kit's route, the demo controls, health |
| `src/components/` | Screens built with Astryx and the AskWithAI web kit, one folder per area; `shared/ui-helpers.tsx` holds the tooltip texts |
| `src/lib/db/` | The database (SQLite through libsql; Turso in production) and its schema; migrations in `drizzle/` |
| `askwithai/` | The decision package ([The decision package](../agent-and-askwithai/decision-package.md)) |
| `scripts/` | `generate-data.ts` and `synthetic.ts` (synthetic data), `demo.ts`, `demo-compare.ts`, `demo-evidence.ts`, `parity.ts`, `package-files.ts`, `askwithai-sync.sh`, `lint.mjs` |
| `data/synthetic/` | Synthetic pull requests for demo mode |
| `fixtures/` | Recorded CI runs and diffs with the concerns each should raise |
| `vendor/` | AskWithAI's private web kit as a packed file (the SDK comes from npm) |
| `e2e/` | The two browser test files and the helpers that start a throwaway AskWithAI and PullUp |
| `worker/` | The worker as its own process (`pnpm worker`) |
