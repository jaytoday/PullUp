import { headers } from "next/headers";
import { Heading } from "@/components/kit/server-safe";
import { SettingsView } from "@/components/settings/settings-view";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db/client";
import { repos } from "@/lib/db/schema";
import { listApiKeysForUser } from "@/server/agent-auth";
import { connectionStatus } from "@/server/connection";
import { isDemo } from "@/server/demo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const [list, session] = await Promise.all([
    db.select().from(repos),
    auth.api.getSession({ headers: await headers() }),
  ]);
  const apiKeys = session ? await listApiKeysForUser(session.user.id) : [];
  return (
    <>
      <Heading
        title="Settings"
        description="Opinionated Claude-style defaults per repository: 3-tier approval policy, trusted authors, and review depth powered by AskWithAI."
      />
      <SettingsView
        demo={isDemo()}
        status={await connectionStatus()}
        initialApiKeys={apiKeys}
        repos={list.map((r) => ({
          fullName: r.fullName,
          checkMode: r.checkMode,
          reviewDepth: r.reviewDepth,
          trustedAuthors: r.trustedAuthors,
          maxRounds: r.maxRounds,
          diffOnlyAfterRound1: r.diffOnlyAfterRound1,
          circuitBreakerEnabled: r.circuitBreakerEnabled,
          revertRateThreshold: r.revertRateThreshold,
          extraSensitiveGlobs: r.extraSensitiveGlobs,
          hasClaudeMd: r.hasClaudeMd,
          hasReviewMd: r.hasReviewMd,
          synthetic: r.synthetic,
        }))}
      />
    </>
  );
}
