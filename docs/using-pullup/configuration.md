# Configuration

Back to [Using PullUp](README.md). Code: `packages/engine/src/config.ts`, `src/app/(app)/settings/actions.ts`.

PullUp is configured in three places: a file on each repository's default branch, the Settings screen, and environment variables.

## `.pullup/config.json` (on the default branch)

PullUp reads this file from the repository's default branch, never from the pull request, so a pull request cannot loosen its own rules. Without it, a run stops with an error.

```json
{
  "requiredWorkflows": ["ci"],
  "flaky": { "knownTests": ["checkout.spec.ts > shows confirmation"], "rerun": false },
  "concerns": { "flaky_retry": true, "deleted_tests": true, "sensitive_change": true },
  "sensitivePaths": { "off": [], "extraGlobs": ["src/billing/**"] },
  "reviewers": ["sam"],
  "trustedAuthors": ["sam", "alex"],
  "reviewDepth": "standard",
  "riskTiers": { "lowApprovals": 0, "mediumApprovals": 1, "highApprovals": 2, "highRiskBlastRadius": 20, "docsGlobs": [] },
  "convergence": { "maxRounds": 3, "diffOnlyAfterRound1": true, "deduplicateFindings": true }
}
```

Only `requiredWorkflows` is required; every other field has the default shown.

| Field | Meaning |
|---|---|
| `requiredWorkflows` | Workflows that must finish. A required workflow that never ran fails the run |
| `flaky.knownTests` | Tests known to fail now and then (`file > name` from JUnit). A failure of only these is a concern, not a hard failure. Also the source of the `known_flaky` fact |
| `flaky.rerun` | Lets the agent rerun failed jobs once (costs CI minutes) |
| `concerns` | Switch a concern off |
| `sensitivePaths` | Categories to leave out (`auth`, `migrations`, `payments`, `secrets`, `ci`) and extra file patterns that count as sensitive |
| `reviewers` | GitHub logins whose Pass and Fail buttons and `/pullup` comments count (repository admins always count), and whose GitHub reviews count as approvals (people with write, maintain or admin permission count there too). See [Risk tiers and approvals](../how-it-works/risk-and-approvals.md) |
| `trustedAuthors` | Human GitHub logins whose documentation and feature-flagged changes can be Low risk (0 approvals). Bot logins never count |
| `reviewDepth` | `quick` (fast model only), `standard` (fast model, then reasoning when unsure; the default), or `deep` (also switches on AskWithAI's Council, several models voting, for high-stakes questions) |
| `riskTiers` | Approvals per tier (Low 0 to 2, Medium 1 to 3, High 1 to 4), the number of sensitive changed lines that makes a change High (`highRiskBlastRadius`), and extra patterns that count as documentation (`docsGlobs`) |
| `convergence` | `maxRounds` (1 to 10) before a person must look, `diffOnlyAfterRound1` (review only new lines from round 2), `deduplicateFindings` (do not repeat findings). See [Review rounds and findings](../how-it-works/review-rounds-and-findings.md) |
| `circuitBreaker` | Accepted (`enabled`, `revertRateThreshold`, `windowDays`) but **not used today**: the circuit breaker reads its switch and threshold from the Settings screen only, and its window is always 7 days ([Quality and learning](quality-and-learning.md)) |

## Repository instructions (on the default branch)

PullUp reads `CLAUDE.md` and `REVIEW.md` from the default branch and passes them to the decision provider with every question. The Settings screen shows whether each was found.

## The Settings screen

Settings are stored per repository in PullUp's database and are layered on top of `.pullup/config.json`:

| Setting | How it combines with the file |
|---|---|
| **Check mode** (Report only or Enforce) | Settings only. Every repository starts in Report only |
| **Trusted authors** | Replaces the file's list when not empty. Bot logins are dropped when saved, and the screen says which |
| **Review depth** | Replaces the file's value |
| **Advanced**: maximum review rounds, diff-only review after round 1 | Replace the file's values. Rounds are kept between 1 and 10 |
| **Advanced**: auto-tighten on revert spikes, revert-rate threshold | The only place these take effect. The threshold is kept between 1% and 50% |
| **Advanced**: extra sensitive path patterns | Added to the file's `extraGlobs` |

The approval counts and the `reviewers` list can only be changed in the file. Every Settings action needs a signed-in user and checks every field against a schema, so a hand-made request with unexpected fields or values is refused.

## Environment

See `.env.example`. Keys live in `.env.local`, which git ignores.

| Group | Variables |
|---|---|
| Sign-in | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PULLUP_OPEN_SIGNUP` (`1` lets more people sign up after the first account) |
| PullUp | `PULLUP_URL` (links in checks), `PULLUP_PERMIT_KEY` (nothing is posted without it), `PULLUP_STOP`, `PULLUP_DEMO`, `PULLUP_SEPARATE_WORKER` |
| GitHub | `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`; or `GITHUB_TOKEN` as a fallback; `GITHUB_API_URL` for GitHub Enterprise |
| Decision provider | `PULLUP_DECIDER` (`jev`, `gemini` or `askwithai`), `JEV_BASE_URL`, `JEV_API_KEY`, `JEV_MODEL`, `GEMINI_DECISIONS_BASE_URL`, `GEMINI_API_KEY`, `ASKWITHAI_URL`, `ASKWITHAI_API_KEY`, `PULLUP_RUNTIME` (`owner/ci-review`), `PULLUP_DECIDE_WAIT_MS` |
| The agent | `ANTHROPIC_API_KEY`, `AGENT_MODEL` (default `claude-haiku-4-5`), `AGENT_HARNESS` |
| Database | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (otherwise a local file in `.data/`) |
