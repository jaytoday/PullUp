---
name: pullup
description: Install, configure, and run PullUp CI merge-readiness checks from Claude Code, Codex, Cursor, or another coding agent. Use to set up PullUp in a repository, configure CI rules conversationally, watch pull-request checks after pushing, and act on verified findings without bypassing human approvals.
---

# PullUp CLI & CI Agent Skill

PullUp decides whether a pull request is ready to merge after continuous integration (CI) finishes. Plain code fails real breakage and passes routine changes immediately; when a change needs judgment (a flaky retry, deleted or weakened tests, or a sensitive path edit), PullUp gathers verified evidence, asks its AskWithAI decision runtime, and brings in a human reviewer only when it matters.

Use `npx @pullup/cli <command>` (or `pullup <command>` if installed globally) and always pass `--json` when parsing output programmatically.

## Quick Setup & Connection

1. Check local setup and server health:
   - `npx @pullup/cli doctor --json`
2. If the user gives you a single-use setup token from the PullUp website (`pu_tok_...`), exchange it once for a scoped API key (saved to `~/.config/pullup/config.json` with `0600` permissions):
   - `npx @pullup/cli auth exchange --token <token> --url <pullup-url> --json`
3. Initialize `.pullup/config.json` for this repository (starts safely in `report_only` mode):
   - `npx @pullup/cli init --claude-md --json`
   - Validate at any time with `npx @pullup/cli config validate --json`.

## Automatic CI Loop on Pull Requests

Whenever you push commits or open/update a pull request in a repository configured with PullUp:

1. Wait for PullUp's verdict on the current commit:
   - `npx @pullup/cli watch --json` (or `npx @pullup/cli check --json` for an immediate snapshot).
2. Act strictly on the exit code, `data.actionability`, and `data.roundsRemaining`:
   - **Exit code `0` (`actionability: "none"`):** Report that PullUp passed, along with the risk tier and check mode.
   - **Exit code `1` (`actionability: "fixable_by_commit"` or `"mixed"`):** Read `data.commitFixable` (hard failures and verified-quote findings). Fix only the `commitFixable` root causes, run local tests, push a new commit, and re-check. Stop immediately when `data.roundsRemaining === 0` so you never loop endlessly.
   - **Exit code `2` (`actionability: "waiting_for_human"`):** Stop looping immediately—do **not** push additional commits. Summarize `data.humanOnly` (required human approvals, round limit, or waiting concern) and give the user the PullUp run link so a human can settle it.

## Conversational Configuration

When the user asks in plain English to change how PullUp behaves, translate their request into `pullup config set`:

- *"Switch PullUp to enforce mode"* → `npx @pullup/cli config set --mode enforce --json`
- *"Keep it in report-only mode"* → `npx @pullup/cli config set --mode report_only --json`
- *"Use deep council review"* → `npx @pullup/cli config set --depth deep --json`
- *"Add alice as a trusted author for zero-human low-risk merges"* → `npx @pullup/cli config set --add-trusted-author alice --json`
- *"Treat `src/billing/**` as a sensitive path"* → `npx @pullup/cli config set --add-sensitive-glob "src/billing/**" --json`
- *"Mark `auth.spec.ts` as a known flaky test"* → `npx @pullup/cli config set --add-flaky-test "auth.spec.ts" --json`
- *"Inspect current CI settings"* → `npx @pullup/cli config get --json`
- *"Check our revert rate and circuit breaker"* → `npx @pullup/cli quality --json`

## Available Read & Inspection Commands

- `pullup status --json` — Server reachability, authentication status, and local git/config state.
- `pullup runs list --json` / `pullup runs show <id> --json` — Inspect recent runs, findings, and walkthroughs.
- `pullup reviews list --json` — List runs waiting for human approval.
- `pullup mcp` — Start a read/decide-only stdio Model Context Protocol server (`claude mcp add pullup -- npx -y @pullup/cli mcp`).
- `pullup help --json` — Machine-readable command catalog and exit codes.

## Safety Boundaries (Never Violate)

- **Never self-approve:** Agent API keys have `read` and `config:write` scopes only. Never attempt to approve your own pull request or impersonate a human reviewer.
- **Default-branch config rule:** PullUp always reads `.pullup/config.json`, `CLAUDE.md`, and `REVIEW.md` from the repository's default branch, never from a pull-request branch. Never edit `.pullup/config.json` on a feature branch to weaken checks for that pull request.
- **Keep secrets out of git and logs:** Never print or commit `pullup_...` API keys or `pu_tok_...` setup tokens.

## Related skill

For AskWithAI itself (Decision Runtimes, `@askwithai/sdk`, serving modes, reporting outcomes), install the public AskWithAI skills: `npx skills add AskWithAI/skills`.
