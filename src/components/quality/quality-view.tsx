"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { Link } from "@astryxdesign/core/Link";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { Stat } from "@astryxdesign/lab";
import { actOnFollowUpSignal, actOnLearningCandidate, resetRepoCircuitBreaker, toggleCircuitBreaker } from "@/app/(app)/quality/actions";
import { QualityScreen } from "@/components/kit/kit-pages";
import { RunCounts } from "@/components/quality/run-counts";
import { actionErrorMessage, connectRepoHint, HELP_COPY } from "@/components/shared/ui-helpers";
import type { OutcomeSignalView } from "@/lib/view-types";
import type { LearningCandidate, PromotedRegressionCase } from "@/server/learning";
import type { QualityScorecard } from "@/server/quality";

type QualitySubTab = "scorecard" | "runtime";

function pct(n: number) {
  return `${Math.round(n * 100)}%`;
}

/** Stat's label only takes text, so the plain-language tooltip sits beside it. */
function StatWithTip({ tip, ...props }: React.ComponentProps<typeof Stat> & { tip: { label: string; content: string } }) {
  return (
    <HStack gap={1} vAlign="start">
      <Stat {...props} />
      <InfoTip size="sm" label={tip.label} content={tip.content} />
    </HStack>
  );
}

export function QualityView({
  scorecard,
  repoNames,
  demo,
  counts,
  runtime,
  candidate,
  regressionCases,
  pendingSignals = [],
}: {
  scorecard: QualityScorecard;
  repoNames: string[];
  demo: boolean;
  counts: { total: number; pass: number; fail: number; waiting: number; errors: number; synthetic: number };
  runtime: string | null;
  candidate: LearningCandidate | null;
  regressionCases: PromotedRegressionCase[];
  pendingSignals?: OutcomeSignalView[];
}) {
  const [subTab, setSubTab] = useState<QualitySubTab>("scorecard");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mirrorReviewMd, setMirrorReviewMd] = useState(true);
  const [pending, start] = useTransition();
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const router = useRouter();

  /** Runs a quality action and shows a plain message in the status note if it fails. */
  const act = (action: string, run: () => Promise<void>) =>
    start(async () => {
      try {
        await run();
      } catch (error) {
        setStatusNote(actionErrorMessage(error, action));
      }
    });

  const cb = scorecard.safetyGuardrails.circuitBreaker;
  const ht = scorecard.humanTime;
  const sg = scorecard.safetyGuardrails;

  const calibrationLabel =
    sg.calibrationStatus === "calibrated"
      ? "Calibrated"
      : sg.calibrationStatus === "drift"
        ? "Drift detected"
        : sg.calibrationStatus === "uncalibrated"
          ? "Failed check"
          : "No data yet";

  const driftLabel =
    sg.driftStatus === "healthy" ? "Healthy" : sg.driftStatus === "drifting" ? "Drifting" : "No data yet";

  return (
    <VStack gap={4}>
      <SegmentedControl
        label="Quality view"
        value={subTab}
        onChange={(v) => setSubTab(v === "runtime" ? "runtime" : "scorecard")}
      >
        <SegmentedControlItem value="scorecard" label="Scorecard" data-testid="quality-tab-scorecard" />
        <SegmentedControlItem value="runtime" label="Runtime & Serving" data-testid="quality-tab-runtime" />
      </SegmentedControl>

      {subTab === "scorecard" && (
        <VStack gap={4} data-testid="quality-scorecard">
          {/* Improvement ready banner */}
          {candidate && candidate.status === "ready" && (
            <Card padding={4} data-testid="improvement-ready-banner">
              <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center">
                    <Badge variant="success" label="IMPROVEMENT READY" />
                    <Text weight="semibold">{candidate.title}</Text>
                  </HStack>
                  <HStack gap={1} vAlign="center" wrap="wrap">
                    <Text type="supporting" color="secondary">
                      {candidate.summary} · Replay impact: {candidate.replayImpact}
                    </Text>
                    <InfoTip size="sm" label={HELP_COPY.replayImpact.label} content={HELP_COPY.replayImpact.content} />
                  </HStack>
                </VStack>
                <Button
                  label="Inspect & promote"
                  variant="primary"
                  size="sm"
                  onClick={() => setDrawerOpen(true)}
                  data-testid="inspect-improvement-btn"
                />
              </HStack>
            </Card>
          )}

          {candidate && candidate.status === "promoted" && (
            <Banner
              status="success"
              title={`Learned rule promoted: ${candidate.title}`}
              description={
                candidate.mirroredToReviewMd
                  ? "Active in AskWithAI and prepared for REVIEW.md on the repository's default branch."
                  : "Active in AskWithAI for future pull requests."
              }
            />
          )}

          {/* Automatic circuit breaker card */}
          {repoNames.length > 1 && scorecard.repo && (
            <Selector
              label="Repository"
              options={repoNames}
              value={scorecard.repo}
              onChange={(v) => router.push(`/quality?repo=${encodeURIComponent(v)}`)}
              width={320}
              data-testid="quality-repo-picker"
            />
          )}

          <Card padding={4} data-testid="circuit-breaker-card">
            {!scorecard.repo ? (
              <EmptyState
                title="No repositories yet"
                description={connectRepoHint(
                  demo,
                  "Revert-spike protection starts watching a repository once PullUp has seen it.",
                )}
                isCompact
              />
            ) : (
              <VStack gap={3}>
                <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text weight="semibold">Auto-tighten on revert spikes</Text>
                    <Text type="code" color="secondary" data-testid="circuit-breaker-repo">
                      {scorecard.repo}
                    </Text>
                    <InfoTip size="sm" label={HELP_COPY.circuitBreaker.label} content={HELP_COPY.circuitBreaker.content} />
                    <Badge
                      variant={cb.tripped ? "error" : cb.enabled ? "success" : "neutral"}
                      label={cb.tripped ? "CIRCUIT BREAKER ACTIVE" : cb.enabled ? "ARMED · HEALTHY" : "PAUSED"}
                      data-testid="circuit-breaker-badge"
                    />
                  </HStack>
                  <HStack gap={2} vAlign="center">
                    <Switch
                      label="Enabled"
                      value={cb.enabled}
                      onChange={(enabled) =>
                        act("change the circuit breaker", async () => {
                          await toggleCircuitBreaker(scorecard.repo!, enabled);
                          setStatusNote(enabled ? "Circuit breaker enabled." : "Circuit breaker paused.");
                        })
                      }
                    />
                    {cb.tripped && (
                      <Button
                        label="Reset circuit breaker"
                        variant="secondary"
                        size="sm"
                        isLoading={pending}
                        onClick={() =>
                          act("reset the circuit breaker", async () => {
                            await resetRepoCircuitBreaker(scorecard.repo!);
                            setStatusNote("Circuit breaker reset. Low-risk (0-human) merges are restored.");
                          })
                        }
                        data-testid="reset-circuit-breaker-btn"
                      />
                    )}
                  </HStack>
                </HStack>
                {cb.tripped && cb.reason ? (
                  <Banner status="warning" title="Low-risk merges temporarily stepped up to 1 human approval" description={cb.reason} />
                ) : (
                  <Text type="supporting" color="secondary">
                    Monitors rolling 7-day reverts (threshold {Math.round(cb.threshold * 100)}%) and AskWithAI live drift/calibration. Currently {cb.revertedCount7d} revert{cb.revertedCount7d === 1 ? "" : "s"} out of {cb.mergedCount7d} merged pull request{cb.mergedCount7d === 1 ? "" : "s"}.
                  </Text>
                )}
              </VStack>
            )}
          </Card>

          {/* Two-sided scorecard: Human Time vs. Safety Guardrails */}
          <Grid columns={{ minWidth: 340 }} gap={4}>
            <Card padding={5} data-testid="human-time-card">
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Human Time</Heading>
                  <Text type="supporting" color="secondary">
                    How much reviewer attention pull requests take and how quickly they converge.
                  </Text>
                </VStack>
                <Grid columns={{ minWidth: 140 }} gap={3}>
                  <StatWithTip
                    tip={HELP_COPY.approvalsStat}
                    label="Median / p95 approvals"
                    value={`${ht.medianApprovals} / ${ht.p95Approvals}`}
                    description={`${ht.zeroHumanMerges} zero-human Low-risk merges`}
                  />
                  <Stat
                    label="Median wait time"
                    value={ht.medianWaitMinutes === null ? "—" : `${ht.medianWaitMinutes}m`}
                    description="CI finish to check decision"
                  />
                  <Stat
                    label="Mean rounds to pass"
                    value={String(ht.meanRoundsToPass)}
                    description={`${pct(ht.oneRoundPassRate)} passed in 1 round`}
                  />
                  <StatWithTip
                    tip={HELP_COPY.commentNoise}
                    label="Comment noise rate"
                    value={pct(ht.commentNoiseRate)}
                    description="Dismissed vs. fixed findings"
                  />
                </Grid>
                <Divider />
                <Text type="supporting" color="secondary">
                  AskWithAI savings: {ht.precedentCacheHits} instant $0 precedent cache hit{ht.precedentCacheHits === 1 ? "" : "s"} · {ht.councilReviews} Deep Council review{ht.councilReviews === 1 ? "" : "s"}
                </Text>
              </VStack>
            </Card>

            <Card padding={5} data-testid="safety-guardrails-card">
              <VStack gap={4}>
                <VStack gap={1}>
                  <Heading level={2}>Safety Guardrails</Heading>
                  <Text type="supporting" color="secondary">
                    Post-merge stability and AskWithAI live model calibration.
                  </Text>
                </VStack>
                <Grid columns={{ minWidth: 140 }} gap={3}>
                  <Stat
                    label="7-day revert rate"
                    value={`${(sg.revertRate7d * 100).toFixed(1)}%`}
                    description={`${sg.revertedCount7d} of ${sg.mergedCount7d} merged`}
                  />
                  <Stat
                    label="7-day incidents"
                    value={String(sg.incidents7d)}
                    description={`${sg.revertedCount7d} revert${sg.revertedCount7d === 1 ? "" : "s"}, ${sg.followUpFixes7d} follow-up fix${sg.followUpFixes7d === 1 ? "" : "es"}`}
                  />
                  <StatWithTip tip={HELP_COPY.calibration} label="AskWithAI calibration" value={calibrationLabel} />
                  <StatWithTip tip={HELP_COPY.drift} label="Drift monitor" value={driftLabel} />
                </Grid>
                <Divider />
                <Text type="supporting" color="secondary">
                  Every adverse AI block requires a quote verified against the diff or CI log, and bots can never satisfy human approval slots.
                </Text>
              </VStack>
            </Card>
          </Grid>

          {/* Suggested follow-up fix commits awaiting one-click confirmation */}
          {pendingSignals.length > 0 && (
            <Card padding={4} data-testid="pending-follow-up-signals-card">
              <VStack gap={3}>
                <HStack gap={2} vAlign="center">
                  <Text weight="semibold">Suggested missed bugs from follow-up commits</Text>
                  <Badge variant="warning" label={`${pendingSignals.length} to review`} />
                </HStack>
                <Text type="supporting" color="secondary">
                  PullUp spotted these later commits referencing an earlier merged pull request (older than 14 days or phrased ambiguously). Confirming reports the original pull request as risky to AskWithAI; the circuit breaker stays revert-only.
                </Text>
                {pendingSignals.map((sig) => (
                  <HStack key={sig.id} gap={3} vAlign="center" justify="between" wrap="wrap" data-testid={`pending-signal-${sig.id}`}>
                    <VStack gap={0}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Link href={`/runs/${sig.targetRunId}`}>
                          {sig.repo}
                          {sig.targetPull ? `#${sig.targetPull}` : ""}
                        </Link>
                        <Text type="code" color="secondary">
                          {sig.fixCommitSha.slice(0, 10)}
                        </Text>
                        <Text type="supporting" color="secondary">
                          matched &ldquo;{sig.matchedPhrase}&rdquo;
                        </Text>
                      </HStack>
                      <Text type="supporting" color="secondary">
                        {sig.fixMessage}
                      </Text>
                    </VStack>
                    <HStack gap={2} vAlign="center">
                      <Button
                        label="Confirm & report"
                        variant="primary"
                        size="sm"
                        isLoading={pending}
                        onClick={() =>
                          act("confirm this follow-up fix", async () => {
                            const res = await actOnFollowUpSignal(sig.id, "confirm");
                            setStatusNote(res.message);
                          })
                        }
                        data-testid={`confirm-signal-${sig.id}`}
                      />
                      <Button
                        label="Dismiss"
                        variant="ghost"
                        size="sm"
                        isLoading={pending}
                        onClick={() =>
                          act("dismiss this suggestion", async () => {
                            const res = await actOnFollowUpSignal(sig.id, "dismiss");
                            setStatusNote(res.message);
                          })
                        }
                        data-testid={`dismiss-signal-${sig.id}`}
                      />
                    </HStack>
                  </HStack>
                ))}
              </VStack>
            </Card>
          )}

          {/* Promoted regression cases */}
          {regressionCases.length > 0 && (
            <Card padding={4} data-testid="regression-suite-card">
              <VStack gap={2}>
                <HStack gap={2} vAlign="center">
                  <Text weight="semibold">Promoted AskWithAI regression cases</Text>
                  <Badge variant="success" label={`${regressionCases.length} active`} />
                </HStack>
                <Text type="supporting" color="secondary">
                  Reverted pull requests promoted here become permanent regression tests that future AskWithAI runtime releases must pass before shipping.
                </Text>
                {regressionCases.slice(0, 5).map((item) => (
                  <HStack key={item.id} gap={2} vAlign="center" justify="between" wrap="wrap">
                    <Link href={`/runs/${item.runId}`}>
                      {item.repo}
                      {item.pull ? `#${item.pull}` : ""} — {item.title}
                    </Link>
                    <Text type="supporting" color="secondary">
                      Promoted {new Date(item.promotedAt).toLocaleDateString()}
                    </Text>
                  </HStack>
                ))}
              </VStack>
            </Card>
          )}

          {statusNote && (
            <Text type="supporting" color="secondary">
              {statusNote}
            </Text>
          )}
        </VStack>
      )}

      {subTab === "runtime" && (
        <VStack gap={4} data-testid="quality-runtime-tab">
          <RunCounts c={counts} />
          <QualityScreen runtime={runtime} />
        </VStack>
      )}

      {/* Drawer for inspecting and promoting an AskWithAI learned candidate */}
      {candidate && (
        <Drawer
          isOpen={drawerOpen}
          onOpenChange={setDrawerOpen}
          label="Inspect learned improvement"
          side="end"
          width={560}
          data-testid="improvement-drawer"
        >
          <VStack gap={4}>
            <DrawerHeader title={candidate.title} onOpenChange={setDrawerOpen} />
            <Text color="secondary">{candidate.summary}</Text>
            <Card padding={3}>
              <VStack gap={1}>
                <HStack gap={1} vAlign="center">
                  <Text weight="semibold">Replay verification</Text>
                  <InfoTip size="sm" label={HELP_COPY.replayImpact.label} content={HELP_COPY.replayImpact.content} />
                </HStack>
                <Text type="supporting" color="secondary">
                  {candidate.replayImpact}
                </Text>
              </VStack>
            </Card>
            <Card padding={3}>
              <VStack gap={1}>
                <Text weight="semibold">Proposed AskWithAI rule</Text>
                <Text type="code">{candidate.proposedRule}</Text>
              </VStack>
            </Card>
            <Card padding={3}>
              <VStack gap={2}>
                <Text weight="semibold">Optional REVIEW.md diff preview</Text>
                <Text type="code">{candidate.reviewMdDiff}</Text>
                <Switch
                  label="Also mirror this rule into REVIEW.md on the default branch"
                  value={mirrorReviewMd}
                  onChange={setMirrorReviewMd}
                />
              </VStack>
            </Card>
            <HStack gap={2} justify="end">
              <Button
                label="Dismiss"
                variant="ghost"
                isLoading={pending}
                onClick={() =>
                  act("dismiss this improvement", async () => {
                    await actOnLearningCandidate(candidate.id, "dismiss", false);
                    setDrawerOpen(false);
                    setStatusNote("Dismissed learned improvement candidate.");
                  })
                }
              />
              <Button
                label="Promote candidate"
                variant="primary"
                isLoading={pending}
                onClick={() =>
                  act("promote this improvement", async () => {
                    await actOnLearningCandidate(candidate.id, "promote", mirrorReviewMd);
                    setDrawerOpen(false);
                    setStatusNote(
                      mirrorReviewMd
                        ? "Promoted learned rule in AskWithAI and queued REVIEW.md update."
                        : "Promoted learned rule in AskWithAI.",
                    );
                  })
                }
                data-testid="promote-improvement-btn"
              />
            </HStack>
          </VStack>
        </Drawer>
      )}
    </VStack>
  );
}
