# CLI, agent skill, and coding agent setup

You can connect Claude Code, Codex, Cursor, or another coding agent to PullUp so it handles continuous integration (CI) checks automatically after each push and lets you configure PullUp rules in plain English.

[Back to PullUp overview](../README.md)

## Quick install

1. **Install the PullUp skill** into Claude Code, Codex, Cursor, and other agents:

   ```bash
   npx skills add https://docs.pullup.ai
   ```

2. **Initialize `.pullup/config.json`** in your repository (starts safely in Report only mode and adds PullUp CI instructions to `CLAUDE.md`):

   ```bash
   npx @pullup/cli init --claude-md
   ```

3. **Optional — connect PullUp's stdio Model Context Protocol (MCP) server** for read and check tools:

   ```bash
   claude mcp add pullup -- npx -y @pullup/cli mcp
   ```

You can also click **Coding Agent Setup** in PullUp's top navigation bar (or in **Settings → Coding agent & CLI**) to copy a single-use prompt that connects your agent to your PullUp server with a scoped API key.

## Conversational configuration

Once the skill is installed, ask your coding agent in plain English:

- *"Set up PullUp in report-only mode for this repo"* → `npx @pullup/cli init --claude-md --json`
- *"Treat `src/billing/**` as sensitive and use deep review"* → `npx @pullup/cli config set --depth deep --add-sensitive-glob "src/billing/**" --json`
- *"Mark `auth.spec.ts` as known flaky"* → `npx @pullup/cli config set --add-flaky-test "auth.spec.ts" --json`
- *"Switch PullUp to enforce mode"* → `npx @pullup/cli config set --mode enforce --json`

## Automatic CI loop

After pushing commits or opening a pull request, your agent runs `npx @pullup/cli watch --json` (or `npx @pullup/cli check --json`) and follows the exit code:

- **Exit code `0`**: PullUp passed.
- **Exit code `1`**: Real breakage or verified-quote findings to fix. The agent fixes the root cause, pushes a new commit, and re-checks (up to PullUp's convergence round limit).
- **Exit code `2`**: Escalated and waiting for a human reviewer (`actionability: "waiting_for_human"`). The agent stops looping and gives you the PullUp review link.

## Working with Claude PR Steward

PullUp separates **gating** (deciding whether a pull request is safe to merge) from **fixing** (pushing commits to address failing checks or review findings). PullUp never pushes commits to your branches; instead, every PullUp GitHub check clearly separates **Next step (fixable by commit)** from **Next step (human required — do not push commits)** so external stewards like [Claude PR Steward](https://code.claude.com/docs/en/pr-steward) know exactly when to act and when to stop.

To give Claude PR Steward clean house rules for PullUp, save this file on your default branch at `.claude/skills/steward/SKILL.md`:

```markdown
---
name: steward
description: House rules for PR Steward in repositories gated by PullUp
user-invocable: false
disable-model-invocation: true
---

- On the PullUp GitHub check, work only on items listed under "Next step (fixable by commit)".
- When the PullUp check reports "Next step (human required — do not push commits)" or reaches its review round limit, stop and leave the pull request for a person.
- Never edit `.pullup/config.json`, `REVIEW.md`, `.claude/skills/**`, or `.github/workflows/**` unless a human reviewer explicitly asked for that change in a comment.
```

Because `.claude/skills/**`, `REVIEW.md`, `.pullup/**`, and `.github/workflows/**` are treated as **High-risk** paths in PullUp, any pull request or steward commit that modifies them always requires human approvals.

## Safety boundaries

- Scoped agent API keys (`pullup_...`) allow `read` and `config:write` only; they can never approve a pull request.
- PullUp always reads `.pullup/config.json`, `CLAUDE.md`, and `REVIEW.md` from the default branch, never from a pull-request branch.
- Local credentials are stored in `~/.config/pullup/config.json` with `0600` permissions and redacted from CLI output.
