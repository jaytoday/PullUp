import { expect, type Page, test } from "@playwright/test";
import { type Servers, startServers } from "./servers";

/*
 * The redesigned review flows on the demo's curated showcase pull requests
 * (seeded on the first "Play" in demo mode): settings with the collapsed
 * Advanced card, review depth, the runs filter, the evidence-first run page
 * (round badge, blocking findings, Explain this slice, Technical details),
 * learning-loop actions, and the quality scorecard with its circuit breaker.
 * Every pull request here is synthetic.
 */

let servers: Servers;
test.beforeAll(async () => {
  servers = await startServers();
});
test.afterAll(() => servers?.stop());

const REPO = "acme/shop";
const shot = (name: string) => `test-results/screens/${name}.png`;

async function signUpAndSeed(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  await page.getByRole("radio", { name: "Create account" }).click();
  await page.getByLabel("Email").fill(`sdlc-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/runs/);
  await page.goto("/quality");
  await page.getByTestId("demo-play").click();
  await expect(page.getByTestId("demo-note")).toContainText('"played":10', { timeout: 180_000 });
}

async function openRun(page: Page, pull: number) {
  await page.goto("/runs");
  await page.getByTestId("runs-table").getByRole("link", { name: new RegExp(`#${pull} `) }).first().click();
  await page.waitForURL(/\/runs\/[^/]+$/);
}

test("settings, runs, run detail, learning loops and the quality scorecard", async ({ page }) => {
  await signUpAndSeed(page);

  // Settings: opinionated defaults first, Advanced collapsed until asked for.
  await page.goto("/settings");
  const repoCard = page.getByTestId(`repo-${REPO}`);
  await expect(page.getByTestId(`risk-tier-strip-${REPO}`)).toContainText("High: 2 humans");
  await expect(repoCard).toContainText("Report only");
  await expect(page.getByTestId(`advanced-content-${REPO}`)).toBeHidden();
  await page.getByTestId(`advanced-card-${REPO}`).getByText("Advanced", { exact: true }).click();
  await expect(page.getByTestId(`advanced-content-${REPO}`)).toBeVisible();
  await expect(page.getByTestId(`advanced-content-${REPO}`)).toContainText("Max automated review rounds");

  // Review depth persists across a reload.
  await page.getByTestId(`depth-deep-${REPO}`).click();
  await expect(page.getByTestId(`repo-notice-${REPO}`)).toContainText("Review depth set to deep");
  await page.reload();
  await expect(repoCard).toContainText("Council");
  await expect(page.getByTestId(`depth-deep-${REPO}`)).toHaveAttribute("aria-checked", "true");

  // Bots can never be trusted authors.
  await page.getByTestId(`trusted-authors-${REPO}`).fill("alice, renovate[bot]");
  await page.getByTestId(`save-authors-${REPO}`).click();
  await expect(page.getByTestId(`repo-notice-${REPO}`)).toContainText("Ignored bot logins (renovate[bot])");
  await page.reload();
  await expect(page.getByTestId(`trusted-authors-${REPO}`)).toHaveValue("alice");
  await page.screenshot({ path: shot("pullup-settings"), fullPage: true });

  // Runs: filters narrow the table.
  await page.goto("/runs");
  await page.getByTestId("runs-filter-reverted").click();
  await expect(page.getByTestId("runs-table")).toContainText("#904");
  await expect(page.getByTestId("runs-table")).not.toContainText("#901");
  await page.getByTestId("runs-filter-all").click();
  await expect(page.getByTestId("runs-table")).toContainText("#901");
  await page.screenshot({ path: shot("pullup-runs-filtered"), fullPage: true });

  // Round 2 of 3 with a $0 precedent answer.
  await openRun(page, 902);
  await expect(page.getByTestId("run-round-badge")).toContainText("2");

  // High risk: a verified Security finding blocks; the nit stays collapsed.
  await openRun(page, 903);
  await expect(page.getByText("High risk", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("blocking-findings-card")).toContainText("Session lifetime extended");
  await expect(page.getByTestId("blocking-findings-card")).not.toContainText("refresh_token expiry");
  await expect(page.getByTestId("non-blocking-notes-card")).toBeVisible();
  await expect(page.getByTestId("technical-details-body")).toBeHidden();
  await page.getByTestId("technical-details-card").getByText("Technical details", { exact: true }).click();
  await expect(page.getByTestId("technical-details-body")).toBeVisible();
  await page.getByTestId("explain-slice-btn").click();
  await expect(page.getByTestId("explain-slice-body")).toBeVisible();
  // Dismissing a blocking finding needs a written reason.
  await page.getByTestId("dismiss-open-f_demo_sec_ttl").click();
  await expect(page.getByTestId("dismiss-confirm-f_demo_sec_ttl")).toBeDisabled();
  await page.screenshot({ path: shot("pullup-run-high-risk"), fullPage: true });

  // Learning loop: promote the reverted pull request; it stays promoted after a reload.
  await openRun(page, 904);
  await expect(page.getByTestId("reverted-banner")).toBeVisible();
  await page.getByTestId("promote-regression-btn").click();
  await expect(page.getByTestId("promoted-badge")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("promoted-badge")).toBeVisible();

  // Quality: two-sided scorecard, the promoted case, the improvement drawer, and the circuit breaker.
  await page.goto("/quality");
  await expect(page.getByTestId("human-time-card")).toBeVisible();
  await expect(page.getByTestId("safety-guardrails-card")).toBeVisible();
  await expect(page.getByTestId("regression-suite-card")).toContainText("#904");
  await page.getByTestId("inspect-improvement-btn").click();
  await expect(page.getByTestId("improvement-drawer")).toContainText("REVIEW.md");
  await page.getByTestId("promote-improvement-btn").click();
  await expect(page.getByTestId("improvement-ready-banner")).toBeHidden();
  await page.reload();
  await expect(page.getByTestId("improvement-ready-banner")).toBeHidden();

  await page.getByTestId("demo-revert-spike").click();
  await page.reload();
  await expect(page.getByTestId("circuit-breaker-card")).toContainText("stepped up to 1 human approval");
  await page.screenshot({ path: shot("pullup-quality-scorecard"), fullPage: true });
  await page.getByTestId("reset-circuit-breaker-btn").click();
  await expect(page.getByTestId("circuit-breaker-card")).not.toContainText("stepped up to 1 human approval");
  await page.reload();
  await expect(page.getByTestId("circuit-breaker-card")).not.toContainText("stepped up to 1 human approval");
});
