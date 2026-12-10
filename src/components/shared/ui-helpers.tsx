"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { FindingSeverity, RiskTier } from "@pullup/engine/browser";

/** Plain-language tooltip and inline help copy shared across PullUp screens. */
export const HELP_COPY = {
  riskTier: {
    label: "How risk tiers work",
    content:
      "Risk tiers are set by what the change touches, not who wrote it. Trusted authors can use zero-human merges on Low-risk changes once automated checks pass; everyone else needs a human reviewer.",
  },
  reviewDepth: {
    label: "Review depth",
    content:
      "Quick runs the fast model alone for routine checks. Standard adds deep reasoning for uncertain or sensitive changes. Deep enables AskWithAI's multi-model Council so diverse models vote on high-stakes bug and security findings.",
  },
  precedentCache: {
    label: "AskWithAI Precedent Cache",
    content:
      "Answered in 0ms for $0 from AskWithAI's Precedent Cache because this exact concern was already settled on an earlier pass.",
  },
  circuitBreaker: {
    label: "Automatic circuit breaker",
    content:
      "When 7-day reverts exceed your threshold or AskWithAI flags drift or failed calibration, PullUp automatically raises Low-risk merges from 0 to 1 human approval until quality recovers.",
  },
  commitPinnedApprovals: {
    label: "Commit-pinned human approvals",
    content:
      "Human approvals apply only to the exact commit reviewed. If a new commit is pushed, prior approvals are dismissed automatically. Bots and coding agents can never fill a human approval slot.",
  },
  convergence: {
    label: "Pull request convergence guardrails",
    content:
      "After round 1, PullUp reviews only newly changed lines, suppresses duplicate findings, and hands off to a person after the round limit (3 by default, set under Advanced) so agents never loop indefinitely.",
  },
  council: {
    label: "AskWithAI Council",
    content:
      "Several different AI models each answered the hardest question on this change, and their votes were combined. Used by Deep review for high-stakes bug and security findings.",
  },
  roundCap: {
    label: "Needs a person (round limit)",
    content:
      "Automated review reached its round limit without settling the pull request, so a person now has to decide. This stops agents from looping forever.",
  },
  approvalRules: {
    label: "Who can approve",
    content:
      "Each required approval must come from a different person, and the pull request's author cannot approve their own change.",
  },
  riskProbability: {
    label: "Risk probability (0 to 1)",
    content:
      "How likely the decision model thinks this concern is risky: 0 means it is sure the change is safe, 1 means it is sure the change is risky. PullUp's policy combines this number with the cost of a wrong answer to pass, fail, or ask a person.",
  },
  approvalsStat: {
    label: "Median / p95 approvals",
    content:
      "How many human approvals pull requests needed. The median is the typical pull request. p95 (the 95th percentile) means 95 out of 100 pull requests needed this many or fewer.",
  },
  commentNoise: {
    label: "Comment noise rate",
    content:
      "Of the findings people resolved, the share they dismissed instead of fixing. A high number means PullUp is flagging things reviewers do not consider real problems.",
  },
  calibration: {
    label: "AskWithAI calibration",
    content:
      "Checks that AskWithAI's confidence matches reality: when it says a change is 80% likely to be risky, about 80% of such changes really are. A failed check raises Low-risk merges to 1 human approval.",
  },
  drift: {
    label: "Drift monitor",
    content:
      "Watches for the decision model's answers shifting away from how it behaved when it was last checked, for example after a model update. Drift raises Low-risk merges to 1 human approval until it recovers.",
  },
  replayImpact: {
    label: "Replay impact",
    content:
      "What happened when the proposed rule was replayed against past pull requests: how many decisions would change, and whether the changed decisions were right.",
  },
  extraSensitiveGlobs: {
    label: "Extra sensitive path globs",
    content:
      "File patterns such as src/billing/** that PullUp treats as sensitive, on top of its built-in list (auth, payments, migrations, CI). Changes that touch them get a closer review.",
  },
  explainSlice: {
    label: "Explain this slice",
    content:
      "Builds a short, plain-language tour (from the diff, no model call) of the files this commit touches and the main risks, so you can skim instead of reading every line. It does not change the check result.",
  },
} as const;

/** Turns a thrown server-action error into a short message people can act on. */
export function actionErrorMessage(error: unknown, action: string): string {
  const detail = error instanceof Error && error.message ? error.message : "Something went wrong.";
  return `Could not ${action}. ${detail} Please try again.`;
}

/** Collapsible card header with title and live one-line summary (matching AskWithAI's RuntimeSettings). */
export function CardTrigger({ title, summary }: { title: string; summary: string }) {
  return (
    <VStack gap={0} style={{ width: "100%", textAlign: "left" }}>
      <Text weight="semibold">{title}</Text>
      <Text type="supporting" color="secondary" maxLines={1}>
        {summary}
      </Text>
    </VStack>
  );
}

const TIER_VARIANT: Record<RiskTier, "success" | "warning" | "error"> = {
  low: "success",
  medium: "warning",
  high: "error",
};

const TIER_LABEL: Record<RiskTier, string> = {
  low: "Low risk",
  medium: "Medium risk",
  high: "High risk",
};

export function RiskTierBadge({ tier, showTip = false }: { tier: RiskTier | null; showTip?: boolean }) {
  if (!tier) return <Badge variant="neutral" label="Standard" />;
  return (
    <HStack gap={1} vAlign="center">
      <Badge variant={TIER_VARIANT[tier]} label={TIER_LABEL[tier]} />
      {showTip && <InfoTip size="sm" label={HELP_COPY.riskTier.label} content={HELP_COPY.riskTier.content} />}
    </HStack>
  );
}

const SEVERITY_VARIANT: Record<FindingSeverity, "error" | "warning" | "neutral"> = {
  security: "error",
  important: "warning",
  nit: "neutral",
  pre_existing: "neutral",
};

const SEVERITY_LABEL: Record<FindingSeverity, string> = {
  security: "Security",
  important: "Important",
  nit: "Nit",
  pre_existing: "Pre-existing",
};

export function FindingSeverityBadge({ severity }: { severity: FindingSeverity }) {
  return <Badge variant={SEVERITY_VARIANT[severity]} label={SEVERITY_LABEL[severity]} />;
}

export function PrecedentBadge({ hits }: { hits: number }) {
  if (hits <= 0) return null;
  return (
    <HStack gap={1} vAlign="center">
      <Badge variant="success" label={`$0 precedent ×${hits}`} />
      <InfoTip size="sm" label={HELP_COPY.precedentCache.label} content={HELP_COPY.precedentCache.content} />
    </HStack>
  );
}

export function CouncilBadge({ used, label = "AskWithAI Council" }: { used: boolean; label?: string }) {
  if (!used) return null;
  return (
    <HStack gap={1} vAlign="center">
      <Badge variant="neutral" label={label} />
      <InfoTip size="sm" label={HELP_COPY.council.label} content={HELP_COPY.council.content} />
    </HStack>
  );
}

export function RoundCapBadge({ escalated }: { escalated: boolean | undefined }) {
  if (!escalated) return null;
  return (
    <HStack gap={1} vAlign="center">
      <Badge variant="warning" label={HELP_COPY.roundCap.label} />
      <InfoTip size="sm" label={HELP_COPY.roundCap.label} content={HELP_COPY.roundCap.content} />
    </HStack>
  );
}

/** One label for every synthetic or simulated record, so the screens use the same word. */
export function SyntheticBadge({ synthetic }: { synthetic: boolean | undefined }) {
  if (!synthetic) return null;
  return <Badge variant="warning" label="SYNTHETIC" />;
}

/** Plain-language empty-state copy: the demo hint only makes sense when demo mode is on. */
export function connectRepoHint(demo: boolean, what: string): string {
  return demo
    ? `${what} Open Quality and use the Demo simulator to play synthetic pull requests through the real pipeline.`
    : `${what} To connect a repository: install the PullUp GitHub App on it, point its webhook at this server's /api/github/webhook address, then push a commit to a pull request. PullUp records a run once CI finishes.`;
}
