# How PullUp works

Back to the [overview](../README.md).

These pages follow one pull request through PullUp: how a run is collected and decided, how many people must approve it, what happens on later commits, how a person steps in, and what keeps PullUp's own actions safe.

**Key points**

- **Plain code makes the final call.** AskWithAI and the agent only supply typed answers and evidence.
- **The risk tier sets the number of approvals** (0, 1 or 2), and an approval counts only on the commit it was given for.
- **Later commits get a lighter review**, and after the round limit a person decides.
- **Every step is recorded**, and every write to GitHub needs a signed single-use permit.

| Page | What it covers |
|---|---|
| [How a run works](how-a-run-works.md) | A run from the CI webhook to the posted check |
| [Risk tiers and approvals](risk-and-approvals.md) | Low, Medium and High; who may approve; approvals pinned to a commit |
| [Review rounds and findings](review-rounds-and-findings.md) | Diff-only review after round 1, duplicate findings, the round limit, resolving findings |
| [Asking a person](asking-a-person.md) | AskWithAI reviews, the Pass and Fail buttons, `/pullup` comments, missing facts |
| [Safety and the record](safety-and-records.md) | The governed sender, the tamper-evident record, other protections |
