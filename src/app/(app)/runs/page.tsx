import { Heading } from "@/components/kit/server-safe";
import { RunsTable } from "@/components/runs/runs-table";
import { isDemo } from "@/server/demo";
import { listRuns } from "@/server/views";

export const dynamic = "force-dynamic";
export const metadata = { title: "Runs" };

export default async function RunsPage() {
  const runs = await listRuns();
  return (
    <>
      <Heading
        title="Runs"
        description="Every pull request commit checked by PullUp: risk tier, commit-pinned human approvals, review round, blocking findings, and AskWithAI precedent savings."
      />
      <RunsTable runs={runs} demo={isDemo()} />
    </>
  );
}
