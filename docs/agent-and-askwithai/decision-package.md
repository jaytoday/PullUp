# The decision package

Back to [The agent and AskWithAI](README.md). Folder: `askwithai/`.

PullUp's domain knowledge lives in its repository as an AskWithAI decision package, reviewed like code:

| File | Contents |
|---|---|
| `runtime.yaml` | The input schema (including risk tier, trusted author, change surface, review depth, round number, and default-branch instructions), four questions (`merge_risk`, `ci_hygiene`, `bug_severity`, `security_risk`), deterministic hard-floor `rules`, risk-weighted `costMatrix`, tiers including `council`, `learning.precedentCache: true`, privacy, spend limits, and the revert connector |
| `rubrics/fast.md` | A short checklist per concern for the fast decision model (including flagging whole bug classes at once) |
| `rubrics/reasoning.md` | A senior reviewer's rules per concern for the reasoning model |
| `rubrics/security.md` | A reference rubric for security review (sign-in, permissions, payments, secrets, migrations, CI workflows), listed under `rubrics.references` |
| `tests/cases.jsonl` | 369 synthetic labeled cases from `pnpm generate-data` (splits: tune, holdout, and 50 hard cases) |

## Mistake costs and fixed rules

A wrong "safe" costs much more than a wrong "risky", and the cost grows with the blast radius (changed lines in sensitive paths):

| Question | Wrong "safe" costs | Wrong "risky" costs |
|---|---|---|
| `merge_risk` | $25 + $2 per sensitive line | $4 |
| `ci_hygiene` | $20 + $1 per sensitive line | $3 |
| `bug_severity` | $35 + $2 per sensitive line | $4 |
| `security_risk` | $80 + $4 per sensitive line | $5 |

Two fixed `rules:` send a case straight to a person before any model runs: a sensitive change while the circuit breaker is tripped, and a sensitive change of 20 or more lines by an author who is not trusted.

## Tiers

- **Precedent Cache** (`learning.precedentCache: true`): a concern AskWithAI has already settled is answered again for $0 instead of calling a model.
- **Fast** (Jev, `jev-1.13.0`) and **reasoning** (`gemini-3.1-pro-preview`): AskWithAI picks between them by the expected cost of a mistake.
- **Council**: several models vote (Gemini and Claude). Only switched on when the repository's review depth is **Deep**.
- **Person**: the repository's reviewers, with a 4-hour deadline. On timeout the answer falls back to `risky`, which keeps PullUp waiting for a person.

## Pushing it

```bash
npx askwithai push askwithai --runtime <owner>/ci-review
npx askwithai check askwithai --runtime <owner>/ci-review
```

The same package is AskWithAI's `ci-review` studio template ("Use template" creates the runtime with these cases; "Evaluate" benchmarks it). After changing it, copy the folder to AskWithAI's `templates/ci-review/`.
