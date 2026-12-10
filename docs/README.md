# PullUp, in one page

PullUp decides whether a pull request is ready to merge after its continuous integration (CI, the automated build and tests) finishes. It posts one GitHub check called **PullUp**: pass, fail, or "waiting for a person". Plain code makes the final call. For questions that need judgment, PullUp asks **AskWithAI**, a decision service that answers routine questions cheaply and sends expensive ones to a stronger model or a person.

> "In my experience, adding an AI reviewer alone is not enough. If a person still has to approve every change, people are still the limit."
> — Mohamed Hegazy, [Our PRs doubled every 45 days. Here's how code review kept up.](https://claude.dev/blog/our-prs-doubled-every-45-days/) (Anthropic, December 2026)

## How it works

1. **Plain code first.** A required test that failed on every attempt fails the run straight away, with no AI model call. A change with nothing tricky in it passes the automated part.
2. **Risk tiers set how many people must approve.** Every pull request gets a tier from its full diff (the list of changed lines):
   - **Low**: 0 approvals, only for a trusted human author changing documentation, or adding code where every changed file is behind its own feature flag (a switch that keeps the new code off until someone turns it on).
   - **Medium**: 1 approval. Ordinary product code, and any change PullUp cannot read (binary files, renames or permission changes with no visible text).
   - **High**: 2 approvals. Sign-in and permissions, database migrations, payment code, secrets, CI configuration, or many changed lines in sensitive areas.
3. **Approvals belong to one commit.** An approval counts only on the commit it was given for, only from someone allowed to approve, and never from a bot or the pull request's author. A new commit needs new approvals.
4. **Judgment calls go to AskWithAI.** When code spots a **concern**, a small agent gathers evidence and asks AskWithAI whether it is risky or safe:

| Concern | Raised when |
|---|---|
| Flaky retry | A required test failed, then passed on a rerun (or failed only on tests known to be flaky) |
| Deleted or weakened tests | Tests were deleted, skipped, or their checks loosened |
| Sensitive change | The change touches sign-in, permissions, payments, migrations, secrets or CI configuration |

5. **Review rounds stop endless loops.** After the first round, PullUp looks only at newly changed lines and does not repeat earlier findings. After 3 rounds it stops and waits for a person.
6. **Quality is watched both ways.** The Quality screen shows time saved next to safety signals. If too many merged pull requests get reverted (undone) within 7 days, Low-risk changes automatically need 1 approval until things recover.

## Ideas that keep it safe

- **Code decides; AskWithAI advises.** The check comes from typed answers through a fixed rule, never from an AI's free text. A "risky" answer from a model only fails a run if its quote really appears in the change or the logs.
- **Start quiet.** Every repository starts in **Report only**: the check never blocks a merge. **Enforce** lets it fail or hold a merge, and it never passes on simulated answers.
- **Rules come from the default branch.** `.pullup/config.json`, `CLAUDE.md` and `REVIEW.md` are read from the main branch, so a pull request cannot loosen its own rules.
- **When in doubt, ask for more.** A change PullUp cannot read needs at least Medium approval. A failed AI call waits for a person instead of passing.
- **Everything is recorded.** Each step goes into a tamper-evident record, and every GitHub write needs a single-use signed permit.

## Read more

Start with the [quick start](quick-start.md). Each section below has its own short overview page.

| Section | Document | What it covers |
|---|---|---|
| Getting started | [Quick start](quick-start.md) | Run PullUp and AskWithAI and watch a decision happen |
| [How PullUp works](how-it-works/README.md) | [How a run works](how-it-works/how-a-run-works.md) | A run from start to finish |
| | [Risk tiers and approvals](how-it-works/risk-and-approvals.md) | Low, Medium and High, and who may approve |
| | [Review rounds and findings](how-it-works/review-rounds-and-findings.md) | Later rounds, duplicate findings, the round limit, resolving a finding |
| | [Asking a person](how-it-works/asking-a-person.md) | Reviews, the Pass and Fail buttons, `/pullup` comments, missing facts |
| | [Safety and the record](how-it-works/safety-and-records.md) | The governed sender and the tamper-evident record |
| [The agent and AskWithAI](agent-and-askwithai/README.md) | [Adopting AskWithAI](agent-and-askwithai/adopting-askwithai.md) | The step-by-step adoption runbook |
| | [The agent](agent-and-askwithai/the-agent.md) | The agent's tools, limits and harnesses |
| | [The decision step](agent-and-askwithai/decision-step.md) | The three providers and what PullUp sends |
| | [The decision package](agent-and-askwithai/decision-package.md) | The `ci-review` package: questions, mistake costs, tiers |
| | [Outcomes](agent-and-askwithai/outcomes.md) | What really happened, reported back to AskWithAI |
| [Using PullUp](using-pullup/README.md) | [Screens](using-pullup/screens.md) | Every screen and what it shows |
| | [CLI and coding agents](using-pullup/cli-and-agents.md) | `@pullup/cli`, `npx skills add https://docs.pullup.ai`, MCP, and conversational CI setup |
| | [Configuration](using-pullup/configuration.md) | `.pullup/config.json`, Settings and environment variables |
| | [Quality and learning](using-pullup/quality-and-learning.md) | The scorecard, the circuit breaker, learning from reverts |
| [Demo](demo/README.md) | [Demo mode](demo/demo-mode.md) | Synthetic data, the showcase pull requests, the demo scripts |
| | [Results](demo/results.md) | Three ways to decide, compared on simulated engines |
| [Development](development/README.md) | [Running and testing](development/running-and-testing.md) | Running locally, GitHub App setup, tests |
| | [Code layout](development/code-layout.md) | Where the code lives |
