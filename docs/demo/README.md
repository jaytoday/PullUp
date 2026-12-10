# Demo

Back to the [overview](../README.md).

Demo mode lets you see every PullUp screen with no GitHub App and no paid model keys. It plays **synthetic** (made-up) pull requests through the real pipeline on a fake GitHub, and labels everything as synthetic or simulated. The same synthetic data drives a comparison of three ways to decide.

**Key points**

- **Turn it on with `PULLUP_DEMO=1`.** The first **Play** on `/quality` seeds four showcase pull requests that show Low, Medium and High risk, a second review round, a Council finding, an ignored bot approval and a revert.
- **Nothing here is a real measurement.** Demo engines show how the system behaves, not how good real models are.

| Page | What it covers |
|---|---|
| [Demo mode](demo-mode.md) | The showcase pull requests, the Demo simulator buttons, the synthetic data, `pnpm demo`, `pnpm demo:compare`, `pnpm parity`, `pnpm demo:evidence` |
| [Results](results.md) | The decision model alone, a reasoning model on everything, and AskWithAI routing, compared on simulated engines |
