"use client";

import { useState, useTransition } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Link } from "@astryxdesign/core/Link";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { blockingFindings, evaluateApprovals } from "@pullup/engine/browser";
import { submitHumanReview } from "@/app/(app)/runs/actions";
import { ReviewsScreen } from "@/components/kit/kit-pages";
import {
  actionErrorMessage,
  FindingSeverityBadge,
  RiskTierBadge,
  SyntheticBadge,
} from "@/components/shared/ui-helpers";
import type { RunView } from "@/lib/view-types";

type ReviewsSubTab = "pulls" | "askwithai";

/** One waiting pull request. Each card tracks its own pending state so one click does not spin every card. */
function WaitingRunCard({ run: r, onFeedback }: { run: RunView; onFeedback: (msg: string) => void }) {
  const [pending, start] = useTransition();
  const approvalEval = evaluateApprovals(r.approvals, r.headSha, r.requiredApprovals, { author: r.author });
  const openBlocking = blockingFindings(r.findings);
  const maxRounds = r.convergence?.maxRounds ?? 3;
  const pullLabel = `${r.repo}${r.pull ? `#${r.pull}` : ""}`;
  const review = (state: "approved" | "changes_requested", reason: string) =>
    start(async () => {
      try {
        const res = await submitHumanReview(r.id, state, reason);
        onFeedback(res.why);
      } catch (error) {
        onFeedback(actionErrorMessage(error, `record your review of ${pullLabel}`));
      }
    });

  return (
    <Card padding={4} data-testid={`waiting-run-${r.id}`}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Link href={`/runs/${r.id}`}>
              <Text weight="semibold">{`${pullLabel} ${r.title}`.trim()}</Text>
            </Link>
            <RiskTierBadge tier={r.riskTier} />
            <Badge
              variant={approvalEval.satisfied ? "success" : "warning"}
              label={`${approvalEval.validApprovals.length} of ${approvalEval.requiredCount} human approval${approvalEval.requiredCount === 1 ? "" : "s"}`}
            />
            <Badge variant="neutral" label={`Round ${r.reviewRound} of ${maxRounds}`} />
            <SyntheticBadge synthetic={r.synthetic} />
          </HStack>
          <HStack gap={2}>
            <Button
              label="Approve commit"
              variant="primary"
              size="sm"
              aria-label={`Approve commit for ${pullLabel}`}
              isLoading={pending}
              onClick={() => review("approved", "Approved from Reviews queue")}
              data-testid={`queue-approve-${r.id}`}
            />
            <Button
              label="Request changes"
              variant="secondary"
              size="sm"
              aria-label={`Request changes for ${pullLabel}`}
              isLoading={pending}
              onClick={() => review("changes_requested", "Changes requested from Reviews queue")}
            />
          </HStack>
        </HStack>

        <Text type="supporting" color="secondary">
          {r.reason ?? r.riskSummary ?? "Waiting for human review."} · commit{" "}
          <Text type="code">{r.headSha.slice(0, 7)}</Text>
          {r.author ? ` · by ${r.author}` : ""}
        </Text>

        {openBlocking.length > 0 && (
          <VStack gap={1}>
            {openBlocking.slice(0, 3).map((f) => (
              <VStack key={f.id} gap={0}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <FindingSeverityBadge severity={f.severity} />
                  <Text type="supporting" weight="semibold">
                    {f.title}
                  </Text>
                  <Text type="code" color="secondary">
                    {f.where}
                  </Text>
                </HStack>
                {f.quote && (
                  <Text type="code">
                    &gt; {f.quote}
                  </Text>
                )}
              </VStack>
            ))}
          </VStack>
        )}
      </VStack>
    </Card>
  );
}

export function ReviewsView({ waitingRuns, runtime }: { waitingRuns: RunView[]; runtime: string | null }) {
  const [subTab, setSubTab] = useState<ReviewsSubTab>("pulls");
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <VStack gap={4}>
      <SegmentedControl
        label="Reviews view"
        value={subTab}
        onChange={(v) => setSubTab(v === "askwithai" ? "askwithai" : "pulls")}
      >
        <SegmentedControlItem
          value="pulls"
          label={`Pull requests waiting (${waitingRuns.length})`}
          data-testid="reviews-tab-pulls"
        />
        <SegmentedControlItem
          value="askwithai"
          label="AskWithAI review queue"
          data-testid="reviews-tab-askwithai"
        />
      </SegmentedControl>

      {feedback && <Banner status="info" title={feedback} />}

      {subTab === "pulls" && (
        <VStack gap={3} data-testid="reviews-pulls-list">
          {waitingRuns.length === 0 ? (
            <EmptyState
              title="No pull requests waiting on you"
              description="All current pull requests either passed automatically or have their required human approvals. Switch to AskWithAI review queue to check for pending runtime escalations."
            />
          ) : (
            waitingRuns.map((r) => <WaitingRunCard key={r.id} run={r} onFeedback={setFeedback} />)
          )}
        </VStack>
      )}

      {subTab === "askwithai" && (
        <VStack gap={3} data-testid="reviews-askwithai-tab">
          <Text type="supporting" color="secondary">
            Settle AskWithAI escalations and missing-fact requests from the keyboard: press 1 or 2 to choose, r to add a reason, Enter to settle.
          </Text>
          <ReviewsScreen runtime={runtime} />
        </VStack>
      )}
    </VStack>
  );
}
