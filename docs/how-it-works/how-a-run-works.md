# How a run works

Back to [How PullUp works](README.md). Code: `src/server/pipeline.ts` (`processRun`, `decideAndPost`).

A **run** is PullUp's record for one commit of one repository. A pull request that gets several commits has several runs, one per commit.

![The lifecycle of a Pullup CI run](../assets/run-lifecycle.png)

The editable diagram is [run-lifecycle.excalidraw](../assets/run-lifecycle.excalidraw).

## From webhook to check

1. **A required workflow finishes.** GitHub sends a `workflow_run` webhook. PullUp opens a run for that commit, or reopens it if a workflow was rerun. (Reviews, button presses and comments arrive as other webhooks and are handled in [Risk tiers and approvals](risk-and-approvals.md) and [Asking a person](asking-a-person.md).)
2. **Rules from the default branch.** PullUp reads `.pullup/config.json`, `CLAUDE.md` and `REVIEW.md` from the repository's default branch, never from the pull request. Settings saved in PullUp's Settings screen are layered on top ([Configuration](../using-pullup/configuration.md)). With no `.pullup/config.json`, the run stops with an error.
3. **Collection.** PullUp waits until every required workflow has finished, or one hour has passed (then it decides without the missing ones and says so). It collects each job's attempts, the end of failed logs, failing test names from JUnit reports, the pull request's full diff, its title and description, and the **Testing**, **Risk** and **How to revert** sections of the description (`packages/github/src/collect.ts`).
4. **Review round.** PullUp counts the earlier runs of the same pull request that were first seen before this one. From round 2, it reviews only the lines changed since the previous commit ([Review rounds and findings](review-rounds-and-findings.md)).
5. **Risk tier and approvals.** The tier always comes from the **full** pull request diff, so a small follow-up commit cannot lower it. PullUp then reads the pull request's GitHub reviews, keeps only the ones that are allowed to count, and adds any approvals stored earlier, including ones that arrived while CI was still being collected ([Risk tiers and approvals](risk-and-approvals.md)).
6. **Hard failures.** A required job that failed on every attempt, or failed once (with no rerun) on a test that is not on the known-flaky list or with no test named, or a required workflow that never ran, fails the run with no model call.
7. **Round limit.** If the pull request is past its round limit (3 by default), PullUp does not look for concerns or call the agent. The run waits for a person.
8. **Concerns and the agent.** Otherwise the three concern detectors run (`packages/engine/src/concerns.ts`). If any fires, the agent investigates and calls `assess` once per concern ([The agent](../agent-and-askwithai/the-agent.md)). Each call sends the evidence plus the risk tier, review depth, round number, circuit-breaker state and the default branch's `CLAUDE.md` and `REVIEW.md` to the decision provider.
9. **Findings.** A final "risky" answer becomes a **finding**: a **Security** finding for a sensitive change, an **Important** finding otherwise. In Enforce mode a simulated answer never becomes a finding. Findings already raised on earlier rounds are not repeated.
10. **The fixed rule and the check.** `decideRun` (`packages/engine/src/policy.ts`) turns everything into pass, fail or waiting, and the check is posted through the governed sender ([Safety and the record](safety-and-records.md)).

## The fixed rule, in order

1. Any hard failure: **fail**.
2. A concern that failed (a model said "risky" with a quote that checks out, or a person said "risky"), or an open blocking finding with a checked quote: **fail**.
3. Past the round limit with no valid approval on this commit: **waiting**.
4. A concern still waiting (an open review, a missing fact, a failed call, "risky" with no checked quote, or a simulated answer in Enforce mode), or an open blocking finding without a checked quote: **waiting**.
5. Not enough valid approvals for the tier, or someone requested changes: **waiting**.
6. Otherwise: **pass**.

When a person marks a finding fixed or dismissed, the "risky" answer behind it stops failing or holding the run ([Review rounds and findings](review-rounds-and-findings.md)).

## What the check shows

- **Report only** (every repository starts here): the check always completes as "neutral", so it never blocks a merge. Its title says what PullUp would do, for example "Report only: would fail".
- **Enforce**: pass is success and fail is failure. A waiting run stays "in progress" with **Pass** and **Fail** buttons.

The check text lists the risk tier and its reason, the approval count, the round (from round 2), hard failures, blocking findings with their quotes, and each concern's answer.

## Afterwards

The worker runs every minute. It processes runs still collecting, re-reads waiting decisions in AskWithAI (a person may have answered there), and reports outcomes that are due ([Outcomes](../agent-and-askwithai/outcomes.md)). Each step is added to the run's tamper-evident record.
