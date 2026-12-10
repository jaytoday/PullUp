"use client";

import { useState, useTransition } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { Link } from "@astryxdesign/core/Link";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import type { CheckMode, ReviewDepth } from "@pullup/engine/browser";
import { setCheckMode, updateRepoSettings } from "@/app/(app)/settings/actions";
import {
  actionErrorMessage,
  CardTrigger,
  connectRepoHint,
  HELP_COPY,
  SyntheticBadge,
} from "@/components/shared/ui-helpers";
import { AgentSetupDialog } from "@/components/agent-setup/agent-setup-dialog";
import type { ConnectionStatus } from "@/server/connection";

export interface AgentApiKeyView {
  id: string;
  label: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

const PROVIDER = { jev: "Jev (System One)", gemini: "Gemini Decisions API", askwithai: "AskWithAI SDK" } as const;

const DEPTH_COPY: Record<ReviewDepth, string> = {
  quick: "Fast model only for routine checks. Lowest latency and cost.",
  standard: "Fast model plus deep reasoning whenever a change is uncertain or sensitive.",
  deep: "Enables AskWithAI's multi-model Council so diverse models vote on high-stakes bug and security findings.",
};

export interface RepoSettingsView {
  fullName: string;
  checkMode: CheckMode;
  reviewDepth: ReviewDepth;
  trustedAuthors: string[];
  maxRounds: number;
  diffOnlyAfterRound1: boolean;
  circuitBreakerEnabled: boolean;
  revertRateThreshold: number;
  extraSensitiveGlobs: string[];
  hasClaudeMd: boolean;
  hasReviewMd: boolean;
  synthetic: boolean;
}

function RepoSettingsCard({ repo, status }: { repo: RepoSettingsView; status: ConnectionStatus }) {
  const [pending, start] = useTransition();
  const [authorsInput, setAuthorsInput] = useState(repo.trustedAuthors.join(", "));
  const [globsInput, setGlobsInput] = useState(repo.extraSensitiveGlobs.join(", "));
  const [maxRounds, setMaxRounds] = useState(repo.maxRounds);
  const [diffOnly, setDiffOnly] = useState(repo.diffOnlyAfterRound1);
  const [cbEnabled, setCbEnabled] = useState(repo.circuitBreakerEnabled);
  const [thresholdPct, setThresholdPct] = useState(Math.round(repo.revertRateThreshold * 100));
  const [notice, setNotice] = useState<string | null>(null);

  /** Runs a settings save and shows a plain message in the notice line if it fails. */
  const save = (action: string, run: () => Promise<void>) =>
    start(async () => {
      try {
        await run();
      } catch (error) {
        setNotice(actionErrorMessage(error, action));
      }
    });

  const saveAuthors = () => {
    const list = authorsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    save("save trusted authors", async () => {
      const res = await updateRepoSettings(repo.fullName, { trustedAuthors: list });
      setNotice(
        res.ignoredBots.length
          ? `Saved trusted authors. Ignored bot logins (${res.ignoredBots.join(", ")}) because bots can never fill human approval slots.`
          : "Saved trusted authors.",
      );
    });
  };

  const saveAdvanced = () => {
    const globs = globsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    save("save advanced settings", async () => {
      await updateRepoSettings(repo.fullName, {
        maxRounds,
        diffOnlyAfterRound1: diffOnly,
        circuitBreakerEnabled: cbEnabled,
        revertRateThreshold: Math.min(50, Math.max(1, thresholdPct)) / 100,
        extraSensitiveGlobs: globs,
      });
      setNotice("Saved advanced guardrails.");
    });
  };

  const advancedSummary = `Max ${maxRounds} rounds · ${diffOnly ? "Diff-only after round 1" : "Full diff every round"} · ${thresholdPct}% revert threshold`;

  return (
    <Card padding={5} data-testid={`repo-${repo.fullName}`}>
      <VStack gap={4}>
        {/* 1. Repo header + Check mode */}
        <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
          <HStack gap={2} vAlign="center">
            <Text type="code" weight="semibold">
              {repo.fullName}
            </Text>
            <SyntheticBadge synthetic={repo.synthetic} />
          </HStack>
          <SegmentedControl
            label={`Check mode for ${repo.fullName}`}
            value={repo.checkMode}
            onChange={(v) =>
              save("change the check mode", async () => {
                await setCheckMode(repo.fullName, v as CheckMode);
              })
            }
          >
            <SegmentedControlItem value="report_only" label="Report only" />
            <SegmentedControlItem value="enforce" label="Enforce" />
          </SegmentedControl>
        </HStack>
        <Text type="supporting" color="secondary">
          {repo.checkMode === "enforce"
            ? "Enforce mode: the GitHub check passes, fails, or waits for a human reviewer. Simulated answers never pass automatically."
            : "Report only (safe default): the check stays neutral and shows what PullUp would do without blocking merges."}
          {pending ? " Saving…" : ""}
        </Text>

        <Divider />

        {/* 2. Risk-tiered approval policy & Trusted authors */}
        <VStack gap={2}>
          <HStack gap={1} vAlign="center">
            <Text weight="semibold">Risk-tiered approval policy</Text>
            <InfoTip size="sm" label={HELP_COPY.riskTier.label} content={HELP_COPY.riskTier.content} />
          </HStack>
          <HStack gap={2} wrap="wrap" data-testid={`risk-tier-strip-${repo.fullName}`}>
            <Token size="sm" label="Low: 0 humans (trusted authors)" />
            <Token size="sm" label="Medium: 1 human" />
            <Token size="sm" label="High: 2 humans (auth, payments, migrations, CI)" />
          </HStack>
          <HStack gap={2} vAlign="end" wrap="wrap">
            <div style={{ flex: "1 1 280px" }}>
              <TextInput
                label="Trusted authors (GitHub logins, comma-separated)"
                value={authorsInput}
                onChange={setAuthorsInput}
                placeholder="alice, bob"
                data-testid={`trusted-authors-${repo.fullName}`}
              />
            </div>
            <Button
              label="Save authors"
              variant="secondary"
              size="sm"
              isLoading={pending}
              onClick={saveAuthors}
              data-testid={`save-authors-${repo.fullName}`}
            />
          </HStack>
        </VStack>

        <Divider />

        {/* 3. Review depth */}
        <VStack gap={2}>
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
            <HStack gap={1} vAlign="center">
              <Text weight="semibold">Review depth</Text>
              <InfoTip size="sm" label={HELP_COPY.reviewDepth.label} content={HELP_COPY.reviewDepth.content} />
            </HStack>
            <SegmentedControl
              label={`Review depth for ${repo.fullName}`}
              value={repo.reviewDepth}
              onChange={(v) =>
                save("change the review depth", async () => {
                  await updateRepoSettings(repo.fullName, { reviewDepth: v as ReviewDepth });
                  setNotice(`Review depth set to ${v}.`);
                })
              }
            >
              <SegmentedControlItem value="quick" label="Quick" data-testid={`depth-quick-${repo.fullName}`} />
              <SegmentedControlItem value="standard" label="Standard" data-testid={`depth-standard-${repo.fullName}`} />
              <SegmentedControlItem value="deep" label="Deep" data-testid={`depth-deep-${repo.fullName}`} />
            </SegmentedControl>
          </HStack>
          <Text type="supporting" color="secondary">
            {DEPTH_COPY[repo.reviewDepth]}
          </Text>
        </VStack>

        <Divider />

        {/* 4. Repository instructions read from default branch */}
        <VStack gap={2}>
          <Text weight="semibold">Repository instructions (default branch only)</Text>
          <HStack gap={2} wrap="wrap">
            <Badge
              variant={repo.hasClaudeMd ? "success" : "neutral"}
              label={repo.hasClaudeMd ? "CLAUDE.md · loaded from default branch" : "CLAUDE.md · not found"}
            />
            <Badge
              variant={repo.hasReviewMd ? "success" : "neutral"}
              label={repo.hasReviewMd ? "REVIEW.md · loaded from default branch" : "REVIEW.md · not found"}
            />
          </HStack>
          <Text type="supporting" color="secondary">
            Always read strictly from the default branch—never from the pull request branch—so a pull request cannot loosen its own review rules.
          </Text>
        </VStack>

        {/* 5. Collapsed Advanced card */}
        <Card padding={3} data-testid={`advanced-card-${repo.fullName}`}>
          <Collapsible
            defaultIsOpen={false}
            trigger={<CardTrigger title="Advanced" summary={advancedSummary} />}
          >
            <VStack gap={3} style={{ paddingTop: 12 }} data-testid={`advanced-content-${repo.fullName}`}>
              <HStack gap={4} wrap="wrap" vAlign="end">
                <NumberInput
                  label="Max automated review rounds"
                  value={maxRounds}
                  min={1}
                  max={10}
                  step={1}
                  width={200}
                  onChange={(v) => setMaxRounds(v ?? 3)}
                />
                <NumberInput
                  label="Revert-spike threshold (%)"
                  value={thresholdPct}
                  min={1}
                  max={50}
                  step={1}
                  width={200}
                  onChange={(v) => setThresholdPct(v ?? 5)}
                />
              </HStack>
              <HStack gap={4} wrap="wrap">
                <Switch
                  label="Diff-only re-review after round 1"
                  value={diffOnly}
                  onChange={setDiffOnly}
                />
                <Switch
                  label="Auto-tighten on revert spikes"
                  value={cbEnabled}
                  onChange={setCbEnabled}
                />
              </HStack>
              <TextInput
                label="Extra sensitive path globs (comma-separated)"
                labelTooltip={HELP_COPY.extraSensitiveGlobs.content}
                value={globsInput}
                onChange={setGlobsInput}
                placeholder="src/billing/**, infra/**"
              />
              <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                <Button label="Save advanced settings" variant="secondary" size="sm" isLoading={pending} onClick={saveAdvanced} />
                {status.viaAskWithAI && status.baseUrl && (
                  <Link href={status.baseUrl} target="_blank">
                    Open AskWithAI Studio for cost matrices &amp; calibration →
                  </Link>
                )}
              </HStack>
            </VStack>
          </Collapsible>
        </Card>

        {notice && (
          <Text type="supporting" color="secondary" data-testid={`repo-notice-${repo.fullName}`}>
            {notice}
          </Text>
        )}
      </VStack>
    </Card>
  );
}

export function SettingsView({
  status,
  repos,
  demo,
  initialApiKeys = [],
}: {
  status: ConnectionStatus;
  repos: RepoSettingsView[];
  demo: boolean;
  initialApiKeys?: AgentApiKeyView[];
}) {
  const [agentDialogOpen, setAgentDialogOpen] = useState(false);
  const [keys, setKeys] = useState<AgentApiKeyView[]>(initialApiKeys);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const refreshKeys = async () => {
    try {
      const res = await fetch("/api/keys");
      if (res.ok) {
        const body = (await res.json()) as { keys?: AgentApiKeyView[] };
        if (body.keys) setKeys(body.keys);
      }
    } catch {
      // Ignore refresh failures.
    }
  };

  const revokeKey = async (id: string) => {
    setRevokingId(id);
    try {
      const res = await fetch(`/api/keys/${id}`, { method: "DELETE" });
      if (res.ok) setKeys((prev) => prev.filter((k) => k.id !== id));
    } finally {
      setRevokingId(null);
    }
  };

  const connectionSummary = `${PROVIDER[status.decider]} · ${status.runtime ?? "no runtime"} · ${
    status.harness === "scripted" ? "scripted agent" : status.harness
  }`;

  return (
    <VStack gap={5}>
      {/* Coding agent & CLI setup card */}
      <Card padding={5} data-testid="settings-coding-agent-card">
        <VStack gap={4}>
          <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
            <VStack gap={1}>
              <Heading level={2}>Coding agent &amp; CLI</Heading>
              <Text color="secondary">
                Connect Claude Code, Codex, Cursor, or another coding agent so it handles CI checks automatically and lets you configure PullUp conversationally.
              </Text>
            </VStack>
            <Button
              label="Copy coding agent prompt"
              variant="primary"
              onClick={() => setAgentDialogOpen(true)}
              data-testid="settings-open-agent-setup"
            />
          </HStack>

          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              Install the PullUp skill in your terminal:
            </Text>
            <CodeBlock language="bash" code="npx skills add https://docs.pullup.ai" hasCopyButton size="sm" />
          </VStack>

          <Divider />

          <VStack gap={2}>
            <HStack justify="between" vAlign="center">
              <Text weight="semibold">Connected agent API keys ({keys.length})</Text>
              <Text type="supporting" color="secondary">
                Scoped to read and config:write only — agents can never approve pull requests.
              </Text>
            </HStack>
            {keys.length === 0 ? (
              <Text type="supporting" color="secondary">
                No agent keys yet. Click &ldquo;Copy coding agent prompt&rdquo; to connect Claude Code with a one-time setup token.
              </Text>
            ) : (
              <VStack gap={2}>
                {keys.map((k) => (
                  <HStack key={k.id} justify="between" vAlign="center" wrap="wrap" gap={2}>
                    <HStack gap={2} vAlign="center">
                      <Text type="code">{k.prefix}…</Text>
                      <Text>{k.label}</Text>
                      <Text type="supporting" color="secondary">
                        Created {new Date(k.createdAt).toLocaleDateString()}
                        {k.lastUsedAt ? ` · Last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : ""}
                      </Text>
                    </HStack>
                    <Button
                      label="Revoke"
                      variant="ghost"
                      size="sm"
                      isLoading={revokingId === k.id}
                      onClick={() => void revokeKey(k.id)}
                    />
                  </HStack>
                ))}
              </VStack>
            )}
          </VStack>
        </VStack>
      </Card>

      <AgentSetupDialog
        isOpen={agentDialogOpen}
        onOpenChange={(open) => {
          setAgentDialogOpen(open);
          if (!open) void refreshKeys();
        }}
      />

      <VStack gap={3}>
        <Heading level={2}>Repositories</Heading>
        {!repos.length && (
          <EmptyState
            title="No repositories yet"
            description={connectRepoHint(demo, "A repository appears when PullUp first sees a finished workflow on it.")}
          />
        )}
        {repos.map((r) => (
          <RepoSettingsCard key={r.fullName} repo={r} status={status} />
        ))}
        <Text type="supporting" color="secondary">
          Required workflows, the known-flaky list, sensitive paths, and repository instructions live on each repository&apos;s default branch (<Text type="code">.pullup/config.json</Text>, <Text type="code">CLAUDE.md</Text>, <Text type="code">REVIEW.md</Text>), so a pull request cannot weaken its own checks.
        </Text>
      </VStack>

      {/* Collapsed Decision provider & connection card */}
      <Card padding={4} data-testid="connection">
        <Collapsible
          defaultIsOpen={false}
          trigger={<CardTrigger title="Decision provider & connection" summary={connectionSummary} />}
        >
          <VStack gap={3} style={{ paddingTop: 12 }}>
            <HStack gap={2} vAlign="center">
              {status.viaAskWithAI ? <Badge variant="success" label="THROUGH ASKWITHAI" /> : <Badge variant="neutral" label="DIRECT" />}
              <Text type="supporting" color="secondary">
                Keys are read from the server&apos;s environment and never sent to the browser.
              </Text>
            </HStack>
            <MetadataList>
              <MetadataListItem label="Provider (PULLUP_DECIDER)">{PROVIDER[status.decider]}</MetadataListItem>
              <MetadataListItem label="Base address">
                <Text type="code">{status.baseUrl}</Text>
              </MetadataListItem>
              <MetadataListItem label="Key">{status.keySet ? "set (not shown)" : "missing"}</MetadataListItem>
              <MetadataListItem label="AskWithAI runtime (PULLUP_RUNTIME)">{status.runtime ?? "not set"}</MetadataListItem>
              <MetadataListItem label="Agent">{status.harness === "scripted" ? "scripted planner (no model)" : status.harness}</MetadataListItem>
              <MetadataListItem label="Last call">
                {status.lastCall
                  ? `${new Date(status.lastCall.at).toLocaleString()} · ${status.lastCall.provider} · ${status.lastCall.status}`
                  : "none yet"}
              </MetadataListItem>
            </MetadataList>
            <Text type="supporting" color="secondary">
              The serving mode (parity, shadow, active) is switched in AskWithAI or under Quality → Runtime &amp; Serving.
            </Text>
          </VStack>
        </Collapsible>
      </Card>
    </VStack>
  );
}
