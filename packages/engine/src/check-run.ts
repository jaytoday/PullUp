import { CONCERN_LABEL } from "./config";
import { FINDING_SEVERITY_LABEL } from "./findings";
import type { Assessment, CheckMode, RunDecision } from "./policy";
import { RISK_TIER_LABEL } from "./risk";

/**
 * What the "PullUp" check run on GitHub shows. In Report only mode the
 * conclusion is always neutral (it never blocks a merge) and the would-be
 * result is in the title. In Enforce mode a pass is success, a fail is
 * failure, and a run waiting for a person stays in progress with Pass and
 * Fail buttons.
 */

export interface CheckRunView {
  status: "in_progress" | "completed";
  conclusion: "success" | "failure" | "neutral" | null;
  title: string;
  summary: string;
}

const WORD = { pass: "pass", fail: "fail", waiting: "wait for a person" } as const;

function concernLines(a: Assessment, outcome: string, reason: string): string[] {
  const p = a.probability === null ? "" : ` (p(risky) = ${a.probability.toFixed(2)})`;
  const lines = [`#### ${CONCERN_LABEL[a.concern]}: ${outcome}`, `${a.answer ?? "no answer"}${a.final ? "" : " (provisional)"}${p}, answered by ${a.answeredBy ?? a.provider}${a.synthetic ? " · simulated" : ""}. ${reason}`];
  for (const q of a.verified.slice(0, 3)) lines.push(`> \`${q.quote.replace(/`/g, "'").slice(0, 200)}\``);
  if (a.decisionId) lines.push(`Decision \`${a.decisionId}\``);
  lines.push("");
  return lines;
}

export function checkRunView(decision: RunDecision, assessments: Assessment[], mode: CheckMode, notes: string[] = []): CheckRunView {
  const lines: string[] = [];
  if (mode === "report_only") lines.push("**Report only**: PullUp records what it would decide and never blocks a merge.", "");
  if (decision.risk) {
    lines.push(`**Risk tier:** ${RISK_TIER_LABEL[decision.risk.tier]} — ${decision.risk.reason}`);
  }
  if (decision.approvals) {
    lines.push(`**Human approvals:** ${decision.approvals.summary}`);
  }
  if (decision.convergence && decision.convergence.round > 1) {
    lines.push(`**Review round:** ${decision.convergence.round} of ${decision.convergence.maxRounds} — ${decision.convergence.reason}`);
  }
  if (decision.risk || decision.approvals || (decision.convergence && decision.convergence.round > 1)) lines.push("");
  if (decision.blockers.actionability === "fixable_by_commit") {
    lines.push(
      `**Next step (fixable by commit):** ${decision.blockers.commitFixable.length} item${decision.blockers.commitFixable.length === 1 ? "" : "s"} a follow-up commit can resolve:`,
    );
    for (const item of decision.blockers.commitFixable) {
      lines.push(`- ${item.where ? `\`${item.where}\` — ` : ""}${item.summary}`);
    }
    lines.push("");
  } else if (decision.blockers.actionability === "waiting_for_human") {
    lines.push(
      `**Next step (human required — do not push commits):** ${decision.blockers.humanOnly.map((i) => i.summary).join(" ")}`,
      "",
    );
  } else if (decision.blockers.actionability === "mixed") {
    lines.push(
      `**Next step (fixable by commit):** ${decision.blockers.commitFixable.length} item${decision.blockers.commitFixable.length === 1 ? "" : "s"} a follow-up commit can resolve:`,
    );
    for (const item of decision.blockers.commitFixable) {
      lines.push(`- ${item.where ? `\`${item.where}\` — ` : ""}${item.summary}`);
    }
    lines.push(
      `**Also waiting for a person:** ${decision.blockers.humanOnly.map((i) => i.summary).join(" ")}`,
      "",
    );
  }
  lines.push(decision.reason, "");
  for (const f of decision.hardFailures) lines.push(`- Hard failure: ${f.reason}`);
  for (const bf of decision.blockingFindings ?? []) {
    lines.push(`#### [${FINDING_SEVERITY_LABEL[bf.severity]}] ${bf.title} (${bf.where})`);
    lines.push(bf.summary);
    if (bf.quote) lines.push(`> \`${bf.quote.replace(/`/g, "'").slice(0, 200)}\``);
    lines.push("");
  }
  for (const c of decision.concerns) {
    const a = assessments.find((x) => x.concern === c.concern);
    if (a) lines.push(...concernLines(a, c.outcome, c.reason));
  }
  for (const n of notes) lines.push(`_Note: ${n}_`);
  const summary = lines.join("\n").slice(0, 60_000);
  if (mode === "report_only") return { status: "completed", conclusion: "neutral", title: `Report only: would ${WORD[decision.result]}`, summary };
  if (decision.result === "waiting") return { status: "in_progress", conclusion: null, title: "Waiting for a person", summary };
  return { status: "completed", conclusion: decision.result === "pass" ? "success" : "failure", title: decision.result === "pass" ? "Passed" : "Failed", summary };
}
