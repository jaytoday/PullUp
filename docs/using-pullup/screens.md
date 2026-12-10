# Screens

Back to [Using PullUp](README.md). Built with the Astryx design system (Cyanotype theme, `lagoon` colors by default) and AskWithAI's web kit (`@askwithai/react`).

Each screen shows the essentials first. Details sit in tabs, collapsed cards, drawers and small "i" tooltips that explain terms such as risk tier, Council, round limit, Precedent Cache and risk probability in plain words.

## Public pages

- **`/`**: the landing page. A short walkthrough of four CI scenarios, the benefits, the three-step AskWithAI adoption, and links to AskWithAI.
- **`/login`**: email and password. The first account owns this PullUp; more sign-ups need `PULLUP_OPEN_SIGNUP=1`.

## `/runs`

One row per commit: pull request, check result, risk tier (Low, Medium, High), approvals as "valid / required", round as "N / limit", number of blocking findings, "$0 precedent" and "Council" badges, and when. A **Needs a person (round limit)** badge marks a run past its round limit. An **Outdated commit** badge marks older commits of a pull request.

The filter bar has **All**, **Needs human**, **Blocked** and **Reverted**. Needs human and Blocked count only each pull request's newest commit, since an older commit has been replaced.

With no runs, the empty state explains how to connect a repository. It mentions the Demo simulator only in demo mode.

## `/runs/[id]` (one run)

- **Header**: result, risk tier and round. A quieter second line shows the check mode, "$0 precedent", "Council" and "SYNTHETIC" when they apply.
- **Outdated commit notice**: on any commit that is not the pull request's newest, with a link to the newest run. Approve commit and Request changes are hidden there, because an approval only counts on the newest commit.
- **Banners**: the circuit breaker when it is active, the decision's reason, an error if the run could not be decided, and for a reverted pull request a **Promote to AskWithAI regression suite** button.
- **Approvals and evidence**: CI jobs, the description's Testing, Risk and How to revert sections, and the **Approve commit** and **Request changes** buttons. A note explains that each required approval must come from a different person, and that the author cannot approve their own change.
- **Blocking findings**: Important and Security findings with their quotes, and **Mark fixed** or **Dismiss with reason** (the reason must be typed before Dismiss is enabled). See [Review rounds and findings](../how-it-works/review-rounds-and-findings.md).
- **Explain this slice**: on request, a plain-language summary of the files the commit touches and its open problems, built from the diff. If nothing comes back, the button changes to **Try again**.
- **Collapsed cards**: **Non-blocking notes** (Nit and Pre-existing findings) and **Technical details** (each concern's risk probability from 0 to 1, the agent's steps, and the AskWithAI decisions for this commit).

## `/reviews`

- **Pull requests waiting** tab: a card for each pull request whose newest commit waits for approval or has an open blocking finding, with Approve commit and Request changes.
- **AskWithAI review queue** tab: the web kit's keyboard queue (1 or 2 to choose, `r` for a reason, Enter to settle). See [Asking a person](../how-it-works/asking-a-person.md).

## `/quality`

- **Demo simulator** bar (demo mode only) above the tabs ([Demo mode](../demo/demo-mode.md)).
- **Scorecard** tab: names the repository it shows, with a **Repository** picker when there is more than one (it sets `?repo=` in the address). It holds the **Improvement ready** banner when a learned rule is waiting, the circuit-breaker card, the **Human time** and **Safety guardrails** numbers, and the list of promoted regression cases. See [Quality and learning](quality-and-learning.md).
- **Runtime & Serving** tab: the web kit's serving-mode control (parity, shadow, active), quality panel, shadow comparison, and PullUp's own run counts.

With no repositories, the empty state explains how to connect one, and mentions the demo only in demo mode.

## `/settings`

Per repository: **Check mode** (Report only or Enforce), the approval counts per tier with an inline **Trusted authors** editor, **Review depth** (Quick, Standard, Deep), and whether `CLAUDE.md` and `REVIEW.md` were found on the default branch. A collapsed **Advanced** card holds the round limit, diff-only review after round 1, the revert-spike switch and threshold, and extra sensitive path patterns. A collapsed **Decision provider & connection** card shows the decision provider and the AskWithAI connection. See [Configuration](configuration.md).

## `/decisions`

The web kit's decision feed: every decision PullUp asked for, with its receipt (who answered, why, how sure, what it cost), and a way to report what really happened.

## When something goes wrong

- If a screen fails to load, it is replaced by "This screen could not load" with a **Try again** button; the navigation keeps working.
- Buttons that save something show a short message next to them when the save fails.
- The web kit talks to `/api/askwithai/[...path]`, which forwards only the kit's allowed calls for `PULLUP_RUNTIME`, and only for a signed-in user. The AskWithAI key never reaches the browser. Without AskWithAI configured, the kit areas say how to connect it.
