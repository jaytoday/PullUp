# Risk tiers and approvals

Back to [How PullUp works](README.md). Code: `packages/engine/src/risk.ts`, `packages/engine/src/approvals.ts`, and `reviewerAuthority` and `recordHumanApproval` in `src/server/pipeline.ts`.

Every pull request gets a **risk tier** that sets how many people must approve it. Approvals are separate from the automated checks: a run passes only when the checks are clean **and** it has enough valid approvals.

> "PRs for Claude Code and the Claude apps were doubling roughly every 45 days. At that rate, any approach that relies on humans looking at everything will not keep up."
> — Mohamed Hegazy, [Our PRs doubled every 45 days. Here's how code review kept up.](https://claude.dev/blog/our-prs-doubled-every-45-days/) (Anthropic)

## The three tiers

| Tier | Approvals (default) | When |
|---|---|---|
| **Low** | 0 | A **trusted author** (a human on the `trustedAuthors` list, never a bot) changes only documentation, or makes an additive change where **every** changed code file adds its own feature-flag check and removes nothing |
| **Medium** | 1 | Ordinary product code. Also documentation or feature-flagged changes by an author who is not trusted |
| **High** | 2 | Anything touching sign-in and permissions, database migrations, payment code, secrets and environment files, or CI configuration; or 20 or more changed lines in sensitive paths (the "blast radius") |

Details that matter:

- **Documentation** means `*.md`, `*.mdx`, `docs/**`, `LICENSE*` and `CHANGELOG*`, plus any extra patterns in `riskTiers.docsGlobs`. Files such as `requirements.txt`, `scripts/` or `tools/` are **not** documentation: they change what runs, so they count as product code.
- **Renames count both ways.** A renamed file is checked by both its old and new path, so moving a file out of a sensitive folder still counts as sensitive.
- **Extra sensitive paths** (`sensitivePaths.extraGlobs`, or the Settings screen) make a change Medium, or High once the blast radius reaches 20 lines.
- **Fail closed.** A change whose content PullUp cannot see needs at least the Medium count: a binary file (even inside `docs/`), a file permission change, a code file renamed with no visible edits, or diff text that cannot be read as a list of files at all. Zero approvals apply only to the Low cases above and to an empty diff.
- **The full diff decides.** On later commits the tier still comes from the whole pull request, never from the newest commit alone.
- **Circuit breaker.** When the revert-rate circuit breaker is tripped, Low changes need 1 approval instead of 0 ([Quality and learning](../using-pullup/quality-and-learning.md)).
- The counts can be changed in `riskTiers` in `.pullup/config.json` ([Configuration](../using-pullup/configuration.md)).

## Who can approve

An approval counts only if all of these hold:

- **It is for this exact commit.** Approvals are pinned to the commit they were given for. A new commit starts again at zero; earlier approvals show as dismissed.
- **It is from a person.** Bots and coding agents (logins ending in `[bot]` or `-bot`, Dependabot, Renovate, GitHub Actions, Claude, Codex, Copilot, Devin and similar) never count.
- **It is not from the pull request's author.** Nobody can approve their own change.
- **Each person counts once.** Two approvals from the same person fill one slot; their latest review on the commit is the one that counts. A "changes requested" review holds the run until that person approves.

Where approvals come from:

| Source | Who counts |
|---|---|
| A **GitHub review** ("Approve" or "Request changes") | A login on the `reviewers` list, or anyone with **admin**, **maintain** or **write** permission on the repository. A review that names no commit is ignored |
| **Approve commit** or **Request changes** in PullUp (run page or Reviews) | The signed-in PullUp account, stored as `app:<user id>` and shown by its display name. Renaming the account does not create a second approver |
| The check's **Pass** button or a `/pullup pass` comment | A listed reviewer or a repository **admin** only. This also counts as that person's approval when the tier needs one ([Asking a person](asking-a-person.md)) |

PullUp accounts are not linked to GitHub logins, so the "not the author" rule can only be checked for GitHub reviews and buttons. Keep sign-up closed (the default; `PULLUP_OPEN_SIGNUP` opens it) so only people who should approve have accounts.

## Approvals that arrive early

A review can arrive while PullUp is still waiting for CI to finish. PullUp stores it and applies it when it decides the run, so the run is never decided half-collected.

## Where you see it

The run page shows the tier with its reason, the approvals as "valid / required", and a note that each approval must come from a different person who is not the author. On an older commit of a pull request, the Approve button is hidden and a notice links to the newest run ([Screens](../using-pullup/screens.md)).
