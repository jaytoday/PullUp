import { describe, expect, it } from "vitest";
import { detectFollowUpReferences } from "./outcomes";

const REPO = "acme/app";

describe("detectFollowUpReferences", () => {
  it("detects GitHub Revert pull request text", () => {
    const matches = detectFollowUpReferences("Reverts acme/app#42\n\nBroke checkout.", REPO);
    expect(matches).toEqual([
      {
        kind: "github_revert_pr",
        confidence: "high",
        targetShaPrefix: null,
        targetPull: 42,
        matchedPhrase: "Reverts acme/app#42",
      },
    ]);
  });

  it("detects command-line git revert messages", () => {
    const msg = 'Revert "Add billing cache"\n\nThis reverts commit a1b2c3d4e5f67890.';
    const matches = detectFollowUpReferences(msg, REPO);
    expect(matches).toEqual([
      {
        kind: "git_revert_commit",
        confidence: "high",
        targetShaPrefix: "a1b2c3d4e5f67890",
        targetPull: null,
        matchedPhrase: "This reverts commit a1b2c3d4e5f67890",
      },
    ]);
  });

  it("detects Fixes: trailers with commit hashes", () => {
    const msg = 'Handle null session token\n\nFixes: 9f8e7d6c ("Add session cache")';
    const matches = detectFollowUpReferences(msg, REPO);
    expect(matches).toEqual([
      {
        kind: "fixes_trailer",
        confidence: "high",
        targetShaPrefix: "9f8e7d6c",
        targetPull: null,
        matchedPhrase: "Fixes: 9f8e7d6c",
      },
    ]);
  });

  it("detects fix keyword paired with a short commit hash", () => {
    const matches = detectFollowUpReferences("fix null pointer from deadbeef in auth middleware", REPO);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      kind: "fix_commit_ref",
      confidence: "high",
      targetShaPrefix: "deadbeef",
      targetPull: null,
    });
  });

  it("detects commit hash in body when subject starts with fix", () => {
    const msg = "fix: restore retry backoff\n\nBroken in commit 1234567 after merge.";
    const matches = detectFollowUpReferences(msg, REPO);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      kind: "fix_commit_ref",
      confidence: "high",
      targetShaPrefix: "1234567",
    });
  });

  it("ignores false-positive contexts like merge conflicts, cherry-picks, hex colors, dates, and UUIDs", () => {
    expect(detectFollowUpReferences("fix merge conflict with a1b2c3d4", REPO)).toEqual([]);
    expect(detectFollowUpReferences("fix: cherry-pick a1b2c3d4 onto release", REPO)).toEqual([]);
    expect(detectFollowUpReferences("fix button color #abcdef1 on dark mode", REPO)).toEqual([]);
    expect(detectFollowUpReferences("fix build 20261125 timeout", REPO)).toEqual([]);
    expect(detectFollowUpReferences("fix request 550e8400-e29b-41d4-a716-446655440000 parsing", REPO)).toEqual([]);
    expect(detectFollowUpReferences("refactor helper utilities (see a1b2c3d4)", REPO)).toEqual([]);
  });

  it("detects explicit follow-up or regression pull request references as medium confidence, while ignoring plain issue closes", () => {
    expect(detectFollowUpReferences("Fixes #123", REPO)).toEqual([]);

    const matches = detectFollowUpReferences("follow-up fix for #88: handle empty diff", REPO);
    expect(matches).toEqual([
      {
        kind: "fix_pr_ref",
        confidence: "medium",
        targetShaPrefix: null,
        targetPull: 88,
        matchedPhrase: "follow-up fix for #88",
      },
    ]);
  });

  it("deduplicates overlapping matches for the same commit hash", () => {
    const msg = "fix regression from a1b2c3d4\n\nFixes: a1b2c3d4e5f6";
    const matches = detectFollowUpReferences(msg, REPO);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.kind).toBe("fixes_trailer");
  });
});
