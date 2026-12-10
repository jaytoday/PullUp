import { blockingFindings, parseDiff } from "@pullup/engine";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { runs, type RunWalkthrough } from "@/lib/db/schema";
import type { PipelineDeps } from "./pipeline";

/**
 * Generates an on-demand plain-language walkthrough ("Explain this slice") for
 * a run so a reviewer can understand the touched modules and key risks without
 * reading trivial lines of the diff one by one.
 */
export async function generateRunWalkthrough(runId: string, deps: PipelineDeps): Promise<RunWalkthrough | null> {
  const [row] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!row) return null;
  if (row.walkthrough) return row.walkthrough;

  const diff = row.pull !== null ? await deps.github.pullDiff(row.repo, row.pull).catch(() => "") : "";
  const parsed = parseDiff(diff);
  const openBlocking = blockingFindings(row.findings);

  const files = parsed.map((f) => {
    const added = f.lines.filter((l) => l.kind === "add").length;
    const removed = f.lines.filter((l) => l.kind === "remove").length;
    const fileFindings = openBlocking.filter((item) => item.where.startsWith(f.path));
    const action = f.status === "added" ? "Adds" : f.status === "deleted" ? "Removes" : "Updates";
    const findingNote = fileFindings.length
      ? ` Attention: ${fileFindings.map((x) => x.title).join("; ")}.`
      : " No blocking findings in this file.";
    return {
      path: f.path,
      explanation: `${action} ${f.path} (+${added} / -${removed} lines).${findingNote}`,
    };
  });

  const areas = [...new Set(parsed.map((f) => f.path.split("/").slice(0, 2).join("/")))];
  const areaText = areas.length ? areas.join(", ") : "no code files";
  const tierText = row.riskTier ? `${row.riskTier.toUpperCase()} risk` : "standard risk";
  const summaryParts = [
    `This pull request ("${row.title || `#${row.pull ?? row.headSha.slice(0, 7)}`}") touches ${parsed.length} file${parsed.length === 1 ? "" : "s"} across ${areaText} and is classified as ${tierText}.`,
  ];
  if (openBlocking.length) {
    summaryParts.push(
      `There ${openBlocking.length === 1 ? "is" : "are"} ${openBlocking.length} open blocking finding${openBlocking.length === 1 ? "" : "s"} to resolve before merging.`,
    );
  } else if (row.requiredApprovals > 0) {
    summaryParts.push(
      `Automated checks found no open blocking issues; ${row.requiredApprovals} commit-pinned human approval${row.requiredApprovals === 1 ? "" : "s"} ${row.requiredApprovals === 1 ? "is" : "are"} required.`,
    );
  } else {
    summaryParts.push("Automated checks passed with no blocking findings and 0 human approvals required.");
  }
  if (row.prEvidence?.rollback) {
    summaryParts.push(`Rollback plan: ${row.prEvidence.rollback}`);
  }

  const walkthrough: RunWalkthrough = {
    summary: summaryParts.join(" "),
    files: files.length
      ? files
      : [{ path: "(summary)", explanation: row.reason ?? "No diff files were attached to this commit." }],
    generatedAt: deps.now().toISOString(),
  };

  await db.update(runs).set({ walkthrough }).where(eq(runs.id, runId));
  return walkthrough;
}
