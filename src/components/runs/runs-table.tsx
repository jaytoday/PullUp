"use client";

import { useMemo, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Link } from "@astryxdesign/core/Link";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Table } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { blockingFindings, evaluateApprovals } from "@pullup/engine/browser";
import {
  connectRepoHint,
  CouncilBadge,
  PrecedentBadge,
  RiskTierBadge,
  RoundCapBadge,
  SyntheticBadge,
} from "@/components/shared/ui-helpers";
import type { RunView } from "@/lib/view-types";
import { ResultBadge } from "./result-badge";

type RunFilter = "all" | "needs_human" | "blocked" | "reverted";

// "Needs human" and "Blocked" only count a pull request's newest commit: an older commit
// that was waiting or blocked is already replaced by the newer run.
const needsHuman = (r: RunView) => r.isLatestForPull && r.result === "waiting";
const isBlocked = (r: RunView) =>
  r.isLatestForPull && (r.result === "fail" || blockingFindings(r.findings).length > 0 || r.hardFailures.length > 0);

export function RunsTable({ runs, demo }: { runs: RunView[]; demo: boolean }) {
  const [filter, setFilter] = useState<RunFilter>("all");

  const counts = useMemo(
    () => ({
      all: runs.length,
      needsHuman: runs.filter(needsHuman).length,
      blocked: runs.filter(isBlocked).length,
      reverted: runs.filter((r) => Boolean(r.revertedAt)).length,
    }),
    [runs],
  );

  const filtered = useMemo(() => {
    if (filter === "needs_human") return runs.filter(needsHuman);
    if (filter === "blocked") return runs.filter(isBlocked);
    if (filter === "reverted") return runs.filter((r) => Boolean(r.revertedAt));
    return runs;
  }, [runs, filter]);

  if (!runs.length) {
    return (
      <EmptyState
        title="No runs yet"
        description={connectRepoHint(demo, "A run appears each time CI finishes on a pull request commit.")}
      />
    );
  }

  return (
    <VStack gap={3}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
        <SegmentedControl
          label="Filter runs"
          value={filter}
          onChange={(v) => setFilter(v as RunFilter)}
          data-testid="runs-filter"
        >
          <SegmentedControlItem value="all" label={`All (${counts.all})`} data-testid="runs-filter-all" />
          <SegmentedControlItem value="needs_human" label={`Needs human (${counts.needsHuman})`} data-testid="runs-filter-waiting" />
          <SegmentedControlItem value="blocked" label={`Blocked (${counts.blocked})`} data-testid="runs-filter-blocked" />
          <SegmentedControlItem value="reverted" label={`Reverted (${counts.reverted})`} data-testid="runs-filter-reverted" />
        </SegmentedControl>
      </HStack>

      {filtered.length === 0 ? (
        <EmptyState title="No matching runs" description="Try switching back to All to see every pull request run." />
      ) : (
        <Table<RunView & Record<string, unknown>>
          data={filtered as Array<RunView & Record<string, unknown>>}
          idKey="id"
          density="compact"
          hasHover
          data-testid="runs-table"
          columns={[
            {
              key: "title",
              header: "Pull request",
              renderCell: (r) => (
                <VStack gap={0}>
                  <Link href={`/runs/${r.id}`}>{`${r.repo}${r.pull ? `#${r.pull}` : ""} ${r.title}`.trim()}</Link>
                  <HStack gap={1} wrap="wrap">
                    <PrecedentBadge hits={r.precedentHits} />
                    <CouncilBadge used={r.councilUsed} label="Council" />
                    {r.revertedAt && <Badge variant="error" label="REVERTED" />}
                    {!r.isLatestForPull && <Badge variant="neutral" label="Outdated commit" />}
                    <SyntheticBadge synthetic={r.synthetic} />
                  </HStack>
                </VStack>
              ),
            },
            { key: "result", header: "Check", renderCell: (r) => <ResultBadge result={r.result} state={r.state} /> },
            { key: "risk", header: "Risk tier", renderCell: (r) => <RiskTierBadge tier={r.riskTier} /> },
            {
              key: "approvals",
              header: "Approvals",
              renderCell: (r) => {
                const ev = evaluateApprovals(r.approvals, r.headSha, r.requiredApprovals, { author: r.author });
                return (
                  <Text type="code" color={ev.satisfied ? "secondary" : "primary"}>
                    {ev.validApprovals.length}/{ev.requiredCount}
                  </Text>
                );
              },
            },
            {
              key: "round",
              header: "Round",
              renderCell: (r) => {
                const max = r.convergence?.maxRounds ?? 3;
                return (
                  <HStack gap={1} vAlign="center">
                    <Text type="code">
                      {r.reviewRound}/{max}
                    </Text>
                    <RoundCapBadge escalated={r.convergence?.escalatedToHuman} />
                  </HStack>
                );
              },
            },
            {
              key: "blocking",
              header: "Blocking",
              renderCell: (r) => {
                const open = blockingFindings(r.findings).length;
                if (r.hardFailures.length > 0) return <Badge variant="error" label="Hard failure" />;
                if (open > 0) return <Badge variant="error" label={`${open} open`} />;
                return (
                  <Text type="supporting" color="secondary">
                    0
                  </Text>
                );
              },
            },
            {
              key: "at",
              header: "When",
              renderCell: (r) => <Text type="supporting">{new Date(r.firstSeenAt).toLocaleString()}</Text>,
            },
          ]}
        />
      )}
    </VStack>
  );
}
