# Asking a person

Back to [How PullUp works](README.md). Code: `src/server/pipeline.ts` (`answerFromGithub`, `refreshWaiting`).

AskWithAI owns reviews. When asking a person is worth its price (a wrong answer would cost more than the person's time), AskWithAI marks the decision `pending_review` and the concern waits. PullUp's check then says "Waiting for a person". In Enforce mode the check stays in progress with **Pass** and **Fail** buttons.

## Where a person answers

- **PullUp's Reviews screen**, "AskWithAI review queue" tab (or AskWithAI's own Reviews page): a keyboard queue. 1 or 2 picks `risky` or `safe`, `r` moves to the reason, Enter settles it.
- **The GitHub check's Pass or Fail button.**
- **A pull request comment:** `/pullup pass <reason>` or `/pullup fail <reason>`.

## Rules for GitHub answers

- Only a login on the config's `reviewers` list, or a repository **admin**, may answer. (A GitHub review approval is looser: write and maintain permission also count there. See [Risk tiers and approvals](risk-and-approvals.md).)
- Never a bot, and never the pull request's author.
- Only a run that is waiting can be answered. A comment applies to the pull request's newest run.

An accepted answer settles every open AskWithAI review on the run with the person's label (Fail means `risky`, Pass means `safe`). A concern with no AskWithAI review (a baseline provider, or a failed call) takes the answer directly, and that answer is reported to AskWithAI as an outcome when the decision has an AskWithAI id. A person's `risky` fails the concern without needing a quote.

**Pass also counts as that person's approval** of the commit when the risk tier needs approvals. A High-risk pull request still needs a second, different person.

## Answers given elsewhere

The worker re-reads every waiting decision each minute. So an answer given in AskWithAI, or a review deadline that passed (the fallback answer is `risky`, which keeps the run waiting for a person), updates the check without anyone touching PullUp.

## Missing facts (input requests)

A decision can also wait for a **fact**, for example "Is the failing test on the repository's known-flaky list?". The agent calls `answer_input_request`. PullUp works out the value from `.pullup/config.json` (today only `known_flaky`) and sends it, and the decision resumes. The agent cannot type a fact in itself. Facts PullUp cannot work out stay in the review queue for a person. A fact is used for that one decision only; it never becomes a label.
