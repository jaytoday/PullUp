import { desc } from "drizzle-orm";
import { Heading } from "@/components/kit/server-safe";
import { DemoControls } from "@/components/quality/demo-controls";
import { QualityView } from "@/components/quality/quality-view";
import { db } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { connectionStatus } from "@/server/connection";
import { getLearningCandidate, listPromotedRegressionCases } from "@/server/learning";
import { listPendingFollowUpSignals } from "@/server/outcomes";
import { computeQualityScorecard } from "@/server/quality";
import { runCounts, toSignalView } from "@/server/views";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quality" };

export default async function QualityPage({ searchParams }: { searchParams: Promise<{ repo?: string }> }) {
  const { repo } = await searchParams;
  // Newest repository first, matching the scorecard's own default when no ?repo= is given.
  const repoNames = (await db.select({ fullName: repos.fullName }).from(repos).orderBy(desc(repos.createdAt))).map(
    (r) => r.fullName,
  );
  const selectedRepo = repo && repoNames.includes(repo) ? repo : undefined;
  const [status, scorecard, counts, candidate, regressionCases] = await Promise.all([
    connectionStatus(),
    computeQualityScorecard(selectedRepo),
    runCounts(),
    getLearningCandidate(),
    listPromotedRegressionCases(),
  ]);
  const pendingSignals = (await listPendingFollowUpSignals(scorecard.repo)).map(toSignalView);
  const showDemo = status.demo || process.env.NODE_ENV === "development";
  return (
    <>
      <Heading
        title="Quality"
        description="Track reviewer time saved against post-merge safety guardrails, automatic revert-spike protection, and AskWithAI serving modes."
      />
      <div style={{ display: "grid", gap: 20 }}>
        {showDemo && status.demo && <DemoControls />}
        <QualityView
          scorecard={scorecard}
          repoNames={repoNames}
          demo={status.demo}
          counts={counts}
          runtime={status.kitReady ? status.runtime : null}
          candidate={candidate}
          regressionCases={regressionCases}
          pendingSignals={pendingSignals}
        />
      </div>
    </>
  );
}
