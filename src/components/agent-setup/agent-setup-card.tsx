"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AGENT_IDS,
  AGENT_LABELS,
  buildCodingAgentPrompt,
  type AgentId,
} from "@askwithai/cli-kit/handoff";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Heading } from "@astryxdesign/core/Heading";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Step, Stepper } from "@astryxdesign/core/Stepper";
import { Text } from "@astryxdesign/core/Text";

const PULLUP_DOCS_URL = "https://docs.pullup.ai";
const PULLUP_CLI_PACKAGE = "@pullup/cli";
const INSTALL_SKILL_COMMAND = `npx skills add ${PULLUP_DOCS_URL}`;

const AGENT_OPTIONS: Array<{ value: AgentId; label: string }> = AGENT_IDS.map((id) => ({
  value: id,
  label: AGENT_LABELS[id],
}));

interface CreatedHandoff {
  id: string;
  token: string;
  kind: "setup" | "configure";
  expiresAt: string;
}

interface HandoffStatus {
  id: string;
  kind: "setup" | "configure";
  connected: boolean;
  connectedAt: string | null;
  connectedAgent: string | null;
  expired: boolean;
  events: Array<{ at: string; step: string; detail: string }>;
}

function mcpCommandFor(agent: AgentId): string {
  if (agent === "codex") return `codex mcp add pullup -- npx -y ${PULLUP_CLI_PACKAGE} mcp`;
  if (agent === "cursor") return `npx -y ${PULLUP_CLI_PACKAGE} mcp  # add to .cursor/mcp.json`;
  if (agent === "mcp") return `npx -y ${PULLUP_CLI_PACKAGE} mcp`;
  return `claude mcp add pullup -- npx -y ${PULLUP_CLI_PACKAGE} mcp`;
}

/**
 * PullUp Coding Agent Setup card (Astryx UI) backed by `@askwithai/cli-kit/handoff`.
 * - `mode="public"`: instant copy-to-prompt + `npx skills add` for the landing page.
 * - `mode="handoff"`: mints a single-use 15-minute setup token and polls live connection status.
 */
export function AgentSetupCard({
  mode = "public",
  docsUrl = PULLUP_DOCS_URL,
  onClose,
}: {
  mode?: "public" | "handoff";
  docsUrl?: string;
  onClose?: () => void;
}) {
  const [agent, setAgent] = useState<AgentId>("claude-code");
  const [handoff, setHandoff] = useState<CreatedHandoff | null>(null);
  const [status, setStatus] = useState<HandoffStatus | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const issueToken = useCallback(async () => {
    if (mode !== "handoff") return;
    setError(null);
    setHandoff(null);
    setStatus(null);
    try {
      const res = await fetch("/api/handoff", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "setup" }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not create setup token (HTTP ${res.status}).`);
      }
      setHandoff((await res.json()) as CreatedHandoff);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [mode]);

  useEffect(() => {
    if (mode === "handoff") void issueToken();
  }, [mode, issueToken]);

  useEffect(() => {
    if (mode !== "handoff" || !handoff) return;
    let cancelled = false;
    const poll = () => {
      fetch(`/api/handoff/${handoff.id}`)
        .then((res) => (res.ok ? (res.json() as Promise<HandoffStatus>) : null))
        .then((s) => {
          if (!cancelled && s) setStatus(s);
        })
        .catch(() => undefined);
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mode, handoff]);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://pullup.ai";
  const agentName = AGENT_LABELS[agent];

  const prompt = useMemo(() => {
    if (mode === "handoff" && !handoff) return "";
    return buildCodingAgentPrompt({
      appName: "pullup",
      displayName: "PullUp",
      agent,
      origin,
      docsUrl,
      cliPackage: PULLUP_CLI_PACKAGE,
      token: mode === "handoff" ? handoff?.token : undefined,
      steps: [
        `Inspect this repository's GitHub Actions workflows and run \`npx ${PULLUP_CLI_PACKAGE} init --claude-md --json\` so PullUp starts safely in Report only mode and CLAUDE.md records the PullUp CI workflow.`,
        `Run \`npx ${PULLUP_CLI_PACKAGE} doctor --json\` to verify the configuration and report what you set up.`,
        `From now on, whenever you push commits or open a pull request, run \`npx ${PULLUP_CLI_PACKAGE} watch --json\`. Fix verified findings automatically if exit code is 1, and stop and summarize for me if exit code is 2 (waiting for a human reviewer).`,
      ],
    });
  }, [mode, handoff, agent, origin, docsUrl]);

  const copyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts.
    }
  };

  const activeStep = status?.connected ? 1 : 0;

  return (
    <Card padding={5} data-testid="pullup-agent-setup-card">
      <VStack gap={4}>
        <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
          <VStack gap={1}>
            <HStack gap={1} vAlign="center">
              <Heading level={3}>Paste this into {agentName}</Heading>
              {mode === "handoff" && (
                <InfoTip
                  size="sm"
                  label="Setup token"
                  content="Single-use token valid for 15 minutes. Your agent exchanges it once for a scoped API key that can read runs and update config, never self-approve."
                />
              )}
            </HStack>
            <Text color="secondary">
              Copy the prompt, paste it into {agentName}, and let it set up PullUp and handle CI automatically.
            </Text>
          </VStack>
          <Selector
            label="Coding agent"
            value={agent}
            options={AGENT_OPTIONS}
            onChange={(v) => setAgent(v as AgentId)}
            data-testid="pullup-agent-picker"
          />
        </HStack>

        {error && <Banner status="error" title={error} />}
        {status?.expired && (
          <VStack gap={2}>
            <Banner status="warning" title="This setup token expired after 15 minutes." />
            <div>
              <Button label="Generate a fresh prompt" size="sm" variant="secondary" onClick={() => void issueToken()} />
            </div>
          </VStack>
        )}

        {mode === "handoff" && !handoff ? (
          <Skeleton height={140} />
        ) : (
          <VStack gap={2}>
            <CodeBlock language="text" code={prompt} data-testid="pullup-agent-prompt" />
            <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
              <Button
                label={copied ? "Copied" : "Copy coding agent prompt"}
                variant="primary"
                onClick={() => void copyPrompt()}
                data-testid="pullup-agent-copy"
              />
              {onClose && <Button label="Close" variant="ghost" onClick={onClose} />}
            </HStack>
          </VStack>
        )}

        {mode === "handoff" &&
          (status?.connected ? (
            <VStack gap={3} data-testid="pullup-handoff-connected">
              <HStack gap={2} vAlign="center">
                <StatusDot variant="success" label={`${agentName} connected`} />
                <Text weight="semibold">{agentName} connected</Text>
              </HStack>
              <Stepper activeStep={activeStep} label="Agent setup progress" orientation="horizontal">
                <Step step={0} label="Connect agent" />
                <Step step={1} label="Configure repo" />
                <Step step={2} label="CI handled automatically" />
              </Stepper>
              {status.events.length > 0 && (
                <Collapsible trigger="Live agent steps" defaultIsOpen={false}>
                  <List>
                    {status.events.map((ev, idx) => (
                      <ListItem
                        key={`${ev.at}-${idx}`}
                        label={ev.detail}
                        description={new Date(ev.at).toLocaleTimeString()}
                      />
                    ))}
                  </List>
                </Collapsible>
              )}
            </VStack>
          ) : (
            <HStack gap={2} vAlign="center" data-testid="pullup-handoff-waiting">
              <StatusDot variant="neutral" label="Waiting for your agent to connect" />
              <VStack gap={0}>
                <Text weight="semibold">Waiting for your agent to connect…</Text>
                <Text type="supporting" color="secondary">
                  Your agent exchanges the one-time setup token first. This card updates by itself.
                </Text>
              </VStack>
            </HStack>
          ))}

        <Collapsible
          trigger="Prefer to install the PullUp skill or CLI in your terminal?"
          defaultIsOpen={mode === "public"}
          data-testid="pullup-install-terminal"
        >
          <VStack gap={3} style={{ paddingTop: 10 }}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                1. Teach Claude Code, Codex, Cursor, and other coding agents how PullUp works:
              </Text>
              <CodeBlock language="bash" code={INSTALL_SKILL_COMMAND} hasCopyButton size="sm" />
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                2. Initialize `.pullup/config.json` in your repository:
              </Text>
              <CodeBlock language="bash" code={`npx ${PULLUP_CLI_PACKAGE} init --claude-md`} hasCopyButton size="sm" />
            </VStack>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                3. Optional — connect PullUp as a stdio Model Context Protocol (MCP) server:
              </Text>
              <CodeBlock language="bash" code={mcpCommandFor(agent)} hasCopyButton size="sm" />
            </VStack>
          </VStack>
        </Collapsible>
      </VStack>
    </Card>
  );
}
