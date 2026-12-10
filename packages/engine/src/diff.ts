// Adapted from jaytoday/PullUp@a399ffc:packages/core/src/signals/hunks.ts:
// splits a whole unified diff into files and hunks, and keeps line numbers so
// evidence can point at a file and line.

export interface DiffLine {
  kind: "add" | "remove" | "context";
  text: string;
  /** Line number in the new file (added and context lines). */
  newLine: number | null;
  /** Line number in the old file (removed and context lines). */
  oldLine: number | null;
  /**
   * The function heading git prints after the hunk header (`@@ -1 +1 @@ function verify(`),
   * or null. It names the function the hunk is in, roughly: git finds it with a simple
   * line pattern, not a parser.
   */
  section: string | null;
}

export interface DiffFile {
  path: string;
  /** The path before the change; differs from `path` for a rename, null for a new file. */
  oldPath: string | null;
  status: "added" | "deleted" | "modified";
  lines: DiffLine[];
  /**
   * Set when git reported the change only in the file's header: a binary file,
   * or a file mode change (for example making a script executable). These have
   * no text lines, so nothing in `lines` shows what changed.
   */
  binary?: boolean;
  modeChanged?: boolean;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;
const stripPrefix = (p: string) => p.replace(/^[ab]\//, "");
const GIT_HEADER = /^diff --git a\/(.+) b\/(.+)$/;

export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  // Lines still to read in the current hunk, from its header. Counting them is
  // what tells a removed "-- comment" line apart from the next file's header.
  let oldLeft = 0;
  let newLeft = 0;
  let section: string | null = null;
  // The entry made from a `diff --git` header, until its `---`/`+++` lines (if any) arrive.
  // Binary files, pure renames and mode changes have a git header but no `---`/`+++`
  // lines, so without this they would vanish from the parsed diff.
  let fromGitHeader: DiffFile | null = null;
  const lines = diff.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const inHunk = oldLeft > 0 || newLeft > 0;
    const git = inHunk ? null : GIT_HEADER.exec(line);
    if (git) {
      file = { path: git[2]!, oldPath: git[1]!, status: "modified", lines: [] };
      files.push(file);
      fromGitHeader = file;
      continue;
    }
    if (!inHunk && fromGitHeader) {
      if (line.startsWith("new file mode")) { fromGitHeader.status = "added"; fromGitHeader.oldPath = null; continue; }
      if (line.startsWith("deleted file mode")) { fromGitHeader.status = "deleted"; continue; }
      if (line.startsWith("old mode ") || line.startsWith("new mode ")) { fromGitHeader.modeChanged = true; continue; }
      if (line.startsWith("rename from ")) { fromGitHeader.oldPath = line.slice("rename from ".length).trim(); continue; }
      if (line.startsWith("rename to ")) { fromGitHeader.path = line.slice("rename to ".length).trim(); continue; }
      if (line.startsWith("Binary files ") || line === "GIT binary patch") { fromGitHeader.binary = true; continue; }
    }
    if (!inHunk && line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) {
      const from = line.slice(4).trim();
      const to = lines[i + 1]!.slice(4).trim();
      const deleted = to === "/dev/null";
      const added = from === "/dev/null";
      const next: DiffFile = {
        path: stripPrefix(deleted ? from : to),
        oldPath: added ? null : stripPrefix(from),
        status: added ? "added" : deleted ? "deleted" : "modified",
        lines: [],
      };
      if (fromGitHeader && fromGitHeader.lines.length === 0) {
        // Same file as the git header: keep its binary and mode flags.
        fromGitHeader.path = next.path;
        fromGitHeader.oldPath = next.oldPath;
        fromGitHeader.status = next.status;
        file = fromGitHeader;
      } else {
        file = next;
        files.push(file);
      }
      fromGitHeader = null;
      i++;
      continue;
    }
    const header = inHunk ? null : HUNK_HEADER.exec(line);
    if (header && file) {
      oldLine = Number(header[1]);
      oldLeft = Number(header[2] ?? 1);
      newLine = Number(header[3]);
      newLeft = Number(header[4] ?? 1);
      section = header[5]?.trim() || null;
      continue;
    }
    if (!file || !inHunk) continue;
    if (line.startsWith("+")) {
      file.lines.push({ kind: "add", text: line.slice(1), newLine: newLine++, oldLine: null, section });
      newLeft--;
    } else if (line.startsWith("-")) {
      file.lines.push({ kind: "remove", text: line.slice(1), newLine: null, oldLine: oldLine++, section });
      oldLeft--;
    } else if (line.startsWith(" ") || line === "") {
      // A context line; some tools drop the leading space of an empty one.
      file.lines.push({ kind: "context", text: line.slice(1), newLine: newLine++, oldLine: oldLine++, section });
      oldLeft--;
      newLeft--;
    }
  }
  return files;
}
