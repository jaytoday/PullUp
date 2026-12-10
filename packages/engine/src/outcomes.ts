/**
 * Pure parser for post-merge follow-up signals in commit messages and pull request
 * titles/bodies. Detects GitHub revert pull requests, command-line `git revert`
 * commits, `Fixes: <sha>` trailers, `fix` + commit hash references, and explicit
 * follow-up/regression pull request references.
 */

export type FollowUpKind =
  | "github_revert_pr"
  | "git_revert_commit"
  | "fixes_trailer"
  | "fix_commit_ref"
  | "fix_pr_ref";

export type FollowUpConfidence = "high" | "medium";

export interface DetectedFollowUp {
  kind: FollowUpKind;
  confidence: FollowUpConfidence;
  /** Lowercase 7–40 character commit hash prefix, when a commit hash was referenced. */
  targetShaPrefix: string | null;
  /** Pull request number, when a pull request was referenced. */
  targetPull: number | null;
  /** Short excerpt of the text that triggered this match. */
  matchedPhrase: string;
}

const FIX_KEYWORD = /\b(?:fix|fixes|fixed|fixing|bugfix|hotfix|regression|regressions)\b/i;

/**
 * Context immediately before a commit hash that usually means the hash is NOT
 * the buggy commit being fixed (e.g., resolving a merge conflict or cherry-picking).
 */
const EXCLUDED_HASH_CONTEXT = /\b(?:merge\s+conflict|conflict(?:s|ed|ing)?|cherry[- ]?pick(?:ed|ing)?|rebas(?:e|ed|ing))\b[^.\n]{0,40}$/i;

/**
 * Matches a 7–40 character hex commit hash that is not part of a CSS hex color
 * (`#abcdef`), a UUID (`550e8400-e29b-...`), a longer hex string, or a hyphenated token.
 */
const COMMIT_HASH_RE = /(?<![#0-9a-fA-F-])([0-9a-f]{7,40})(?![0-9a-fA-F-])/gi;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isLikelySha(hex: string, explicitCommitContext: boolean): boolean {
  if (hex.length < 7 || hex.length > 40) return false;
  // Purely numeric 7–11 character strings are usually dates (20261125) or ticket IDs,
  // unless explicitly introduced by a trailer or `commit <sha>`.
  if (!explicitCommitContext && hex.length < 12 && /^[0-9]+$/.test(hex)) return false;
  return true;
}

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 24);
  const end = Math.min(text.length, index + length + 24);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

/**
 * Scans commit message text or merged pull request text for references to an
 * earlier buggy commit or pull request. Returns deduplicated matches ordered
 * from highest priority to lowest.
 */
export function detectFollowUpReferences(text: string, repo: string): DetectedFollowUp[] {
  if (!text.trim()) return [];

  const results: DetectedFollowUp[] = [];
  const seenShas = new Set<string>();
  const seenPulls = new Set<number>();

  const pushSha = (item: DetectedFollowUp) => {
    const key = item.targetShaPrefix?.toLowerCase();
    if (!key) return;
    // Skip if we already recorded a matching prefix (either direction).
    for (const existing of seenShas) {
      if (existing.startsWith(key) || key.startsWith(existing)) return;
    }
    seenShas.add(key);
    results.push({ ...item, targetShaPrefix: key });
  };

  const pushPull = (item: DetectedFollowUp) => {
    if (item.targetPull === null || seenPulls.has(item.targetPull)) return;
    seenPulls.add(item.targetPull);
    results.push(item);
  };

  // 1. GitHub's Revert pull request text: "Reverts owner/repo#123".
  if (repo.trim()) {
    const githubRevertRe = new RegExp(`Reverts\\s+${escapeRegex(repo)}#(\\d+)\\b`, "gi");
    for (const m of text.matchAll(githubRevertRe)) {
      const pull = Number(m[1]);
      if (Number.isFinite(pull) && pull > 0) {
        pushPull({
          kind: "github_revert_pr",
          confidence: "high",
          targetShaPrefix: null,
          targetPull: pull,
          matchedPhrase: m[0].trim(),
        });
      }
    }
  }

  // 2. Standard command-line `git revert` message: "This reverts commit <sha>."
  const gitRevertRe = /\bThis reverts commit\s+([0-9a-f]{7,40})\b/gi;
  for (const m of text.matchAll(gitRevertRe)) {
    const sha = m[1]!.toLowerCase();
    if (isLikelySha(sha, true)) {
      pushSha({
        kind: "git_revert_commit",
        confidence: "high",
        targetShaPrefix: sha,
        targetPull: null,
        matchedPhrase: m[0].trim(),
      });
    }
  }

  // 3. Linux-kernel / standard trailer: "Fixes: <sha>" or "Fixes: commit <sha>".
  const fixesTrailerRe = /^[ \t]*(?:Fixes|Fix):\s*(?:commit\s+)?([0-9a-f]{7,40})(?![0-9a-f-])/gim;
  for (const m of text.matchAll(fixesTrailerRe)) {
    const sha = m[1]!.toLowerCase();
    if (isLikelySha(sha, true)) {
      pushSha({
        kind: "fixes_trailer",
        confidence: "high",
        targetShaPrefix: sha,
        targetPull: null,
        matchedPhrase: m[0].trim(),
      });
    }
  }

  // 4. Fix keyword paired with a commit hash (on the same line, or fix keyword in the first line / subject).
  const lines = text.split(/\r?\n/);
  const subjectHasFix = FIX_KEYWORD.test(lines[0] ?? "");
  for (const line of lines) {
    const lineHasFix = FIX_KEYWORD.test(line);
    if (!lineHasFix && !subjectHasFix) continue;

    for (const m of line.matchAll(COMMIT_HASH_RE)) {
      const sha = m[1]!.toLowerCase();
      const idx = m.index ?? 0;
      const before = line.slice(Math.max(0, idx - 60), idx);
      if (EXCLUDED_HASH_CONTEXT.test(before)) continue;
      const explicitCommitWord = /\bcommit\s*$/i.test(before);
      if (!isLikelySha(sha, explicitCommitWord)) continue;

      pushSha({
        kind: "fix_commit_ref",
        confidence: "high",
        targetShaPrefix: sha,
        targetPull: null,
        matchedPhrase: excerpt(line, idx, sha.length),
      });
    }
  }

  // 5. Explicit follow-up / regression reference to an earlier pull request (#123).
  // Deliberately does NOT match plain "Fixes #123", which usually closes a GitHub issue.
  const fixPrRe =
    /\b(?:(?:fix(?:es|ed|ing)?|bugfix|hotfix)\s+(?:a\s+)?(?:bug|regression|crash|breakage|typo|issue)\s+(?:introduced\s+)?(?:in|from|by)|follow[- ]?up\s+fix\s+(?:for|to|from)|hotfix\s+(?:for|from)|regression\s+(?:introduced\s+)?(?:in|from))\s+(?:PR\s+)?#(\d+)\b/gi;
  for (const m of text.matchAll(fixPrRe)) {
    const pull = Number(m[1]);
    if (Number.isFinite(pull) && pull > 0) {
      pushPull({
        kind: "fix_pr_ref",
        confidence: "medium",
        targetShaPrefix: null,
        targetPull: pull,
        matchedPhrase: m[0].trim(),
      });
    }
  }

  return results;
}
