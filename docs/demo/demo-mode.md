# Demo mode

Back to [Demo](README.md). Code: `src/server/demo.ts`, `scripts/`.

With `PULLUP_DEMO=1`, PullUp runs on a fake GitHub client and plays **synthetic** pull requests through the real pipeline, so every screen fills without a GitHub App or paid model keys. The agent is the scripted planner. Everything is marked synthetic or simulated.

## What the first Play seeds

The first **Play** after a reset (or a fresh database) seeds four curated **showcase** pull requests in the synthetic repository `acme/shop`, then plays the batch. They cover the main ideas in one screen each:

| Pull request | What it shows |
|---|---|
| **#901** Docs: feature-flag rollback steps | **Low** risk: a documentation change by a trusted author passes with 0 approvals |
| **#902** Guard negative discount percentages | **Medium** risk on **round 2**: only the newly changed line is reviewed, a "$0 precedent" answer, and one valid approval on the newest commit |
| **#903** Extend session TTL and add a column | **High** risk (sign-in and a migration): a **Council** Security finding with a checked quote that fails the run, a non-blocking Nit, and approvals showing every rule: one valid, one dismissed because it was for an older commit, and one from `claude[bot]` that is ignored. It stands at 1 of 2 |
| **#904** Parallelize order inventory sync | A merged and **reverted** pull request, ready for **Promote to AskWithAI regression suite** |

It also seeds an **Improvement ready** learned rule with a `REVIEW.md` preview ([Quality and learning](../using-pullup/quality-and-learning.md)). In the fake GitHub, `sam-reviewer` and `priya-lead` are repository admins, and `alice`, `bao` and `carmen` are trusted authors.

## The Demo simulator

The bar at the top of `/quality` (demo mode only, for a signed-in user) has one button per step:

| Button | Does |
|---|---|
| **Play 10 pull requests** | Plays the next 10 synthetic pull requests that are not hard cases (and seeds the showcase on the first press) |
| **Play 20 hard & multi-round cases** | Plays the next 20 pull requests from the hard split |
| **Check waiting runs** | Re-reads waiting decisions in AskWithAI now, instead of waiting for the worker |
| **Report outcomes** | Reports the generator's ground truth for every decided synthetic run ([Outcomes](../agent-and-askwithai/outcomes.md)) |
| **Simulate revert spike** | Marks the 6 newest synthetic runs merged and 2 of them reverted, so the circuit breaker trips |
| **Reset circuit breaker** | Starts the 7-day revert window again |
| **Start over** | Deletes the synthetic runs and the seeded data, so the next Play seeds the showcase again |

## The data

`pnpm generate-data` writes (seeded, so the same every time):

- `data/synthetic/pulls.jsonl`: 360 pull requests with CI attempts, logs, diffs, risk tiers, and PR evidence sections;
- `askwithai/tests/cases.jsonl`: 369 labeled concern cases in the runtime's input format.

The patterns: flaky retries that are the test environment (safe) or a real race (risky); tests deleted with their feature (safe) or loosened next to a behavior change (risky); sensitive changes that only log or add an index (safe) or lengthen a session, remove a permission check or drop a column (risky). About 75% are safe. The 50 "hard" cases are worded to mislead. The script stops if the detectors do not find exactly the labeled concerns.

## `pnpm demo`

Needs a local AskWithAI and `ASKWITHAI_URL`, `ASKWITHAI_API_KEY`, `PULLUP_RUNTIME` in `.env.local` ([Adopting AskWithAI](../agent-and-askwithai/adopting-askwithai.md)). It creates the runtime from the `ci-review` template in parity mode, plays a batch through PullUp's Jev client pointed at AskWithAI, switches to shadow and plays another, reports synthetic outcomes, switches to active and plays more through the SDK (some go to `/reviews`), then pushes a rubric change, replays it and promotes it if the release gates pass. `--fresh` clears earlier demo runs first.

## `pnpm demo:compare`

Runs the holdout and hard splits (at most 200 cases each) through three configurations and writes [results](results.md): the decision model alone, a reasoning model on everything, and AskWithAI routing (person tier off, for a fair comparison). On demo engines the page carries the banner "Simulated engines. Shows how the system behaves, not how good real models are." A live run (real keys, capped) is labeled "measured on synthetic data".

## `pnpm parity`

Live only: needs `JEV_DIRECT_API_KEY` (your real Jev key) plus `JEV_BASE_URL` and `JEV_API_KEY` pointing at AskWithAI. Sends up to 50 cases to Jev directly twice and once through AskWithAI, and reports agreement and added latency. The automated parity check, with recorded responses, is `src/server/decide/decide.test.ts`.

## `pnpm demo:evidence`

Adds an evidence step to the runtime as a candidate version: a small script that re-runs a failing test's assertion on the values in the log, so the reasoning model can tell a real behavior change from a flaky environment. The script runs in Docker on the AskWithAI server; without Docker, AskWithAI's release check refuses the version and the command says so.
