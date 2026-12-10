# Development

Back to the [overview](../README.md).

How to run PullUp on your machine, connect a GitHub App, run the checks, and find your way around the code.

**Key points**

- **Demo mode needs no GitHub App and no model keys.** `PULLUP_DEMO=1` is enough to see every screen.
- **`pnpm test` needs no network**; the browser tests need an AskWithAI checkout in `ASKWITHAI_REPO`.
- **The decision rules are pure code** in `packages/engine`, so they are easy to test on their own.

| Page | What it covers |
|---|---|
| [Running and testing](running-and-testing.md) | Running locally, GitHub App setup, unit tests, browser tests, lint |
| [Code layout](code-layout.md) | Where each part of the code lives |
