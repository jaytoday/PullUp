import { blockingFindings } from "@pullup/engine";
import { Heading } from "@/components/kit/server-safe";
import { ReviewsView } from "@/components/reviews/reviews-view";
import { connectionStatus } from "@/server/connection";
import { listRuns } from "@/server/views";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reviews" };

export default async function ReviewsPage() {
  const [status, allRuns] = await Promise.all([connectionStatus(), listRuns(200)]);
  // Only a pull request's newest commit can still need a decision; older commits are replaced by it.
  const waitingRuns = allRuns.filter(
    (r) => r.isLatestForPull && (r.result === "waiting" || blockingFindings(r.findings).length > 0),
  );
  return (
    <>
      <Heading
        title="Reviews"
        description="Pull requests waiting on a commit-pinned human approval or an unresolved blocking finding, plus AskWithAI's keyboard review queue."
      />
      <ReviewsView waitingRuns={waitingRuns} runtime={status.kitReady ? status.runtime : null} />
    </>
  );
}
