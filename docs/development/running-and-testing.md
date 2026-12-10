# Running and testing

Back to [Development](README.md).

## Locally

```bash
pnpm install
cp .env.example .env.local   # BETTER_AUTH_SECRET, PULLUP_PERMIT_KEY (openssl rand -hex 32); PULLUP_DEMO=1 for demo mode
pnpm dev                     # http://localhost:3500; the first account owns this PullUp
```

The worker (collecting runs, waiting runs, outcomes) runs inside the web server every minute, or on its own with `pnpm worker` and `PULLUP_SEPARATE_WORKER=1`. The database is `.data/pullup.db`; migrations in `drizzle/` apply at start. If an old database from before a schema change gives errors, delete it and let it be recreated.

For AskWithAI, run its `pnpm dev` (port 3700) and follow [Adopting AskWithAI](../agent-and-askwithai/adopting-askwithai.md). For the agent on a real model, set `ANTHROPIC_API_KEY` (and optionally `AGENT_MODEL`, `AGENT_HARNESS`); without it the scripted planner runs.

To preview other Astryx color schemes from `astryx-themes`, add `?scheme=<id>` to any page address (for example `?scheme=ember`, `?scheme=paper`, or `?scheme=dossier&mode=light` for schemes with light and dark modes). Without `scheme` the default is `lagoon`. On the landing page, `?grid-variation=1` to `?grid-variation=10` previews the opening grid animations (default `2`).

## A GitHub App

- **Permissions:** Checks (read and write), Actions (read; write only if `flaky.rerun` is on), Contents (read), Pull requests (read), Issues (read, for `/pullup` comments), Metadata (read, also used to look up a reviewer's permission).
- **Events:** Workflow run, Check run, Issue comment, Pull request, **Pull request review** (approvals), and **Push** (default-branch commits, for auto-detecting `git revert` and follow-up fix commits).
- Set `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET`, and point the webhook at `/api/github/webhook`.
- Upload JUnit test reports as a workflow artifact named `pullup-reports` so failing tests have names.

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
ASKWITHAI_REPO=<AskWithAI checkout> pnpm test:e2e
```

### `pnpm test` (no network)

124 tests:

- **Engine (77)**: recorded fixtures, hard failures, the fixed rule (including a random-answer property test), and the risk tier, approval, round and finding rules (`packages/engine/src/*.test.ts`).
- **GitHub package (9)**: collecting a commit's CI, JUnit test reports, the governed sender, webhook signatures.
- **App (38)**: the providers against recorded responses, the agent's guardrails and the AI SDK loop on a mock model, the agentrun workflow, the whole pipeline on a fake GitHub and AskWithAI's faux server (`@askwithai/sdk/testing`), including approvals, blind diffs, the round limit and carried-forward findings (`src/server/sdlc-pipeline.test.ts`), plus the color-scheme and landing-grid helpers.

### `pnpm test:e2e` (browser tests)

Needs `ASKWITHAI_REPO` set to an AskWithAI checkout. For each test file, the harness (`e2e/servers.ts`, `e2e/local-askwithai.ts`) starts:

- a throwaway AskWithAI from that checkout on port 3792, with an in-memory database, demo engines and `INNGEST_DISABLED=1`, so its background work (such as shadow runs) runs inline instead of waiting for an Inngest server;
- PullUp in demo mode on port 3591 with a fresh database file, using the AskWithAI provider.

The two test files:

- `e2e/demo-path.spec.ts`: parity, shadow, active, one review answered from the keyboard, the quality panel; and the landing and sign-in pages without an account.
- `e2e/sdlc-flows.spec.ts`: on the demo's showcase pull requests, Settings (Advanced card, review depth that survives a reload, bot logins refused as trusted authors), the runs filters, round 2, the High-risk run page (Security finding, collapsed Nit, Technical details, Explain this slice, Dismiss disabled until a reason is typed), promoting the reverted pull request, the improvement drawer, and tripping and resetting the circuit breaker.

Screenshots go to `test-results/screens/`. Run one file with `pnpm test:e2e e2e/sdlc-flows.spec.ts`. To start just the throwaway AskWithAI for manual use: `ASKWITHAI_REPO=<checkout> npx tsx e2e/local-askwithai.ts <env file>` writes its address, key and runtime to that file.

### `pnpm lint`

Project rules a type checker cannot see: no local file paths, no `db.query`, `findFirst` or `findMany`, no Radix, shadcn, Tailwind or animation libraries (Astryx only), no `eval`, and screens import only the engine's browser entry.
