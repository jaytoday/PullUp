"use client";

import { useState } from "react";
import { Badge, type BadgeVariant } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot, type StatusDotVariant } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";

type ScenarioKey = "routine" | "broken" | "concern" | "sensitive";

interface Scenario {
  key: ScenarioKey;
  label: string;
  pr: string;
  branch: string;
  verdict: string;
  badgeVariant: BadgeVariant;
  dotVariant: StatusDotVariant;
  bannerStatus: "success" | "error" | "warning" | "info";
  bannerTitle: string;
  bannerDescription: string;
  codeTitle: string;
  codeLanguage: string;
  isDiff: boolean;
  code: string;
  meta: {
    decisionPath: string;
    concern: string;
    runtimeTier: string;
    quoteCheck: string;
    modelCalls: string;
  };
}

const SCENARIOS: Scenario[] = [
  {
    key: "routine",
    label: "Routine change",
    pr: "acme/shop #412 · Update shipping copy",
    branch: "copy/shipping-banner → main",
    verdict: "Pass",
    badgeVariant: "success",
    dotVariant: "success",
    bannerStatus: "success",
    bannerTitle: "Passed immediately by plain code",
    bannerDescription:
      "Every required test passed on its first attempt and no concern detector fired. PullUp posts a green check without calling any AI model.",
    codeTitle: "src/components/shipping-banner.tsx",
    codeLanguage: "typescript",
    isDiff: true,
    code: `@@ -14,3 +14,3 @@ export function ShippingBanner() {
-  return <p>Free shipping on orders over $75.</p>;
+  return <p>Free standard shipping on orders over $50.</p>;
 }`,
    meta: {
      decisionPath: "Plain code fast path",
      concern: "None detected",
      runtimeTier: "Not called",
      quoteCheck: "Not required",
      modelCalls: "0 calls · $0.00",
    },
  },
  {
    key: "broken",
    label: "Hard failure",
    pr: "acme/shop #415 · Refactor cart totals",
    branch: "refactor/cart-tax → main",
    verdict: "Fail",
    badgeVariant: "error",
    dotVariant: "error",
    bannerStatus: "error",
    bannerTitle: "Failed immediately by plain code",
    bannerDescription:
      "A required test failed on every attempt and is not on the known-flaky list. PullUp fails the check right away — no agent or model needed.",
    codeTitle: "CI log · unit-tests (attempt 2 of 2)",
    codeLanguage: "plaintext",
    isDiff: false,
    code: `FAIL  src/cart/tax.test.ts
  ● calculates state tax with promo discount
    Expected: 8.40
    Received: 9.15

Test Suites: 1 failed, 42 passed
Attempts:    2/2 failed (hard failure)`,
    meta: {
      decisionPath: "Plain code fast path",
      concern: "Hard failure (2/2 attempts)",
      runtimeTier: "Not called",
      quoteCheck: "Not required",
      modelCalls: "0 calls · $0.00",
    },
  },
  {
    key: "concern",
    label: "Weakened test",
    pr: "acme/shop #418 · Speed up checkout suite",
    branch: "chore/checkout-tests → main",
    verdict: "Fail (verified quote)",
    badgeVariant: "error",
    dotVariant: "error",
    bannerStatus: "error",
    bannerTitle: "Fixed rule failed the check with a verified quote",
    bannerDescription:
      "GitHub CI turned green because the failing assertion was skipped. PullUp flagged a weakened test, the agent called AskWithAI, and code verified the quoted diff line before failing the check.",
    codeTitle: "src/checkout/refund.test.ts",
    codeLanguage: "typescript",
    isDiff: true,
    code: `@@ -28,5 +28,5 @@ describe("refunds", () => {
-  it("blocks duplicate refund requests", async () => {
+  it.skip("blocks duplicate refund requests", async () => {
     const res = await issueRefund(order.id);
     expect(res.status).toBe(409);
   });`,
    meta: {
      decisionPath: "Agent + AskWithAI → fixed rule",
      concern: "Deleted or weakened tests",
      runtimeTier: "AskWithAI fast tier → risky",
      quoteCheck: "Verified in diff (line 29)",
      modelCalls: "1 assess call · recorded",
    },
  },
  {
    key: "sensitive",
    label: "Sensitive change",
    pr: "acme/shop #421 · Relax session cookie check",
    branch: "fix/sso-redirect → main",
    verdict: "Wait for reviewer",
    badgeVariant: "warning",
    dotVariant: "warning",
    bannerStatus: "warning",
    bannerTitle: "Escalated to a person because a wrong pass is costly",
    bannerDescription:
      "The diff modifies sign-in middleware. AskWithAI routed the concern to a human reviewer because an incorrect \"safe\" verdict carries high mistake cost. The check stays in progress with Pass and Fail actions.",
    codeTitle: "src/middleware/session.ts",
    codeLanguage: "typescript",
    isDiff: true,
    code: `@@ -41,4 +41,4 @@ export function verifySession(req: Request) {
   const token = readCookie(req, "session");
-  if (!token || !verifySignature(token)) return null;
+  if (!token) return null;
   return decodeSession(token);`,
    meta: {
      decisionPath: "Agent + AskWithAI → human tier",
      concern: "Sensitive path (sign-in)",
      runtimeTier: "Escalated to reviewer queue",
      quoteCheck: "Verified in diff (line 43)",
      modelCalls: "Routed by mistake-cost policy",
    },
  },
];

export function RunWalkthrough() {
  const [active, setActive] = useState<ScenarioKey>("concern");
  const scenario = SCENARIOS.find((s) => s.key === active) ?? SCENARIOS[2]!;

  return (
    <VStack gap={4}>
      <div className="pullup-walkthrough-controls">
        <SegmentedControl
          label="Choose a pull request scenario"
          value={active}
          onChange={(v) => setActive(v as ScenarioKey)}
        >
          {SCENARIOS.map((s) => (
            <SegmentedControlItem key={s.key} value={s.key} label={s.label} />
          ))}
        </SegmentedControl>
      </div>

      <Card padding={5} className="pullup-walkthrough-card" data-testid="walkthrough-card">
        <VStack gap={4}>
          <HStack justify="between" align="center" wrap="wrap" gap={3}>
            <VStack gap={1}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <StatusDot variant={scenario.dotVariant} label={scenario.verdict} />
                <Heading level={3}>{scenario.pr}</Heading>
              </HStack>
              <Text type="code" color="secondary">
                {scenario.branch}
              </Text>
            </VStack>
            <Badge variant={scenario.badgeVariant} label={`PullUp check: ${scenario.verdict}`} />
          </HStack>

          <Divider />

          <div className="pullup-walkthrough-grid">
            <div className="pullup-walkthrough-pane">
              <CodeBlock
                title={scenario.codeTitle}
                language={scenario.codeLanguage}
                isDiff={scenario.isDiff}
                code={scenario.code}
                width="100%"
                hasLineNumbers
                isWrapped
              />
            </div>

            <div className="pullup-walkthrough-pane">
              <VStack gap={4}>
                <MetadataList columns="single" label={{ position: "start", width: 132 }}>
                  <MetadataListItem label="Decision path">
                    <Text weight="semibold">{scenario.meta.decisionPath}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Concern">
                    <Text>{scenario.meta.concern}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Runtime tier">
                    <Text>{scenario.meta.runtimeTier}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Quote check">
                    <Text type="code">{scenario.meta.quoteCheck}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Model usage">
                    <Text type="code" color="secondary">
                      {scenario.meta.modelCalls}
                    </Text>
                  </MetadataListItem>
                </MetadataList>

                <Banner
                  status={scenario.bannerStatus}
                  title={scenario.bannerTitle}
                  description={scenario.bannerDescription}
                />
              </VStack>
            </div>
          </div>
        </VStack>
      </Card>
    </VStack>
  );
}
