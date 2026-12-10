# Quality and learning

Back to [Using PullUp](README.md). Code: `src/server/quality.ts`, `src/server/learning.ts`, `src/server/outcomes.ts`.

The Quality screen answers two questions side by side: is PullUp saving people time, and is it staying safe? It also holds the automatic circuit breaker and the learning loops.

> "Every day we look at data we care about: reliability, incidents, bugs, reverts, all of the outcomes I mentioned earlier. We use that data to guide our classifiers that decide what changes are safe to land without additional human oversight and what is not, and we keep iterating on them."
> — Mohamed Hegazy, [Our PRs doubled every 45 days. Here's how code review kept up.](https://claude.dev/blog/our-prs-doubled-every-45-days/) (Anthropic — where tracking outcomes cut reverts from 4.9 to 1.6 per 1,000 changes while landing more than 7x as many changes)

## The scorecard

The scorecard shows one repository at a time (the newest one, or the one picked in the **Repository** picker).

**Human time**

- **Median / p95 approvals**: how many approvals runs required (p95 means 95 out of 100 required this many or fewer).
- **Median wait time**: from first seeing a commit to deciding it.
- **Mean rounds to pass**, and the share of pull requests that passed in one round.
- **Comment noise rate**: of the findings people resolved, the share they dismissed rather than fixed.
- Precedent Cache answers, Council reviews, and Low-risk passes that needed no person.

**Safety guardrails**

- **7-day revert rate**: reverted pull requests divided by merged pull requests in the last 7 days. Each merged pull request counts **once**, however many commits (runs) it had. Includes both GitHub Revert pull requests and command-line `git revert` commits pushed to the default branch.
- **7-day incidents**: distinct merged pull requests in the last 7 days that were either **reverted** or linked to a **confirmed follow-up fix commit** (shown as a breakdown: reverts and follow-up fixes).
- AskWithAI calibration and drift status.

## The circuit breaker

When the 7-day revert rate goes above the repository's threshold (5% by default), the breaker trips: **Low-risk changes need 1 approval instead of 0** until it recovers. New runs say so in their notes and on the run page. Medium and High are not changed.

- Turn it on or off, and set the threshold, in Settings (Advanced) or on the circuit-breaker card. These are the only places that take effect; the `circuitBreaker` block in `.pullup/config.json` is not read today.
- **Reset circuit breaker** starts the 7-day window again from now, for example after the cause of the reverts is fixed.
- The breaker can also trip on AskWithAI drift or a failed calibration check. Those two signals exist in the code, but nothing sets them yet outside tests, so today only reverts trip it.

The AskWithAI decision package has its own rule for the same state: a sensitive change while the breaker is tripped goes straight to a person ([The decision package](../agent-and-askwithai/decision-package.md)).

### Why the circuit breaker stays revert-only (trade-offs and future options)

Auto-detected follow-up fix commits (such as `fix crash from a1b2c3d` or `Fixes: a1b2c3d`) feed **7-day incidents** and **AskWithAI outcomes**, but they **do not** trip the circuit breaker today. Only true reverts (GitHub Revert pull requests and `git revert` commits) count toward the circuit breaker's 5% threshold.

- **Why we start this way:** A revert is an unambiguous emergency signal — the team decided the change could not stay in production. Follow-up fix commits are noisier: they include minor polish, edge-case tweaks, or typo fixes that never warranted blocking Low-risk merges. Keeping the breaker revert-only avoids false alarms that would slow down routine documentation and feature-flagged changes.
- **The trade-off:** Teams that almost always roll forward with quick hotfixes instead of reverting will see those problems rise in **7-day incidents** and feed back into AskWithAI's learning loop, but the circuit breaker will not automatically tighten Low-risk approvals during a roll-forward incident wave.
- **Reasons to change this later:** Once we observe how clean follow-up fix detection is on real repositories — especially for high-severity hotfixes or teams with a roll-forward culture — we may add a repository setting (or a separate higher threshold) so confirmed follow-up fixes can also trip the circuit breaker, or trigger it only when a fix commit touches sensitive paths or carries a `hotfix` / `regression` label.

## Suggested missed bugs

When a follow-up commit references an earlier merged pull request **more than 14 days after merge**, or uses looser pull-request wording (`follow-up fix for #123`), PullUp does not auto-report it. Instead, it appears in the **Suggested missed bugs** card on `/quality` with **Confirm & report** and **Dismiss** buttons. Confirming reports `risky` to AskWithAI and includes the pull request in 7-day incidents.

## Learning from reverts and follow-up fixes

A run whose pull request was reverted — or linked to a confirmed follow-up fix commit — shows **Promote to AskWithAI regression suite**. Promoting it:

1. reports `risky` to AskWithAI for each of the run's decisions, so the case becomes a labeled example AskWithAI can test future versions against;
2. adds the pull request to the "promoted regression cases" list on the Quality screen;
3. adds an entry to the run's tamper-evident record.

## Improvement ready

When a learned rule is waiting, the Scorecard shows an **Improvement ready** banner. **Inspect & promote** opens a drawer with the proposed rule, its replay impact (what would have changed on past pull requests), and a preview of the matching `REVIEW.md` change. You can promote or dismiss it, and tick "Also mirror this rule into REVIEW.md".

Today the candidate comes only from the demo's seed data, and promoting it records the decision in PullUp; it does not edit `REVIEW.md` or change the AskWithAI runtime. To change the runtime for real, push a rubric change ([Adopting AskWithAI, step 6](../agent-and-askwithai/adopting-askwithai.md#step-6-improve)).
