# Using PullUp

Back to the [overview](../README.md).

These pages describe what you see and what you can change: the screens, the configuration file and Settings, and the Quality screen with its circuit breaker and learning loops.

**Key points**

- **Every repository starts in Report only**, so trying PullUp never blocks a merge. Switch to Enforce in Settings.
- **Rules live in `.pullup/config.json` on the default branch**; Settings layers a few per-repository choices on top.
- **The Quality screen weighs time saved against safety**, and tightens Low-risk approvals by itself when reverts spike.

| Page | What it covers |
|---|---|
| [Screens](screens.md) | Runs, one run, Reviews, Quality, Settings, Decisions, and error screens |
| [Configuration](configuration.md) | `.pullup/config.json`, repository instructions, Settings, environment variables |
| [Quality and learning](quality-and-learning.md) | The scorecard, the circuit breaker, regression promotion, learned improvements |
