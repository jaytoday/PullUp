# Review rounds and findings

Back to [How PullUp works](README.md). Code: `packages/engine/src/convergence.ts`, `packages/engine/src/findings.ts`, `packages/engine/src/policy.ts`, and `processRun` and `resolveFinding` in `src/server/pipeline.ts`.

Coding agents and automated reviewers can loop on one pull request: a reviewer flags something, the agent pushes a fix, the reviewer flags it again. PullUp limits this in four ways.

## 1. Rounds

Each commit of a pull request is one **round**. The round number is 1 plus the number of earlier runs of the same pull request that PullUp saw **before** this one. Re-checking an old commit later does not count newer commits as earlier rounds.

## 2. Only new lines after round 1

From round 2, PullUp looks for concerns only in the lines changed since the previous commit (when `convergence.diffOnlyAfterRound1` is on, the default, and GitHub can give that comparison). If the comparison is missing or empty, it reviews the full diff. The **risk tier** always uses the full pull request diff, whatever the round.

## 3. No repeated findings

A **finding** is a problem written down for a person to see. PullUp makes one from each final "risky" answer: a **Security** finding for a sensitive change, an **Important** finding for a flaky retry or weakened tests. In Enforce mode a simulated answer never becomes a finding.

| Severity | Blocks the merge? |
|---|---|
| Important, Security | Yes, while open. With a quote that checks out against the change or logs, the run fails. Without one, the run waits for a person |
| Nit, Pre-existing | No. Shown in a collapsed "Non-blocking notes" card |

(Today PullUp itself only creates Important and Security findings. Nit and Pre-existing appear in the demo's showcase data.)

Each finding has a fingerprint made of its review pass, severity, file and kind of problem. When a later round produces a finding with a fingerprint already seen, it is not posted again (`convergence.deduplicateFindings`, on by default), and the run counts it as suppressed.

Findings are carried forward from the **newest** earlier round only. That round already holds everything before it, so a finding a person marked fixed or dismissed stays that way and does not come back from an older copy.

AskWithAI's **Precedent Cache** helps here too: a concern it has already settled is answered again for $0, and the run shows a "$0 precedent" badge.

## 4. The round limit

After `convergence.maxRounds` rounds (3 by default, 1 to 10), PullUp stops reviewing automatically. On the next commit it does not look for concerns or call the agent, and the run waits with the badge **Needs a person (round limit)**. The idea is that a person should look at the overall approach.

**One valid approval on that commit releases it** ([Risk tiers and approvals](risk-and-approvals.md)). After that, the normal approval count applies: a High-risk pull request still needs its second approval.

## Resolving a finding

On the run page, each open blocking finding has two buttons:

- **Mark fixed**: records "Fixed in review" as the reason.
- **Dismiss with reason**: you must type why the finding is safe to dismiss. The button stays disabled until you do, and the server refuses an empty reason.

PullUp records who resolved it (by their PullUp display name), when, and why, adds it to the run's record, and decides the run again. The "risky" answer behind the finding then stops failing or holding the run, as long as no other open blocking finding for the same concern remains. A **person's** "risky" answer is never undone this way.

The quality scorecard counts dismissed findings as "comment noise" ([Quality and learning](../using-pullup/quality-and-learning.md)).
