# Outcomes

Back to [The agent and AskWithAI](README.md). Code: `src/server/outcomes.ts`, `packages/engine/src/outcomes.ts`.

What really happened goes back to AskWithAI, so it can measure realized loss, fit calibration and learn from settled cases:

| Event | Outcome |
|---|---|
| A pull request merged and not reverted within 7 days | `safe` |
| A merged revert pull request (`Reverts owner/repo#123`, GitHub's revert text) | `risky` for every decision on the original pull request |
| A command-line `git revert` commit pushed to the default branch (`This reverts commit <sha>`) | `risky` for every decision on the original pull request, and marks it reverted |
| A follow-up fix commit pushed to the default branch or merged in a pull request (`Fixes: <sha>`, or `fix`/`hotfix`/`regression` + a 7–40 character commit hash) within 14 days of merge | `risky` (auto-confirmed) for every decision on the original pull request |
| An older follow-up fix commit (more than 14 days after merge) or an explicit pull request reference (`follow-up fix for #123`, `fix regression in #123`) | Queued as a suggestion on `/quality`; reports `risky` once a person clicks **Confirm & report** |
| A person's GitHub answer on a decision with no AskWithAI review | their label |
| A reverted or follow-up-fixed pull request promoted to the regression suite on its run page | `risky` ([Quality and learning](../using-pullup/quality-and-learning.md)) |

## How commit-hash matching works

When a pull request merges, PullUp saves both its branch head commit (`headSha`) and its merge commit hash (`mergeCommitSha`, which GitHub creates on squash merges and merge commits). When a later commit lands on the repository's default branch (via the `push` webhook) or a follow-up pull request merges, PullUp scans the message for revert and fix references and matches any 7–40 character hash prefix against previously merged pull requests in that repository.

To avoid false positives:

- The hash prefix must resolve to **one** unambiguous pull request that merged *before* the fix commit (and never to the fix pull request itself).
- Contexts like `merge conflict`, `cherry-pick`, `rebase`, hex color codes (`#abcdef`), UUIDs, pure date-like numbers, and plain issue-closing text (`Fixes #123`) are ignored.
- **Late corrections:** If a pull request already matured to `safe` after 7 days and a confirmed follow-up fix arrives on day 8–14 (or is manually confirmed later), PullUp sends a `risky` correction outcome to AskWithAI using its own idempotency key (`pullup:fix_commit:<run>:<concern>`).

A merged pull request is matured into `safe` by the worker once 7 days have passed with no revert. A settled AskWithAI review already counts as a label there, so it is not reported twice. Every report has an idempotency key (`pullup:<source>:<run>:<concern>`). Only decisions with an AskWithAI decision id are reported.

## Without code

The package's `connectors:` entry lets AskWithAI take outcomes from GitHub directly: labeling a pull request `pullup:reverted` marks every decision for its head commit `risky` (PullUp uses the head commit as the trace id). Point a GitHub webhook for `pull_request` events at the connector's address shown on the runtime's Overview tab.

## In demo mode

**Report outcomes** (the Demo simulator on `/quality`, or step 4 of `pnpm demo`) reports the synthetic generator's ground truth for every decided synthetic run. These outcomes are synthetic and marked so.
