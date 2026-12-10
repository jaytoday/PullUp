# The agent and AskWithAI

Back to the [overview](../README.md).

When code spots a concern, PullUp's agent gathers evidence and asks a **decision provider** whether the concern is risky or safe. The provider is either a baseline model service (Jev or Gemini Decisions) or **AskWithAI**, which routes each question to a cheap model, a stronger model, a group of models, or a person, depending on what a mistake would cost. PullUp is also the worked example of adopting AskWithAI in small steps.

**Key points**

- **The agent decides what to look at, never the check.** Its tools are bounded and checked in code.
- **One function, three providers.** Switching provider is a setting, not a code change.
- **The domain knowledge is a package in the repository** (`askwithai/`), reviewed like code.
- **What really happened goes back to AskWithAI** (merged and kept, or reverted), so it can measure and improve.

| Page | What it covers |
|---|---|
| [Adopting AskWithAI](adopting-askwithai.md) | The runbook: describe the decision, swap the base address, shadow, SDK, active, improve |
| [The agent](the-agent.md) | Tools, limits and the four harnesses |
| [The decision step](decision-step.md) | `PULLUP_DECIDER`, the providers and the input PullUp sends |
| [The decision package](decision-package.md) | `runtime.yaml`, rubrics, mistake costs, tiers, test cases |
| [Outcomes](outcomes.md) | Merges, reverts and person answers reported back |
