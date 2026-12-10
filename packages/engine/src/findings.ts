/**
 * Severity-tagged review findings across PullUp's three review passes
 * (CI hygiene, bug severity, and security risk).
 *
 * Only open `important` and `security` findings block merge. `nit` and
 * `pre_existing` findings are surfaced as collapsed non-blocking notes so they
 * never stall a pull request.
 */

export const FINDING_SEVERITIES = ["important", "security", "nit", "pre_existing"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_SEVERITY_LABEL: Record<FindingSeverity, string> = {
  important: "Important",
  security: "Security",
  nit: "Nit",
  pre_existing: "Pre-existing",
};

export const REVIEW_PASSES = ["ci_hygiene", "bug_severity", "security_risk"] as const;
export type ReviewPass = (typeof REVIEW_PASSES)[number];

export const REVIEW_PASS_LABEL: Record<ReviewPass, string> = {
  ci_hygiene: "CI hygiene",
  bug_severity: "Bug review",
  security_risk: "Security review",
};

export type FindingStatus = "open" | "fixed" | "dismissed";

export interface Finding {
  id: string;
  /** Stable fingerprint used to avoid re-posting duplicate findings on later rounds. */
  fingerprint: string;
  pass: ReviewPass;
  severity: FindingSeverity;
  title: string;
  summary: string;
  where: string;
  quote: string;
  /** True when the quote was verified against the actual diff or CI log. */
  quoteVerified: boolean;
  /** Optional shared category (e.g. "missing-auth-check") so whole bug classes are flagged at once. */
  bugClass?: string | null;
  /** Who produced this finding inside AskWithAI (fast, reasoning, council, precedent, rules, person:<login>). */
  answeredBy: string | null;
  decisionId: string | null;
  costUsd: number | null;
  roundIntroduced: number;
  status: FindingStatus;
  resolvedBy?: string | null;
  resolvedReason?: string | null;
  resolvedAt?: string | null;
}

export function isBlockingSeverity(severity: FindingSeverity): boolean {
  return severity === "important" || severity === "security";
}

export function findingFingerprint(f: Pick<Finding, "pass" | "severity" | "where" | "bugClass" | "title">): string {
  const fileOnly = f.where.split(":")[0]?.trim().toLowerCase() ?? "";
  const category = (f.bugClass ?? f.title).trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
  return `${f.pass}:${f.severity}:${fileOnly}:${category}`;
}

/**
 * Convergence guardrail #2: do not re-post findings already posted or resolved
 * on earlier rounds. Returns the merged findings list plus how many incoming
 * duplicates were suppressed.
 */
export function deduplicateFindings(
  previous: readonly Finding[],
  incoming: readonly Finding[],
): { merged: Finding[]; added: Finding[]; suppressedCount: number } {
  const seen = new Set(previous.map((f) => f.fingerprint || findingFingerprint(f)));
  const added: Finding[] = [];
  let suppressedCount = 0;

  for (const item of incoming) {
    const fp = item.fingerprint || findingFingerprint(item);
    if (seen.has(fp)) {
      suppressedCount++;
      continue;
    }
    seen.add(fp);
    added.push({ ...item, fingerprint: fp });
  }

  return { merged: [...previous, ...added], added, suppressedCount };
}

export function blockingFindings(findings: readonly Finding[]): Finding[] {
  return findings.filter((f) => f.status === "open" && isBlockingSeverity(f.severity));
}

export function nonBlockingFindings(findings: readonly Finding[]): Finding[] {
  return findings.filter((f) => f.status !== "open" || !isBlockingSeverity(f.severity));
}
