/**
 * Repository instruction files (`CLAUDE.md` and `REVIEW.md`) and pull-request
 * evidence sections ("Testing", "Risk", "How to revert").
 *
 * Safety invariant: `CLAUDE.md` and `REVIEW.md` are always read strictly from
 * the repository's default branch, never from the pull request branch.
 */

export interface RepoInstructions {
  claudeMd: string | null;
  reviewMd: string | null;
  /** The default branch ref these files were read from (e.g. "main"). */
  sourceRef: string;
  truncated?: boolean;
}

const DEFAULT_MAX_INSTRUCTION_CHARS = 4000;

/** Formats default-branch `CLAUDE.md` and `REVIEW.md` into a bounded string for AskWithAI input. */
export function formatRepoInstructions(
  instructions: RepoInstructions | null | undefined,
  maxChars = DEFAULT_MAX_INSTRUCTION_CHARS,
): { text: string; truncated: boolean; hasClaudeMd: boolean; hasReviewMd: boolean } {
  if (!instructions) return { text: "", truncated: false, hasClaudeMd: false, hasReviewMd: false };
  const parts: string[] = [];
  const hasClaudeMd = Boolean(instructions.claudeMd?.trim());
  const hasReviewMd = Boolean(instructions.reviewMd?.trim());

  if (hasReviewMd) parts.push(`## REVIEW.md (from ${instructions.sourceRef})\n${instructions.reviewMd!.trim()}`);
  if (hasClaudeMd) parts.push(`## CLAUDE.md (from ${instructions.sourceRef})\n${instructions.claudeMd!.trim()}`);

  const combined = parts.join("\n\n");
  if (combined.length <= maxChars) {
    return { text: combined, truncated: false, hasClaudeMd, hasReviewMd };
  }
  return {
    text: `${combined.slice(0, Math.max(0, maxChars - 16)).trimEnd()}\n... [truncated]`,
    truncated: true,
    hasClaudeMd,
    hasReviewMd,
  };
}

export interface PrEvidenceSections {
  summary: string | null;
  testing: string | null;
  risk: string | null;
  rollback: string | null;
}

function matchSectionKind(heading: string): keyof PrEvidenceSections | null {
  const h = heading.trim().toLowerCase();
  if (/^(?:testing|test plan|how (?:this|it) was tested|verification)\b/.test(h)) return "testing";
  if (/^(?:risk|risks|blast radius|impact)\b/.test(h)) return "risk";
  if (/^(?:how to revert|rollback|revert plan|undo)\b/.test(h)) return "rollback";
  if (/^(?:summary|overview|what changed|why)\b/.test(h)) return "summary";
  return null;
}

/**
 * Extracts structured Summary, Testing, Risk, and How to revert sections from
 * a pull request's Markdown description for the Evidence & Rollback card.
 */
export function parsePrEvidence(body: string | null | undefined): PrEvidenceSections {
  const result: PrEvidenceSections = { summary: null, testing: null, risk: null, rollback: null };
  if (!body || !body.trim()) return result;

  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let current: keyof PrEvidenceSections | null = "summary";
  const buckets: Record<keyof PrEvidenceSections, string[]> = { summary: [], testing: [], risk: [], rollback: [] };

  for (const line of lines) {
    const headingMatch = /^#{1,4}\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      current = matchSectionKind(headingMatch[1]!);
      continue;
    }
    const boldLabelMatch = /^\*\*(Testing|Test plan|Risk|Blast radius|How to revert|Rollback)\*\*:?\s*(.*)$/i.exec(line.trim());
    if (boldLabelMatch) {
      const kind = matchSectionKind(boldLabelMatch[1]!);
      if (kind) {
        current = kind;
        if (boldLabelMatch[2]?.trim()) buckets[kind].push(boldLabelMatch[2].trim());
        continue;
      }
    }
    if (current) buckets[current].push(line);
  }

  for (const key of ["summary", "testing", "risk", "rollback"] as const) {
    const text = buckets[key].join("\n").trim();
    result[key] = text.length > 0 ? text : null;
  }
  return result;
}
