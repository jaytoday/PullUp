import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseConfig, type Config, type ConfigInput } from "@pullup/engine/config";

export interface GitContext {
  isGitRepo: boolean;
  repo: string | null;
  branch: string | null;
  defaultBranch: string | null;
  headSha: string | null;
  workflows: Array<{ file: string; name: string }>;
}

function runGit(args: string[], cwd: string): string | null {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** Parse `owner/repo` from a GitHub HTTPS or SSH remote URL. */
export function parseGitHubRepoFromRemote(remote: string | null): string | null {
  if (!remote) return null;
  const cleaned = remote.trim().replace(/\.git$/i, "");
  const sshMatch = cleaned.match(/github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)$/i);
  if (sshMatch?.[1]) return sshMatch[1];
  return null;
}

/** Discover GitHub Actions workflows in `.github/workflows/`. */
export function detectWorkflows(cwd: string): Array<{ file: string; name: string }> {
  const dir = join(cwd, ".github", "workflows");
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir)
    .filter((f) => /\.(ya?ml)$/i.test(f))
    .sort();
  return entries.map((file) => {
    try {
      const text = readFileSync(join(dir, file), "utf8");
      const nameMatch = text.match(/^\s*name:\s*["']?([^"'\n#]+?)["']?\s*$/m);
      return { file, name: nameMatch?.[1]?.trim() || file.replace(/\.(ya?ml)$/i, "") };
    } catch {
      return { file, name: file.replace(/\.(ya?ml)$/i, "") };
    }
  });
}

export function detectGitContext(cwd: string): GitContext {
  const top = runGit(["rev-parse", "--show-toplevel"], cwd);
  const workflows = detectWorkflows(cwd);
  if (!top) {
    return { isGitRepo: false, repo: null, branch: null, defaultBranch: null, headSha: null, workflows };
  }
  const remote = runGit(["remote", "get-url", "origin"], cwd);
  const branch = runGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  const headSha = runGit(["rev-parse", "HEAD"], cwd);
  const originHead = runGit(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], cwd);
  const defaultBranch = originHead ? originHead.replace(/^origin\//, "") : "main";
  return {
    isGitRepo: true,
    repo: parseGitHubRepoFromRemote(remote),
    branch,
    defaultBranch,
    headSha,
    workflows,
  };
}

export function localConfigPath(cwd: string): string {
  return join(cwd, ".pullup", "config.json");
}

export function readLocalConfig(cwd: string): { exists: boolean; raw: unknown; parsed: Config | null; error: string | null } {
  const path = localConfigPath(cwd);
  if (!existsSync(path)) {
    return { exists: false, raw: null, parsed: null, error: null };
  }
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const parsed = parseConfig(raw);
    return { exists: true, raw, parsed, error: null };
  } catch (error) {
    return {
      exists: true,
      raw: null,
      parsed: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function writeLocalConfig(cwd: string, config: ConfigInput): { path: string; parsed: Config } {
  const parsed = parseConfig(config);
  const path = localConfigPath(cwd);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  return { path, parsed };
}

const CLAUDE_MD_SECTION = `## PullUp CI

PullUp manages pull-request continuous integration checks for this repository.

- After pushing commits or opening a pull request, run \`npx @pullup/cli watch --json\` (or \`npx @pullup/cli check --json\`) to inspect PullUp's verdict, risk tier, and any verified findings.
- Exit code \`0\` means CI passed; exit code \`1\` means there is a failure or verified finding to fix; exit code \`2\` means PullUp is waiting for a human reviewer (stop looping and summarize the review item for the user).
- Repository CI rules live in \`.pullup/config.json\` on the default branch. Never weaken \`.pullup/config.json\` on a feature branch to make a pull request pass.
`;

export function appendClaudeMdInstructions(cwd: string): { path: string; updated: boolean } {
  const path = join(cwd, "CLAUDE.md");
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (existing.includes("## PullUp CI")) {
    return { path, updated: false };
  }
  const next = existing.trim().length > 0 ? `${existing.trimEnd()}\n\n${CLAUDE_MD_SECTION}` : CLAUDE_MD_SECTION;
  writeFileSync(path, next, "utf8");
  return { path, updated: true };
}
