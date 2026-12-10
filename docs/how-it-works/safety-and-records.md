# Safety and the record

Back to [How PullUp works](README.md). How PullUp makes sure it only sends what it decided, and can show afterwards what it did.

## The governed sender

Every write to GitHub (the PullUp check and the optional rerun) goes through one
module, `packages/github/src/send.ts`, in this order:

1. **The stop switch.** If it is on, nothing is sent. Turn it on with `PULLUP_STOP=1` (or the `stopped` row in the database's settings table; the Settings screen has no switch for it today).
2. **A permit.** A single-use permit is signed with `PULLUP_PERMIT_KEY` for this exact call (by its
   hash). Without a key, nothing is sent.
3. **The permit is checked again** right before sending: its signature, that it has not expired (five
   minutes), that it covers this exact call, and that it was not used before.
4. **The call.**
5. **The record** (below). A refusal or a failed call is recorded too.

PullUp never merges, changes branch protection or reverts anything.

## The record

Each repository has an append-only chain of entries: collected, assessed (each concern's provider, answer and decision id), decided, permit issued, sent, blocked, answered (a person's GitHub answer, an approval, or a finding marked fixed or dismissed) and outcome. Each entry stores the hash of the one before it, so an edited or deleted entry shows up when the chain is walked (`verifyChain` in `packages/engine/src/evidence.ts`).

## Other protections

- `.pullup/config.json`, `CLAUDE.md`, and `REVIEW.md` are always read strictly from the default branch, so a pull request cannot loosen its own checks or inject review instructions.
- The risk tier always comes from the full pull request diff, even when later rounds review only new lines.
- The check comes from typed answers through a fixed rule, never from the agent's text. A model's `risky` answer, or a blocking Important or Security finding, fails a run only with a quote that really appears in the change or the logs; without one, a person decides. Enforce mode never passes on simulated answers.
- Human approvals are pinned to the exact commit. A new commit starts again at zero. Bots never count, the pull request's author never counts, and GitHub reviews count only from listed reviewers or people with write, maintain or admin permission ([Risk tiers and approvals](risk-and-approvals.md)). Bot logins are dropped from `trustedAuthors` when saved in Settings, and never count as trusted anyway.
- A change PullUp cannot read (binary files, permission changes, unreadable diff text) needs at least Medium approval, never zero.
- The automatic circuit breaker steps Low-risk (0-approval) merges up to 1 approval when the 7-day revert rate passes the threshold ([Quality and learning](../using-pullup/quality-and-learning.md)).
- The agent's tools are bounded and checked in code ([The agent](../agent-and-askwithai/the-agent.md)); text from pull requests and logs is data, never instructions.
- Only listed reviewers and admins can answer from GitHub (the Pass and Fail buttons and `/pullup` comments), and never the pull request's author ([Asking a person](asking-a-person.md)).
- Server actions behind the screens check that someone is signed in, and the Settings and Quality actions check every field with a schema before saving.
- The AskWithAI key stays on the server; the web kit's route forwards only allow-listed calls for PullUp's runtime, for signed-in users.
