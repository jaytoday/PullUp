#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCli, defineCommand, type CommandResult } from "@askwithai/cli-kit";
import { parseConfig, type ConfigInput } from "@pullup/engine/config";
import { z } from "zod";
import { pullupFetch, resolveConnection, saveConnection } from "./client";
import {
  appendClaudeMdInstructions,
  detectGitContext,
  localConfigPath,
  readLocalConfig,
  writeLocalConfig,
} from "./git";

const here = dirname(fileURLToPath(import.meta.url));

function loadBundledSkill(): string {
  const candidates = [
    join(here, "../../../skills/pullup/SKILL.md"),
    join(here, "../SKILL.md"),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  return "---\nname: pullup\ndescription: PullUp CI decision agent CLI skill\n---\n# PullUp CLI\n";
}

interface RemoteRun {
  id: string;
  repo: string;
  pull: number | null;
  title: string;
  headSha: string;
  state: "collecting" | "decided" | "waiting" | "error";
  result: "pass" | "fail" | "waiting" | null;
  reason: string | null;
  checkMode: string;
  riskTier: string | null;
  requiredApprovals: number;
  reviewRound: number;
  roundsRemaining?: number;
  actionability?: "none" | "fixable_by_commit" | "waiting_for_human" | "mixed";
  commitFixable?: Array<{ kind: string; summary: string; where?: string; quote?: string }>;
  humanOnly?: Array<{ kind: string; summary: string; where?: string; quote?: string }>;
  hardFailures?: unknown[];
  findings?: unknown[];
  concerns?: unknown[];
}

function summarizeRun(run: RemoteRun, baseUrl: string): CommandResult<RemoteRun> {
  const waiting = run.state === "waiting" || run.result === "waiting";
  const failed = run.state === "error" || run.result === "fail";
  const label = run.pull ? `${run.repo}#${run.pull}` : `${run.repo}@${run.headSha.slice(0, 7)}`;
  const verdict = waiting ? "waiting for human review" : run.result ?? run.state;
  const risk = run.riskTier ? ` · risk=${run.riskTier}` : "";
  const approvals = run.requiredApprovals > 0 ? ` · approvals=${run.requiredApprovals}` : "";
  const action = run.actionability && run.actionability !== "none" ? ` · actionability=${run.actionability}` : "";
  const rounds = run.roundsRemaining !== undefined ? ` · roundsRemaining=${run.roundsRemaining}` : "";
  const reason = run.reason ? ` — ${run.reason}` : "";
  const runUrl = `${baseUrl}/runs/${run.id}`;

  const nextSteps =
    run.actionability === "waiting_for_human" || (waiting && run.actionability !== "mixed")
      ? [`Human review required (do not push commits). Open ${runUrl} or comment "/pullup pass" on GitHub once verified.`]
      : failed || run.actionability === "fixable_by_commit" || run.actionability === "mixed"
        ? [
            `Inspect commitFixable items (hardFailures and verified findings), fix the root cause, push a new commit, and re-run "pullup watch --json".`,
            ...(run.roundsRemaining === 0 ? [`Round limit reached: stop pushing and ask a human to review at ${runUrl}.`] : []),
            `Run details: ${runUrl}`,
          ]
        : [`Run details: ${runUrl}`];

  return {
    ok: !failed,
    escalated: waiting,
    summary: `PullUp ${label}: ${verdict}${risk}${approvals}${action}${rounds}${reason}`,
    data: run,
    nextSteps,
  };
}

function splitCsv(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseBoolFlag(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const low = value.trim().toLowerCase();
    if (["1", "true", "on", "yes"].includes(low)) return true;
    if (["0", "false", "off", "no"].includes(low)) return false;
  }
  return undefined;
}

export const pullupCli = createCli({
  name: "pullup",
  version: "0.1.0",
  description: "PullUp CI decision agent CLI, skill, and stdio MCP server",
  skillMarkdown: loadBundledSkill(),
  doctorChecks: [
    {
      name: "git-repo",
      run: (_env, cwd) => {
        const git = detectGitContext(cwd);
        return {
          name: "git-repo",
          ok: git.isGitRepo,
          detail: git.isGitRepo
            ? `${git.repo ?? "local repo"} (branch=${git.branch ?? "unknown"}, default=${git.defaultBranch ?? "main"})`
            : "not inside a git repository",
        };
      },
    },
    {
      name: "workflows",
      run: (_env, cwd) => {
        const git = detectGitContext(cwd);
        return {
          name: "workflows",
          ok: git.workflows.length > 0,
          detail:
            git.workflows.length > 0
              ? `found ${git.workflows.length}: ${git.workflows.map((w) => w.name).join(", ")}`
              : "no .github/workflows/*.yml files found",
        };
      },
    },
    {
      name: "pullup-config",
      run: (_env, cwd) => {
        const cfg = readLocalConfig(cwd);
        if (!cfg.exists) {
          return {
            name: "pullup-config",
            ok: false,
            detail: `.pullup/config.json not found (run "pullup init" to create one)`,
          };
        }
        return {
          name: "pullup-config",
          ok: Boolean(cfg.parsed),
          detail: cfg.parsed
            ? `valid (.pullup/config.json, ${cfg.parsed.requiredWorkflows.length} required workflow(s), depth=${cfg.parsed.reviewDepth})`
            : `invalid .pullup/config.json: ${cfg.error}`,
        };
      },
    },
    {
      name: "pullup-connection",
      run: async (env) => {
        const conn = resolveConnection(env);
        let reachable = false;
        try {
          const res = await fetch(`${conn.url}/api/health`, { signal: AbortSignal.timeout(2000) });
          reachable = res.ok;
        } catch {
          reachable = false;
        }
        const keyNote = conn.apiKey ? `apiKey=${conn.apiKey} (via ${conn.source})` : "no API key configured";
        return {
          name: "pullup-connection",
          ok: reachable && Boolean(conn.apiKey),
          detail: `${conn.url} (${reachable ? "reachable" : "unreachable"}; ${keyNote})`,
        };
      },
    },
    {
      name: "agent-skill",
      run: (_env, cwd) => {
        const locations = [
          join(homedir(), ".claude", "skills", "pullup", "SKILL.md"),
          join(homedir(), ".agents", "skills", "pullup", "SKILL.md"),
          join(cwd, ".claude", "skills", "pullup", "SKILL.md"),
          join(cwd, ".agents", "skills", "pullup", "SKILL.md"),
        ];
        const found = locations.filter((p) => existsSync(p));
        return {
          name: "agent-skill",
          ok: found.length > 0,
          detail:
            found.length > 0
              ? `installed (${found[0]})`
              : `not installed yet (run "npx skills add https://docs.pullup.ai" or "pullup skill install --agent claude-code")`,
        };
      },
    },
  ],
  commands: [
    defineCommand({
      name: "status",
      description: "Show PullUp server reachability, authentication status, and local repository state",
      safety: "read",
      inputSchema: z.object({ url: z.string().optional() }),
      examples: ["pullup status", "pullup status --json"],
      run: async (input, ctx) => {
        const conn = resolveConnection(ctx.env, input.url);
        const git = detectGitContext(ctx.cwd);
        const localCfg = readLocalConfig(ctx.cwd);
        let serverReachable = false;
        try {
          const res = await fetch(`${conn.url}/api/health`, { signal: AbortSignal.timeout(2000) });
          serverReachable = res.ok;
        } catch {
          serverReachable = false;
        }
        return {
          summary: `PullUp (${conn.url}): server ${serverReachable ? "reachable" : "not running"}, auth=${conn.apiKey ? "configured" : "missing"}, repo=${git.repo ?? "none"}, localConfig=${localCfg.parsed ? "valid" : localCfg.exists ? "invalid" : "missing"}`,
          data: {
            url: conn.url,
            serverReachable,
            authenticated: Boolean(conn.apiKey),
            authSource: conn.source,
            git,
            localConfigValid: Boolean(localCfg.parsed),
          },
        };
      },
    }),

    defineCommand({
      name: "auth exchange",
      description: "Exchange a single-use 15-minute setup token from PullUp for a scoped API key",
      safety: "mutate",
      inputSchema: z.object({
        token: z.string().min(1).describe("Single-use pu_tok_... setup token"),
        url: z.string().optional().describe("PullUp server URL"),
        agent: z.string().optional().describe("Agent name, e.g. claude-code"),
      }),
      examples: ["pullup auth exchange --token pu_tok_... --url https://pullup.ai --json"],
      run: async (input, ctx): Promise<CommandResult> => {
        const conn = resolveConnection(ctx.env, input.url);
        if (ctx.dryRun) {
          return {
            summary: `Dry run: would exchange setup token against ${conn.url}/api/v1/onboarding/token/exchange and save key to ~/.config/pullup/config.json.`,
            data: { dryRun: true, url: conn.url },
          };
        }
        const res = await pullupFetch<{ apiKey: string; prefix: string; scopes: string[]; baseUrl?: string }>(
          conn,
          "/api/v1/onboarding/token/exchange",
          {
            method: "POST",
            authHeader: `Bearer ${input.token.trim()}`,
            body: { agent: input.agent ?? "claude-code" },
          },
        );
        if (!res.ok || !res.data?.apiKey) {
          return { ok: false, summary: `Could not exchange setup token: ${res.error ?? "unknown error"}` };
        }
        const savedUrl = (res.data.baseUrl || conn.url).replace(/\/+$/, "");
        const configPath = saveConnection({ url: savedUrl, apiKey: res.data.apiKey }, ctx.env);
        return {
          summary: `Connected to PullUp (${savedUrl}). Saved scoped API key (${res.data.prefix}…) to ${configPath} (0600).`,
          data: { url: savedUrl, prefix: res.data.prefix, scopes: res.data.scopes, configPath },
          nextSteps: [`Run "pullup doctor --json" to verify your repository setup.`],
        };
      },
    }),

    defineCommand({
      name: "init",
      description: "Create .pullup/config.json from detected GitHub Actions workflows and optionally add PullUp instructions to CLAUDE.md",
      safety: "mutate",
      inputSchema: z.object({
        workflows: z.string().optional().describe("Comma-separated required workflow names"),
        depth: z.enum(["quick", "standard", "deep"]).optional().describe("Review depth (quick, standard, deep)"),
        trustedAuthors: z.string().optional().describe("Comma-separated GitHub logins for low-risk 0-human merges"),
        claudeMd: z.boolean().optional().describe("Append a PullUp CI section to CLAUDE.md"),
      }),
      examples: ["pullup init --json", "pullup init --claude-md --dry-run"],
      run: async (input, ctx): Promise<CommandResult> => {
        const git = detectGitContext(ctx.cwd);
        const existing = readLocalConfig(ctx.cwd);
        const requestedWorkflows = splitCsv(input.workflows);
        const requiredWorkflows =
          requestedWorkflows.length > 0
            ? requestedWorkflows
            : existing.parsed?.requiredWorkflows.length
              ? existing.parsed.requiredWorkflows
              : git.workflows.length > 0
                ? git.workflows.map((w) => w.name)
                : ["CI"];

        const draft: ConfigInput = {
          ...(existing.parsed ?? {}),
          requiredWorkflows,
          ...(input.depth ? { reviewDepth: input.depth } : {}),
          ...(input.trustedAuthors ? { trustedAuthors: splitCsv(input.trustedAuthors) } : {}),
        };
        const validated = parseConfig(draft);

        if (ctx.dryRun) {
          return {
            summary: `Dry run: would write ${localConfigPath(ctx.cwd)} with requiredWorkflows=[${validated.requiredWorkflows.join(", ")}]`,
            data: { dryRun: true, path: localConfigPath(ctx.cwd), config: validated },
          };
        }

        const written = writeLocalConfig(ctx.cwd, validated);
        let claudeMdResult: { path: string; updated: boolean } | null = null;
        if (input.claudeMd) {
          claudeMdResult = appendClaudeMdInstructions(ctx.cwd);
        }

        const notes: string[] = [];
        if (git.branch && git.defaultBranch && git.branch !== git.defaultBranch) {
          notes.push(
            `You are on branch "${git.branch}". PullUp always reads .pullup/config.json from the default branch ("${git.defaultBranch}"), so merge this file there for it to take effect.`,
          );
        }
        notes.push(`PullUp starts every repository in Report only mode. Run "pullup config set --mode enforce" when ready.`);

        return {
          summary: `Wrote ${written.path} (${written.parsed.requiredWorkflows.join(", ")})${claudeMdResult?.updated ? " and updated CLAUDE.md" : ""}.`,
          data: { path: written.path, config: written.parsed, claudeMd: claudeMdResult },
          nextSteps: notes,
        };
      },
    }),

    defineCommand({
      name: "config validate",
      description: "Validate .pullup/config.json against PullUp's schema and local GitHub Actions workflows",
      safety: "read",
      inputSchema: z.object({}),
      examples: ["pullup config validate --json"],
      run: async (_input, ctx) => {
        const cfg = readLocalConfig(ctx.cwd);
        if (!cfg.exists) {
          return {
            ok: false,
            summary: `No .pullup/config.json found at ${localConfigPath(ctx.cwd)}.`,
            nextSteps: [`Run "pullup init" to generate one.`],
          };
        }
        if (!cfg.parsed) {
          return { ok: false, summary: `Invalid .pullup/config.json: ${cfg.error}` };
        }
        const git = detectGitContext(ctx.cwd);
        const knownNames = new Set(git.workflows.map((w) => w.name));
        const missingWorkflows =
          git.workflows.length > 0 ? cfg.parsed.requiredWorkflows.filter((w) => !knownNames.has(w)) : [];

        return {
          ok: true,
          summary:
            missingWorkflows.length > 0
              ? `.pullup/config.json is valid, with warning: requiredWorkflows not matched in .github/workflows/: ${missingWorkflows.join(", ")}`
              : `.pullup/config.json is valid (${cfg.parsed.requiredWorkflows.length} required workflow(s), depth=${cfg.parsed.reviewDepth}).`,
          data: { path: localConfigPath(ctx.cwd), config: cfg.parsed, missingWorkflows },
        };
      },
    }),

    defineCommand({
      name: "config get",
      description: "Read local .pullup/config.json and live PullUp server settings for this repository",
      safety: "read",
      inputSchema: z.object({
        repo: z.string().optional().describe("Repository full name (owner/repo); auto-detected from git origin"),
        url: z.string().optional(),
      }),
      examples: ["pullup config get --json", "pullup config get --repo acme/app --json"],
      run: async (input, ctx) => {
        const git = detectGitContext(ctx.cwd);
        const repo = input.repo?.trim() || git.repo;
        const local = readLocalConfig(ctx.cwd);
        const conn = resolveConnection(ctx.env, input.url);
        let remote: Record<string, unknown> | null = null;
        let remoteNote = "not queried";

        if (repo && conn.apiKey) {
          const res = await pullupFetch<{ repo: Record<string, unknown> }>(conn, `/api/v1/repos/${repo}/settings`);
          if (res.ok && res.data?.repo) {
            remote = res.data.repo;
            remoteNote = `loaded from ${conn.url}`;
          } else {
            remoteNote = res.error ?? "unavailable";
          }
        } else if (!conn.apiKey) {
          remoteNote = "no API key configured";
        }

        return {
          summary: `Config for ${repo ?? "current workspace"}: local=${local.parsed ? "valid" : local.exists ? "invalid" : "missing"}, server=${remoteNote}`,
          data: { repo, local: local.parsed, localError: local.error, server: remote, serverNote: remoteNote },
        };
      },
    }),

    defineCommand({
      name: "config set",
      description: "Update PullUp repository settings locally (.pullup/config.json) and/or on the PullUp server",
      safety: "mutate",
      inputSchema: z.object({
        repo: z.string().optional().describe("Repository full name (owner/repo)"),
        target: z.enum(["local", "server", "both"]).optional().describe("Where to apply changes (default: both when connected)"),
        mode: z.enum(["report_only", "enforce"]).optional().describe("Check mode: report_only or enforce"),
        depth: z.enum(["quick", "standard", "deep"]).optional().describe("Review depth: quick, standard, or deep"),
        addTrustedAuthor: z.string().optional().describe("GitHub login to add to trustedAuthors"),
        removeTrustedAuthor: z.string().optional().describe("GitHub login to remove from trustedAuthors"),
        addSensitiveGlob: z.string().optional().describe("Glob pattern to add to extraSensitiveGlobs"),
        addFlakyTest: z.string().optional().describe("Test name to add to flaky.knownTests"),
        maxRounds: z.union([z.number(), z.string()]).optional().describe("Maximum automated review rounds (1-10)"),
        diffOnly: z.union([z.boolean(), z.string()]).optional().describe("Inspect only newly changed lines after round 1"),
        circuitBreaker: z.union([z.boolean(), z.string()]).optional().describe("Enable or disable revert-spike circuit breaker"),
        revertThreshold: z.union([z.number(), z.string()]).optional().describe("Revert-rate threshold (0.01-0.5 or percentage 1-50)"),
        url: z.string().optional(),
      }),
      examples: [
        "pullup config set --mode enforce --json",
        "pullup config set --depth deep --add-sensitive-glob 'src/billing/**' --json",
        "pullup config set --add-flaky-test 'auth.spec.ts' --json",
      ],
      run: async (input, ctx): Promise<CommandResult> => {
        const git = detectGitContext(ctx.cwd);
        const repo = input.repo?.trim() || git.repo;
        const conn = resolveConnection(ctx.env, input.url);
        const target = input.target ?? (conn.apiKey && repo ? "both" : "local");

        const serverPatch: Record<string, unknown> = {};
        if (input.mode) serverPatch.checkMode = input.mode;
        if (input.depth) serverPatch.reviewDepth = input.depth;
        if (input.maxRounds !== undefined) serverPatch.maxRounds = Number(input.maxRounds);
        const diffOnly = parseBoolFlag(input.diffOnly);
        if (diffOnly !== undefined) serverPatch.diffOnlyAfterRound1 = diffOnly;
        const cb = parseBoolFlag(input.circuitBreaker);
        if (cb !== undefined) serverPatch.circuitBreakerEnabled = cb;
        if (input.revertThreshold !== undefined) {
          const n = Number(input.revertThreshold);
          serverPatch.revertRateThreshold = n > 1 ? n / 100 : n;
        }

        const localRead = readLocalConfig(ctx.cwd);
        const localBase: ConfigInput = localRead.parsed ?? {
          requiredWorkflows: git.workflows.length > 0 ? git.workflows.map((w) => w.name) : ["CI"],
        };
        const nextLocal = parseConfig(localBase);

        if (input.depth) nextLocal.reviewDepth = input.depth;
        if (input.addTrustedAuthor) {
          const login = input.addTrustedAuthor.trim().replace(/^@/, "");
          if (login && !nextLocal.trustedAuthors.includes(login)) nextLocal.trustedAuthors.push(login);
        }
        if (input.removeTrustedAuthor) {
          const login = input.removeTrustedAuthor.trim().replace(/^@/, "");
          nextLocal.trustedAuthors = nextLocal.trustedAuthors.filter((a) => a !== login);
        }
        if (input.addSensitiveGlob) {
          const glob = input.addSensitiveGlob.trim();
          if (glob && !nextLocal.sensitivePaths.extraGlobs.includes(glob)) {
            nextLocal.sensitivePaths.extraGlobs.push(glob);
          }
        }
        if (input.addFlakyTest) {
          const testName = input.addFlakyTest.trim();
          if (testName && !nextLocal.flaky.knownTests.includes(testName)) {
            nextLocal.flaky.knownTests.push(testName);
          }
        }
        if (input.maxRounds !== undefined) nextLocal.convergence.maxRounds = Math.min(10, Math.max(1, Math.round(Number(input.maxRounds))));
        if (diffOnly !== undefined) nextLocal.convergence.diffOnlyAfterRound1 = diffOnly;
        if (cb !== undefined) nextLocal.circuitBreaker.enabled = cb;
        if (serverPatch.revertRateThreshold !== undefined) {
          nextLocal.circuitBreaker.revertRateThreshold = Number(serverPatch.revertRateThreshold);
        }

        if (input.addTrustedAuthor || input.removeTrustedAuthor) {
          serverPatch.trustedAuthors = nextLocal.trustedAuthors;
        }
        if (input.addSensitiveGlob) {
          serverPatch.extraSensitiveGlobs = nextLocal.sensitivePaths.extraGlobs;
        }

        if (ctx.dryRun) {
          return {
            summary: `Dry run: would apply PullUp config update (target=${target}).`,
            data: { dryRun: true, target, repo, localConfig: nextLocal, serverPatch },
          };
        }

        const results: { local?: string; server?: unknown } = {};
        const notes: string[] = [];

        if (target === "local" || target === "both") {
          const written = writeLocalConfig(ctx.cwd, nextLocal);
          results.local = written.path;
          if (git.branch && git.defaultBranch && git.branch !== git.defaultBranch) {
            notes.push(
              `Updated ${written.path} on branch "${git.branch}". PullUp reads .pullup/config.json strictly from "${git.defaultBranch}", so merge this change to the default branch for it to apply.`,
            );
          }
        }

        if ((target === "server" || target === "both") && Object.keys(serverPatch).length > 0) {
          if (!repo) {
            return { ok: false, summary: "Pass --repo owner/repo to update server settings outside a git repository." };
          }
          if (!conn.apiKey) {
            return {
              ok: false,
              summary: "No PullUp API key configured. Run \"pullup auth exchange --token <token>\" first.",
            };
          }
          const res = await pullupFetch<Record<string, unknown>>(conn, `/api/v1/repos/${repo}/settings`, {
            method: "PATCH",
            body: serverPatch,
          });
          if (!res.ok) {
            return { ok: false, summary: `Server settings update failed: ${res.error}` };
          }
          results.server = res.data;
        }

        return {
          summary: `Updated PullUp settings (${Object.keys(results).join(" + ") || "no server-side fields changed"}).`,
          data: { repo, target, results, localConfig: nextLocal, serverPatch },
          nextSteps: notes.length > 0 ? notes : undefined,
        };
      },
    }),

    defineCommand({
      name: "check",
      description: "Inspect the PullUp run for the current commit or pull request (exit 0=pass, 1=fail, 2=waiting for human)",
      safety: "decide",
      inputSchema: z.object({
        repo: z.string().optional().describe("Repository full name (owner/repo)"),
        pr: z.union([z.number(), z.string()]).optional().describe("Pull request number"),
        sha: z.string().optional().describe("Commit SHA prefix"),
        url: z.string().optional(),
      }),
      examples: ["pullup check --json", "pullup check --pr 42 --json"],
      run: async (input, ctx): Promise<CommandResult> => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return {
            ok: false,
            summary: "No PullUp API key configured. Connect PullUp via Coding Agent Setup or set PULLUP_API_KEY.",
          };
        }
        const git = detectGitContext(ctx.cwd);
        const repo = input.repo?.trim() || git.repo;
        const params = new URLSearchParams();
        if (repo) params.set("repo", repo);
        if (input.pr !== undefined) params.set("pr", String(input.pr));
        else if (input.sha) params.set("sha", input.sha);
        else if (git.headSha) params.set("sha", git.headSha);
        params.set("limit", "1");

        const res = await pullupFetch<{ runs: RemoteRun[] }>(conn, `/api/v1/runs?${params.toString()}`);
        if (!res.ok || !res.data) {
          return { ok: false, summary: `Could not fetch PullUp run: ${res.error ?? "unknown error"}` };
        }
        const run = res.data.runs[0];
        if (!run) {
          return {
            ok: true,
            summary: `No PullUp run found yet for ${repo ?? "current repo"}${input.pr ? `#${input.pr}` : git.headSha ? `@${git.headSha.slice(0, 7)}` : ""}.`,
            data: { run: null },
            nextSteps: [`Push your commit or wait for GitHub Actions to finish, then run "pullup watch --json".`],
          };
        }
        return summarizeRun(run, conn.url);
      },
    }),

    defineCommand({
      name: "watch",
      description: "Wait for the current commit or pull request's PullUp run to finish and return its verdict",
      safety: "read",
      inputSchema: z.object({
        repo: z.string().optional(),
        pr: z.union([z.number(), z.string()]).optional(),
        sha: z.string().optional(),
        timeout: z.union([z.number(), z.string()]).optional().describe("Max seconds to wait (default 180)"),
        interval: z.union([z.number(), z.string()]).optional().describe("Poll interval in seconds (default 5)"),
        url: z.string().optional(),
      }),
      examples: ["pullup watch --json", "pullup watch --pr 42 --timeout 120 --json"],
      run: async (input, ctx): Promise<CommandResult> => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return { ok: false, summary: "No PullUp API key configured. Run \"pullup auth exchange\" or set PULLUP_API_KEY." };
        }
        const git = detectGitContext(ctx.cwd);
        const repo = input.repo?.trim() || git.repo;
        const timeoutMs = Math.max(1, Number(input.timeout ?? 180)) * 1000;
        const intervalMs = Math.max(1, Number(input.interval ?? 5)) * 1000;
        const deadline = Date.now() + timeoutMs;

        const params = new URLSearchParams();
        if (repo) params.set("repo", repo);
        if (input.pr !== undefined) params.set("pr", String(input.pr));
        else if (input.sha) params.set("sha", input.sha);
        else if (git.headSha) params.set("sha", git.headSha);
        params.set("limit", "1");

        while (true) {
          const res = await pullupFetch<{ runs: RemoteRun[] }>(conn, `/api/v1/runs?${params.toString()}`);
          if (!res.ok || !res.data) {
            return { ok: false, summary: `Could not poll PullUp: ${res.error ?? "unknown error"}` };
          }
          const run = res.data.runs[0];
          if (run && run.state !== "collecting") {
            return summarizeRun(run, conn.url);
          }
          if (Date.now() >= deadline) {
            return {
              ok: false,
              summary: `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for PullUp to finish.`,
              data: { run: run ?? null },
            };
          }
          await new Promise((r) => setTimeout(r, intervalMs));
        }
      },
    }),

    defineCommand({
      name: "runs list",
      description: "List recent PullUp runs for this repository or workspace",
      safety: "read",
      inputSchema: z.object({
        repo: z.string().optional(),
        state: z.enum(["collecting", "decided", "waiting", "error"]).optional(),
        limit: z.union([z.number(), z.string()]).optional(),
        url: z.string().optional(),
      }),
      examples: ["pullup runs list --json", "pullup runs list --state waiting --json"],
      run: async (input, ctx) => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return { ok: false, summary: "No PullUp API key configured." };
        }
        const params = new URLSearchParams();
        if (input.repo) params.set("repo", input.repo);
        if (input.state) params.set("state", input.state);
        if (input.limit) params.set("limit", String(input.limit));
        const res = await pullupFetch<{ runs: RemoteRun[] }>(conn, `/api/v1/runs?${params.toString()}`);
        if (!res.ok || !res.data) {
          return { ok: false, summary: `Could not list runs: ${res.error ?? "unknown error"}` };
        }
        return {
          summary: `Found ${res.data.runs.length} PullUp run(s).`,
          data: res.data,
        };
      },
    }),

    defineCommand({
      name: "runs show",
      description: "Show full details, findings, verified quotes, and walkthrough for one PullUp run",
      safety: "read",
      inputSchema: z.object({
        target: z.string().min(1).describe("Run ID"),
        url: z.string().optional(),
      }),
      examples: ["pullup runs show <run-id> --json"],
      run: async (input, ctx) => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return { ok: false, summary: "No PullUp API key configured." };
        }
        const res = await pullupFetch<{ run: RemoteRun }>(conn, `/api/v1/runs/${encodeURIComponent(input.target)}`);
        if (!res.ok || !res.data?.run) {
          return { ok: false, summary: `Could not load run "${input.target}": ${res.error ?? "not found"}` };
        }
        return summarizeRun(res.data.run, conn.url);
      },
    }),

    defineCommand({
      name: "reviews list",
      description: "List PullUp runs waiting on a human reviewer (read-only; agents never self-approve)",
      safety: "read",
      inputSchema: z.object({
        repo: z.string().optional(),
        url: z.string().optional(),
      }),
      examples: ["pullup reviews list --json"],
      run: async (input, ctx) => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return { ok: false, summary: "No PullUp API key configured." };
        }
        const query = input.repo ? `?repo=${encodeURIComponent(input.repo)}` : "";
        const res = await pullupFetch<{ reviews: RemoteRun[] }>(conn, `/api/v1/reviews${query}`);
        if (!res.ok || !res.data) {
          return { ok: false, summary: `Could not list waiting reviews: ${res.error ?? "unknown error"}` };
        }
        return {
          summary:
            res.data.reviews.length === 0
              ? "No PullUp runs are waiting for human review."
              : `${res.data.reviews.length} PullUp run(s) waiting for human review.`,
          data: res.data,
          nextSteps:
            res.data.reviews.length > 0
              ? [`Open ${conn.url}/reviews so a human reviewer can settle waiting pull requests.`]
              : undefined,
        };
      },
    }),

    defineCommand({
      name: "quality",
      description: "Show PullUp's Human Time vs. Safety Guardrails quality scorecard and circuit-breaker status",
      safety: "read",
      inputSchema: z.object({
        repo: z.string().optional(),
        url: z.string().optional(),
      }),
      examples: ["pullup quality --json"],
      run: async (input, ctx) => {
        const conn = resolveConnection(ctx.env, input.url);
        if (!conn.apiKey) {
          return { ok: false, summary: "No PullUp API key configured." };
        }
        const git = detectGitContext(ctx.cwd);
        const repo = input.repo?.trim() || git.repo;
        const query = repo ? `?repo=${encodeURIComponent(repo)}` : "";
        const res = await pullupFetch<{ scorecard: Record<string, unknown> }>(conn, `/api/v1/quality${query}`);
        if (!res.ok || !res.data) {
          return { ok: false, summary: `Could not load quality scorecard: ${res.error ?? "unknown error"}` };
        }
        return {
          summary: `Loaded PullUp quality scorecard${repo ? ` for ${repo}` : ""}.`,
          data: res.data.scorecard,
        };
      },
    }),
  ],
});

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  pullupCli.run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
