"use client";

import { useState, useTransition } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { Link } from "@astryxdesign/core/Link";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { DecisionFeed } from "@askwithai/react";
import {
  CONCERN_LABEL,
  decideRun,
  evaluateApprovals,
  isBlockingSeverity,
  type Finding,
} from "@pullup/engine/browser";
import {
  explainRunSlice,
  promoteRunToRegression,
  resolveRunFinding,
  submitHumanReview,
} from "@/app/(app)/runs/actions";
import {
  actionErrorMessage,
  CardTrigger,
  CouncilBadge,
  FindingSeverityBadge,
  HELP_COPY,
  PrecedentBadge,
  RiskTierBadge,
  SyntheticBadge,
} from "@/components/shared/ui-helpers";
import type { RunWalkthrough } from "@/lib/db/schema";
import type { RunView } from "@/lib/view-types";
import { ResultBadge } from "./result-badge";

function FindingRow({
  runId,
  finding,
  onFeedback,
}: {
  runId: string;
  finding: Finding;
  onFeedback: (msg: string) => void;
}) {
  const [pending, start] = useTransition();
  const [dismissOpen, setDismissOpen] = useState(false);
  const [reason, setReason] = useState("");
  const isOpen = finding.status === "open";

  return (
    <Card padding={3} data-testid={`finding-${finding.id}`}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <FindingSeverityBadge severity={finding.severity} />
            <Text weight="semibold">{finding.title}</Text>
            <Text type="code" color="secondary">
              {finding.where}
            </Text>
          </HStack>
          <HStack gap={1} vAlign="center">
            {finding.answeredBy === "precedent" && <Badge variant="success" label="$0 precedent" />}
            {finding.answeredBy === "council" && <Badge variant="neutral" label="Council" />}
            {!isOpen && (
              <Badge
                variant={finding.status === "fixed" ? "success" : "neutral"}
                label={finding.status === "fixed" ? "FIXED" : "DISMISSED"}
              />
            )}
          </HStack>
        </HStack>

        <Text color="secondary">{finding.summary}</Text>

        {finding.quote && (
          <Text type="code">
            &gt; {finding.quote}
          </Text>
        )}

        {!isOpen && (
          <Text type="supporting" color="secondary">
            Resolved as {finding.status}
            {finding.resolvedBy ? ` by ${finding.resolvedBy}` : ""}
            {finding.resolvedReason ? ` — "${finding.resolvedReason}"` : ""}
          </Text>
        )}

        {isOpen && isBlockingSeverity(finding.severity) && (
          <VStack gap={2}>
            <HStack gap={2} wrap="wrap">
              <Button
                label="Mark fixed"
                variant="secondary"
                size="sm"
                isLoading={pending}
                onClick={() =>
                  start(async () => {
                    try {
                      const res = await resolveRunFinding(runId, finding.id, "fixed", "Fixed in review");
                      onFeedback(res.message);
                    } catch (error) {
                      onFeedback(actionErrorMessage(error, "mark this finding fixed"));
                    }
                  })
                }
                data-testid={`mark-fixed-${finding.id}`}
              />
              <Button
                label={dismissOpen ? "Cancel dismiss" : "Dismiss with reason"}
                variant="ghost"
                size="sm"
                onClick={() => setDismissOpen((v) => !v)}
                data-testid={`dismiss-open-${finding.id}`}
              />
            </HStack>
            {dismissOpen && (
              <HStack gap={2} vAlign="end" wrap="wrap">
                <div style={{ flex: "1 1 260px" }}>
                  <TextInput
                    label="Why is this finding safe to dismiss?"
                    value={reason}
                    onChange={setReason}
                    placeholder="Intentional behavior covered by integration test"
                    data-testid={`dismiss-reason-${finding.id}`}
                  />
                </div>
                <Button
                  label="Confirm dismiss"
                  variant="secondary"
                  size="sm"
                  isDisabled={!reason.trim()}
                  isLoading={pending}
                  onClick={() =>
                    start(async () => {
                      try {
                        const res = await resolveRunFinding(runId, finding.id, "dismissed", reason);
                        onFeedback(res.message);
                        if (res.ok) setDismissOpen(false);
                      } catch (error) {
                        onFeedback(actionErrorMessage(error, "dismiss this finding"));
                      }
                    })
                  }
                  data-testid={`dismiss-confirm-${finding.id}`}
                />
              </HStack>
            )}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}

/** Evidence-first Run Detail screen with progressive disclosure for non-blocking notes and technical details. */
export function RunDetail({ run, runtime }: { run: RunView; runtime: string | null }) {
  const [pending, start] = useTransition();
  const [walkthrough, setWalkthrough] = useState<RunWalkthrough | null>(run.walkthrough);
  const [promoted, setPromoted] = useState<boolean>(Boolean(run.promotedToEvalAt));
  const [feedback, setFeedback] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  const review = (state: "approved" | "changes_requested", reason: string) =>
    start(async () => {
      try {
        const res = await submitHumanReview(run.id, state, reason);
        setFeedback(res.why);
      } catch (error) {
        setFeedback(actionErrorMessage(error, "record your review"));
      }
    });

  const explain = () =>
    start(async () => {
      setExplainError(null);
      try {
        const w = await explainRunSlice(run.id);
        if (w) setWalkthrough(w);
        else setExplainError("No walkthrough could be written for this commit right now. Please try again in a moment.");
      } catch (error) {
        setExplainError(actionErrorMessage(error, "explain this slice"));
      }
    });

  const policy = decideRun(run.hardFailures, run.assessments, run.checkMode);
  const approvalEval = evaluateApprovals(run.approvals, run.headSha, run.requiredApprovals, { author: run.author });
  const blocking = run.findings.filter((f) => isBlockingSeverity(f.severity));
  const openBlockingCount = blocking.filter((f) => f.status === "open").length;
  const nonBlocking = run.findings.filter((f) => !isBlockingSeverity(f.severity));
  const maxRounds = run.convergence?.maxRounds ?? 3;
  const circuitBreakerNote = run.notes.find((n) => n.toLowerCase().includes("circuit breaker"));
  const confirmedFollowUpFix = run.followUpSignals.find(
    (s) => s.status === "confirmed" && s.kind !== "github_revert_pr" && s.kind !== "git_revert_commit",
  );

  const techSummaryParts = [
    run.decider ?? "code",
    `${run.concerns.length} concern${run.concerns.length === 1 ? "" : "s"}`,
    run.costUsd !== null ? `$${run.costUsd.toFixed(4)}` : "cost unknown",
  ];
  if (run.precedentHits > 0) techSummaryParts.push(`${run.precedentHits} precedent hit${run.precedentHits === 1 ? "" : "s"}`);
  if (run.councilUsed) techSummaryParts.push("Council");

  const nitCount = nonBlocking.filter((f) => f.severity === "nit").length;
  const preExistingCount = nonBlocking.filter((f) => f.severity === "pre_existing").length;

  return (
    <VStack gap={4}>
      {/* 1. Evidence-first Header */}
      <VStack gap={1}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={1}>{`${run.repo}${run.pull ? `#${run.pull}` : ""}`}</Heading>
          <ResultBadge result={run.result} state={run.state} />
          <RiskTierBadge tier={run.riskTier} showTip />
          <HStack gap={1} vAlign="center">
            <Badge
              variant={run.convergence?.escalatedToHuman ? "warning" : "neutral"}
              label={`Round ${run.reviewRound} of ${maxRounds}`}
              data-testid="run-round-badge"
            />
            <InfoTip size="sm" label={HELP_COPY.convergence.label} content={HELP_COPY.convergence.content} />
          </HStack>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap" data-testid="run-secondary-badges">
          <Text type="supporting" color="secondary">
            {run.checkMode === "enforce" ? "Enforce mode" : "Report only mode"}
          </Text>
          <PrecedentBadge hits={run.precedentHits} />
          <CouncilBadge used={run.councilUsed} />
          <SyntheticBadge synthetic={run.synthetic} />
        </HStack>
        <Text color="secondary">
          {run.title || "Untitled pull request"} · <Text type="code">{run.headSha.slice(0, 12)}</Text>
          {run.author ? ` · by ${run.author}` : ""}
          {run.riskSummary ? ` · ${run.riskSummary}` : ""}
          {` · ${run.reviewDepth} depth`}
        </Text>
      </VStack>

      {/* 2. Banners: Outdated commit, Circuit breaker, Verdict, Error, Reverted PR promotion */}
      {!run.isLatestForPull && (
        <Banner
          status="info"
          title="Outdated commit — a newer commit on this pull request has its own run"
          description={<Link href={`/runs/${run.latestRunId}`}>Open the newest run</Link>}
          data-testid="outdated-commit-notice"
        />
      )}
      {circuitBreakerNote && (
        <Banner status="warning" title="Automatic circuit breaker active" description={circuitBreakerNote} />
      )}
      {run.reason && (
        <Banner
          status={run.result === "fail" ? "error" : run.result === "waiting" ? "warning" : "success"}
          title={run.reason}
        />
      )}
      {run.error && <Banner status="error" title="This run could not be decided" description={run.error} />}
      {(run.revertedAt || confirmedFollowUpFix) && (
        <Card padding={4} data-testid="reverted-banner">
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
            <VStack gap={1}>
              <HStack gap={2} vAlign="center">
                <Badge
                  variant="error"
                  label={run.revertedAt ? "REVERTED AFTER MERGE" : "FOLLOW-UP FIX DETECTED"}
                />
                <Text weight="semibold">Turn this incident into a permanent regression test</Text>
              </HStack>
              <Text type="supporting" color="secondary">
                {run.revertedAt
                  ? `Reverted on ${new Date(run.revertedAt).toLocaleString()}. Promoting adds this pull request to AskWithAI's regression suite so future runtime versions must catch it before release.`
                  : `Follow-up fix commit ${confirmedFollowUpFix!.fixCommitSha.slice(0, 10)} ("${confirmedFollowUpFix!.fixMessage}") referenced this pull request. Promoting adds it to AskWithAI's regression suite so future runtime versions must catch it before release.`}
              </Text>
            </VStack>
            {promoted ? (
              <Badge variant="success" label="PROMOTED TO REGRESSION SUITE" data-testid="promoted-badge" />
            ) : (
              <Button
                label="Promote to AskWithAI regression suite"
                variant="primary"
                size="sm"
                isLoading={pending}
                onClick={() =>
                  start(async () => {
                    try {
                      const res = await promoteRunToRegression(run.id);
                      if (res.promoted) setPromoted(true);
                      setFeedback(res.message);
                    } catch (error) {
                      setFeedback(actionErrorMessage(error, "promote this pull request"));
                    }
                  })
                }
                data-testid="promote-regression-btn"
              />
            )}
          </HStack>
        </Card>
      )}

      {feedback && (
        <Banner status="info" title={feedback} data-testid="run-action-feedback" />
      )}

      {/* 3. Evidence & Rollback Card (Approvals + CI + PR Testing/Risk/Rollback) */}
      <Card padding={4} data-testid="evidence-rollback-card">
        <VStack gap={3}>
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text weight="semibold">Approvals &amp; Evidence</Text>
              <Badge
                variant={approvalEval.satisfied ? "success" : "warning"}
                label={`${approvalEval.validApprovals.length} of ${approvalEval.requiredCount} human approval${approvalEval.requiredCount === 1 ? "" : "s"}`}
                data-testid="approval-status-badge"
              />
              <InfoTip
                size="sm"
                label={HELP_COPY.commitPinnedApprovals.label}
                content={HELP_COPY.commitPinnedApprovals.content}
              />
            </HStack>
            {run.isLatestForPull && (run.result === "waiting" || !approvalEval.satisfied) && (
              <HStack gap={2}>
                <Button
                  label="Approve commit"
                  variant="primary"
                  size="sm"
                  isLoading={pending}
                  onClick={() => review("approved", "Approved in PullUp")}
                  data-testid="approve-commit-btn"
                />
                <Button
                  label="Request changes"
                  variant="secondary"
                  size="sm"
                  isLoading={pending}
                  onClick={() => review("changes_requested", "Changes requested in PullUp")}
                  data-testid="request-changes-btn"
                />
              </HStack>
            )}
          </HStack>

          <Text type="supporting" color="secondary" data-testid="approval-rules-note">
            {HELP_COPY.approvalRules.content}
          </Text>
          {approvalEval.validApprovals.length > 0 && (
            <Text type="supporting" color="secondary">
              Approved on commit <Text type="code">{run.headSha.slice(0, 7)}</Text> by{" "}
              {approvalEval.validApprovals.map((a) => a.name ?? a.login).join(", ")}.
            </Text>
          )}
          {approvalEval.dismissedApprovals.length > 0 && (
            <Text type="supporting" color="secondary">
              Dismissed {approvalEval.dismissedApprovals.length} approval{approvalEval.dismissedApprovals.length === 1 ? "" : "s"} from older commits.
            </Text>
          )}

          <Divider />

          <VStack gap={2}>
            <Text weight="semibold">CI</Text>
            {run.ci.length === 0 && (
              <Text type="supporting" color="secondary">
                No CI jobs recorded for this commit.
              </Text>
            )}
            {run.ci.map((j) => (
              <Text key={`${j.workflow}/${j.job}`} type="supporting">
                {j.workflow} / {j.job}: {j.attempts.join(" → ")}
              </Text>
            ))}
            {run.hardFailures.map((f, i) => (
              <HStack key={i} gap={2} vAlign="center">
                <Badge variant="error" label="HARD FAILURE" />
                <Text>{f.reason}</Text>
              </HStack>
            ))}
          </VStack>

          <Divider />

          <VStack gap={2} data-testid="pr-evidence-sections">
            <Text weight="semibold">Testing, Risk &amp; Rollback</Text>
            <Text type="supporting">
              <strong>Testing:</strong> {run.prEvidence?.testing ?? "Not provided in pull request description."}
            </Text>
            <Text type="supporting">
              <strong>Risk:</strong> {run.prEvidence?.risk ?? run.riskSummary ?? "Not provided in pull request description."}
            </Text>
            <Text type="supporting">
              <strong>How to revert:</strong> {run.prEvidence?.rollback ?? "Standard git revert of the merge commit."}
            </Text>
          </VStack>
        </VStack>
      </Card>

      {/* 4. Blocking findings only (Important & Security) */}
      <Card padding={4} data-testid="blocking-findings-card">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">Blocking findings</Text>
            <Badge
              variant={openBlockingCount > 0 ? "error" : "success"}
              label={openBlockingCount > 0 ? `${openBlockingCount} open` : "None open"}
            />
          </HStack>
          {blocking.length === 0 ? (
            <Text type="supporting" color="secondary">
              No Important or Security findings flagged on this commit.
            </Text>
          ) : (
            <VStack gap={2}>
              {blocking.map((f) => (
                <FindingRow key={f.id} runId={run.id} finding={f} onFeedback={setFeedback} />
              ))}
            </VStack>
          )}
        </VStack>
      </Card>

      {/* 5. On-demand "Explain this slice" walkthrough */}
      <Card padding={4} data-testid="explain-slice-card">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
            <VStack gap={0}>
              <HStack gap={1} vAlign="center">
                <Text weight="semibold">Explain this slice</Text>
                <InfoTip size="sm" label={HELP_COPY.explainSlice.label} content={HELP_COPY.explainSlice.content} />
              </HStack>
              <Text type="supporting" color="secondary">
                Plain-language walkthrough of the touched modules and key risks so you do not have to read trivial diff lines one by one.
              </Text>
            </VStack>
            {!walkthrough && (
              <Button
                label={explainError ? "Try again" : "Explain this slice"}
                variant="secondary"
                size="sm"
                isLoading={pending}
                onClick={explain}
                data-testid="explain-slice-btn"
              />
            )}
          </HStack>
          {explainError && !walkthrough && (
            <Text type="supporting" color="secondary" data-testid="explain-slice-error">
              {explainError}
            </Text>
          )}
          {walkthrough && (
            <VStack gap={2} data-testid="explain-slice-body">
              <Text>{walkthrough.summary}</Text>
              {walkthrough.files.map((file) => (
                <Text key={file.path} type="supporting" color="secondary">
                  <Text type="code">{file.path}</Text> — {file.explanation}
                </Text>
              ))}
            </VStack>
          )}
        </VStack>
      </Card>

      {/* 6. Progressive disclosure: Non-blocking notes (Nit / Pre-existing), collapsed by default */}
      {nonBlocking.length > 0 && (
        <Card padding={4} data-testid="non-blocking-notes-card">
          <Collapsible
            defaultIsOpen={false}
            trigger={
              <CardTrigger
                title="Non-blocking notes"
                summary={`${nonBlocking.length} note${nonBlocking.length === 1 ? "" : "s"} (${nitCount} nit · ${preExistingCount} pre-existing) — collapsed so they never clutter merge review`}
              />
            }
          >
            <VStack gap={2} style={{ paddingTop: 12 }}>
              {nonBlocking.map((f) => (
                <FindingRow key={f.id} runId={run.id} finding={f} onFeedback={setFeedback} />
              ))}
            </VStack>
          </Collapsible>
        </Card>
      )}

      {/* 7. Progressive disclosure: Technical details, collapsed by default */}
      <Card padding={4} data-testid="technical-details-card">
        <Collapsible
          defaultIsOpen={false}
          trigger={<CardTrigger title="Technical details" summary={techSummaryParts.join(" · ")} />}
        >
          <VStack gap={4} style={{ paddingTop: 12 }} data-testid="technical-details-body">
            {run.repoInstructions && (
              <Text type="supporting" color="secondary">
                Repository instructions from <Text type="code">{run.repoInstructions.sourceRef}</Text>: CLAUDE.md{" "}
                {run.repoInstructions.hasClaudeMd ? "loaded" : "not found"} · REVIEW.md{" "}
                {run.repoInstructions.hasReviewMd ? "loaded" : "not found"}
              </Text>
            )}

            {run.convergence && (
              <Text type="supporting" color="secondary">
                Convergence: Round {run.convergence.round} of {run.convergence.maxRounds} ·{" "}
                {run.convergence.diffOnly ? "diff-only re-review" : "full diff"} ·{" "}
                {run.convergence.suppressedDuplicates} duplicate{run.convergence.suppressedDuplicates === 1 ? "" : "s"} suppressed ·{" "}
                {run.convergence.precedentHits} precedent hit{run.convergence.precedentHits === 1 ? "" : "s"}
              </Text>
            )}

            {run.concerns.map((c) => {
              const a = run.assessments.find((x) => x.concern === c.concern);
              const p = policy.concerns.find((x) => x.concern === c.concern);
              return (
                <Card key={c.concern} padding={3} data-testid={`concern-${c.concern}`}>
                  <VStack gap={2}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">{CONCERN_LABEL[c.concern]}</Text>
                      {a && (
                        <Badge
                          variant={a.answer === "risky" ? "error" : a.answer === "safe" ? "success" : "neutral"}
                          label={`${a.answer ?? "no answer"}${a.final ? "" : " (provisional)"}`}
                        />
                      )}
                      {p && (
                        <Badge
                          variant={p.outcome === "fail" ? "error" : p.outcome === "pass" ? "success" : "warning"}
                          label={`policy: ${p.outcome}`}
                        />
                      )}
                      <SyntheticBadge synthetic={a?.synthetic} />
                    </HStack>
                    <Text color="secondary">{c.summary}</Text>
                    {a && (
                      <HStack gap={1} vAlign="center" wrap="wrap">
                        <Text type="supporting">
                          {a.provider} · {a.status} · answered by {a.answeredBy ?? "?"} · {HELP_COPY.riskProbability.label}:{" "}
                          {a.probability === null ? "n/a" : a.probability.toFixed(2)}
                        </Text>
                        <InfoTip size="sm" label={HELP_COPY.riskProbability.label} content={HELP_COPY.riskProbability.content} />
                      </HStack>
                    )}
                    {a && (
                      <Text type="supporting">
                        cost{" "}
                        {a.costUsd === null ? "unknown" : `$${a.costUsd.toFixed(4)}`}
                        {a.decisionId ? ` · ${a.decisionId}` : ""}
                        {a.error ? ` · ${a.error}` : ""}
                      </Text>
                    )}
                    {p && <Text type="supporting">{p.reason}</Text>}
                    {a?.verified.map((q, i) => (
                      <Text key={i} type="code">
                        &gt; {q.quote}
                      </Text>
                    ))}
                  </VStack>
                </Card>
              );
            })}

            {run.agentSteps.length > 0 && (
              <VStack gap={1} data-testid="agent-steps">
                <Text weight="semibold">Agent steps ({run.harness ?? "scripted"})</Text>
                {run.agentSteps.map((s, i) => (
                  <Text key={i} type="supporting">
                    {i + 1}. <Text type="code">{s.tool}</Text> {s.summary}
                  </Text>
                ))}
              </VStack>
            )}

            {run.notes.length > 0 && (
              <VStack gap={1}>
                <Text weight="semibold">Notes</Text>
                {run.notes.map((n, i) => (
                  <Text key={i} type="supporting" color="secondary">
                    • {n}
                  </Text>
                ))}
              </VStack>
            )}

            {runtime && run.concerns.length > 0 && (
              <VStack gap={2}>
                <Text weight="semibold">Decisions in AskWithAI for this commit</Text>
                <DecisionFeed runtime={runtime} traceId={run.headSha} limit={20} />
              </VStack>
            )}
          </VStack>
        </Collapsible>
      </Card>
    </VStack>
  );
}
