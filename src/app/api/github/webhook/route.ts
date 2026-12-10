import { verifyWebhookSignature } from "@pullup/github";
import { after, NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { and, eq } from "drizzle-orm";
import { deliveries, runs } from "@/lib/db/schema";
import { noteMerged, processFollowUpText } from "@/server/outcomes";
import { answerFromGithub, latestRunForPull, liveDeps, noteWorkflowFinished, parsePullupCommand, processRun, recordHumanApproval } from "@/server/pipeline";

/**
 * GitHub App webhook. Only signed deliveries are accepted, each delivery id is
 * handled once, and the work runs after the response so GitHub never times out.
 * Text from pull requests is data: nothing here acts on it except the exact
 * `/pullup pass|fail` command from a listed reviewer or an admin.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (!verifyWebhookSignature(process.env.GITHUB_WEBHOOK_SECRET?.trim() ?? "", body, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  const event = request.headers.get("x-github-event") ?? "";
  const deliveryId = request.headers.get("x-github-delivery") ?? "";
  if (!deliveryId) return NextResponse.json({ error: "no delivery id" }, { status: 400 });
  const fresh = await db.insert(deliveries).values({ id: deliveryId, event, receivedAt: new Date() }).onConflictDoNothing().returning();
  if (!fresh.length) return NextResponse.json({ ok: true, duplicate: true });

  if (event === "workflow_run") {
    const payload = JSON.parse(body) as { action: string; repository: { full_name: string }; workflow_run: { head_sha: string; pull_requests?: { number: number }[] } };
    if (payload.action !== "completed") return NextResponse.json({ ok: true, ignored: payload.action });
    const runId = await noteWorkflowFinished(payload.repository.full_name, payload.workflow_run.head_sha, payload.workflow_run.pull_requests?.[0]?.number ?? null, new Date());
    after(() => processRun(runId, liveDeps()));
    return NextResponse.json({ ok: true, runId }, { status: 202 });
  }

  // The Pass and Fail buttons on the check run.
  if (event === "check_run") {
    const payload = JSON.parse(body) as { action: string; requested_action?: { identifier: string }; check_run: { head_sha: string }; repository: { full_name: string }; sender: { login: string } };
    const value = payload.requested_action?.identifier;
    if (payload.action !== "requested_action" || (value !== "pass" && value !== "fail")) return NextResponse.json({ ok: true, ignored: payload.action });
    const [run] = await db.select().from(runs).where(and(eq(runs.repo, payload.repository.full_name), eq(runs.headSha, payload.check_run.head_sha)));
    if (!run) return NextResponse.json({ ok: true, ignored: "unknown run" });
    after(() => answerFromGithub(run.id, payload.sender.login, value, "", "check-run button", liveDeps()));
    return NextResponse.json({ ok: true }, { status: 202 });
  }

  // `/pullup pass <reason>` or `/pullup fail <reason>` on a pull request.
  if (event === "issue_comment") {
    const payload = JSON.parse(body) as { action: string; comment: { body: string }; issue: { number: number; pull_request?: unknown }; repository: { full_name: string }; sender: { login: string; type?: string } };
    const command = payload.action === "created" && payload.issue.pull_request && payload.sender.type !== "Bot" ? parsePullupCommand(payload.comment.body) : null;
    if (!command) return NextResponse.json({ ok: true, ignored: "not a /pullup command" });
    const run = await latestRunForPull(payload.repository.full_name, payload.issue.number);
    if (!run) return NextResponse.json({ ok: true, ignored: "unknown run" });
    after(() => answerFromGithub(run.id, payload.sender.login, command.value, command.reason, "comment", liveDeps()));
    return NextResponse.json({ ok: true }, { status: 202 });
  }

  // Commit-pinned human pull-request reviews. Bots, the author, and people without
  // reviewer standing are rejected in recordHumanApproval (and bots again in @pullup/engine).
  if (event === "pull_request_review") {
    const payload = JSON.parse(body) as {
      action: string;
      review: { state: string; commit_id?: string | null; body?: string | null; submitted_at?: string | null; user?: { login: string; type?: string } };
      pull_request: { number: number; user?: { login: string } };
      repository: { full_name: string };
    };
    const rawState = payload.review.state?.toUpperCase();
    const mapped =
      rawState === "APPROVED" ? "approved" : rawState === "CHANGES_REQUESTED" ? "changes_requested" : rawState === "DISMISSED" ? "dismissed" : null;
    if (!mapped || !payload.review.user?.login || payload.review.user.type === "Bot") {
      return NextResponse.json({ ok: true, ignored: "not a human approval review" });
    }
    // An approval is pinned to the commit it reviewed; without one, it must not count for the current head.
    if (!payload.review.commit_id) return NextResponse.json({ ok: true, ignored: "review has no commit" });
    const commitSha = payload.review.commit_id;
    const run = await latestRunForPull(payload.repository.full_name, payload.pull_request.number);
    if (!run) return NextResponse.json({ ok: true, ignored: "unknown run" });
    after(() =>
      recordHumanApproval(
        run.id,
        {
          login: payload.review.user!.login,
          commitSha,
          state: mapped,
          isBot: payload.review.user!.type === "Bot",
          submittedAt: payload.review.submitted_at ?? new Date().toISOString(),
          reason: payload.review.body?.trim() || null,
        },
        liveDeps(),
        // recordHumanApproval checks the reviewer is a listed reviewer or has write access, and is not the author.
        { source: "github", author: payload.pull_request.user?.login ?? null },
      ),
    );
    return NextResponse.json({ ok: true }, { status: 202 });
  }

  // Outcomes: a merge, a merged revert ("Reverts owner/repo#123"), or a follow-up fix pull request.
  if (event === "pull_request") {
    const payload = JSON.parse(body) as {
      action: string;
      pull_request: {
        number: number;
        merged?: boolean;
        merged_at?: string | null;
        merge_commit_sha?: string | null;
        head?: { sha?: string | null };
        title?: string | null;
        body?: string | null;
      };
      repository: { full_name: string };
    };
    if (payload.action !== "closed" || !payload.pull_request.merged) return NextResponse.json({ ok: true, ignored: payload.action });
    const repo = payload.repository.full_name;
    const at = new Date(payload.pull_request.merged_at ?? Date.now());
    await noteMerged(repo, payload.pull_request.number, at, payload.pull_request.merge_commit_sha ?? null);
    const text = [payload.pull_request.title ?? "", payload.pull_request.body ?? ""].filter(Boolean).join("\n\n");
    const fixCommitSha =
      payload.pull_request.merge_commit_sha ?? payload.pull_request.head?.sha ?? `pr-${payload.pull_request.number}`;
    if (text) {
      after(() =>
        processFollowUpText(
          { repo, text, fixCommitSha, fixPull: payload.pull_request.number, at },
          liveDeps(),
        ),
      );
    }
    return NextResponse.json({ ok: true }, { status: 202 });
  }

  // Outcomes: commits pushed to the default branch that revert or fix an earlier merged commit.
  if (event === "push") {
    const payload = JSON.parse(body) as {
      ref?: string;
      repository: { full_name: string; default_branch?: string };
      commits?: Array<{ id: string; message: string; timestamp?: string }>;
    };
    const defaultBranch = payload.repository.default_branch ?? "main";
    if (payload.ref !== `refs/heads/${defaultBranch}`) {
      return NextResponse.json({ ok: true, ignored: "non-default branch" });
    }
    const repo = payload.repository.full_name;
    const commits = payload.commits ?? [];
    if (commits.length) {
      after(async () => {
        const deps = liveDeps();
        for (const c of commits) {
          if (!c.id || !c.message) continue;
          const at = c.timestamp ? new Date(c.timestamp) : new Date();
          await processFollowUpText({ repo, text: c.message, fixCommitSha: c.id, at }, deps);
        }
      });
    }
    return NextResponse.json({ ok: true, commits: commits.length }, { status: 202 });
  }
  return NextResponse.json({ ok: true, ignored: event });
}
