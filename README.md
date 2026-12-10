# PullUp

PullUp decides whether a pull request is ready to merge, after its CI finishes, and posts one GitHub check called **PullUp**:

1. **Something really broke → fail.** Plain code, no model call.
2. **Nothing tricky → pass the automated part.** Plain code, no model call.
3. **Something needs judgment → ask.** A small agent gathers the evidence and asks AskWithAI, a decision service, whether each concern (a flaky retry, deleted tests, a sensitive change) is risky or safe. A fixed rule turns the typed answers into the check.

Every pull request also gets a risk tier (Low, Medium or High) that sets how many people must approve it (0, 1 or 2). Approvals count only on the exact commit, never from bots, and never from the pull request's author.

PullUp is also the worked example of adopting AskWithAI in three steps: change the base address, watch in shadow, go active.

**Start here: [docs/README.md](docs/README.md).** The adoption runbook is [docs/agent-and-askwithai/adopting-askwithai.md](docs/agent-and-askwithai/adopting-askwithai.md).

## Quick start (demo mode, no GitHub App, no model keys)

```bash
pnpm install
cp .env.example .env.local          # set BETTER_AUTH_SECRET and PULLUP_PERMIT_KEY; PULLUP_DEMO=1
pnpm dev                            # http://localhost:3500, create the first account
pnpm test
```

Then open `/quality` and press **Play 10 pull requests**. With a local AskWithAI running, `pnpm demo` plays the whole adoption story on synthetic pull requests. See [docs/demo/demo-mode.md](docs/demo/demo-mode.md).
