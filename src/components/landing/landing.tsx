"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TopNav } from "@astryxdesign/core/TopNav";
import { AskWithAIMark, PullUpMark } from "./brand-marks";
import { AgentSetupCard } from "@/components/agent-setup/agent-setup-card";
import { HeroGrid } from "./hero-grid";
import {
  DEFAULT_HERO_GRID_VARIATION,
  type HeroGridVariation,
} from "./hero-grid-variations";
import { RunWalkthrough } from "./run-walkthrough";
import "./landing.css";

/** How visible the hero grid stays once its opening animation finishes (0 = hidden, 1 = full opening brightness). */
const HERO_GRID_RESTING_OPACITY = 0.65;

const ASKWITHAI_URL = "https://www.askwith.ai";

const HERO_EMPHASIS = {
  color: "var(--color-text-accent)",
  fontWeight: 700,
} as const;

const PILLARS = [
  { label: "PLAIN CODE FAST PATH", variant: "success" as const },
  { label: "BOUNDED EVIDENCE AGENT", variant: "accent" as const },
  { label: "VERIFIED QUOTE RULE", variant: "warning" as const },
  { label: "BUILT ON ASK.WITH.AI", variant: "accent" as const },
];

const BENEFITS = [
  {
    tag: "FAST & DETERMINISTIC",
    title: "Plain code handles the obvious cases",
    body: "When a required test fails on every attempt, PullUp fails the check right away. When everything passes cleanly with no red flags, it passes right away. Zero model latency or spend on routine pull requests.",
  },
  {
    tag: "CATCHES GREEN-CI GAPS",
    title: "Flags the three quiet risks standard CI misses",
    body: "Standard checks only see pass or fail. PullUp spots flaky retries that passed on a rerun, deleted or weakened tests, and edits to sensitive paths like sign-in, permissions, payments, migrations, or CI configuration.",
  },
  {
    tag: "SAFE BY DESIGN",
    title: "Code enforces the rule, never free-form text",
    body: "PullUp's agent has bounded read-only tools and asks a decision runtime for typed answers (risky or safe). A fixed rule computes the GitHub check, and any adverse finding requires a quote verified against the real diff or log.",
  },
  {
    tag: "HUMAN IN THE LOOP",
    title: "Asks a reviewer only when a mistake is costly",
    body: "Instead of pinging engineers on every pull request, PullUp escalates only high-stakes or uncertain changes. Waiting runs stay in progress with a concise evidence card and one-click Pass or Fail controls.",
  },
  {
    tag: "ZERO-FRICTION ROLLOUT",
    title: "Start quiet in Report-only mode",
    body: "Every repository starts in Report only, posting what PullUp would do without blocking merges. Configuration lives in .pullup/config.json on your default branch so a pull request can never loosen its own checks.",
  },
  {
    tag: "CONTINUOUSLY IMPROVING",
    title: "Learns from every merged or reverted commit",
    body: "PullUp tracks what actually happened after merge and reports those outcomes back to AskWithAI. Over time, routine concerns route to faster, cheaper models while tricky cases stay guarded.",
  },
];

const AGENT_CONVERSATIONS = [
  {
    prompt: "“Set up PullUp in report-only mode for this repo and add our CI workflow.”",
    result: "Runs `npx @pullup/cli init --claude-md`, detects `.github/workflows/*.yml`, and writes `.pullup/config.json`.",
  },
  {
    prompt: "“Treat `src/billing/**` as a sensitive path and use deep council review.”",
    result: "Runs `npx @pullup/cli config set --depth deep --add-sensitive-glob 'src/billing/**'` with schema validation.",
  },
  {
    prompt: "“Mark `auth.spec.ts` as a known flaky test and switch to enforce mode.”",
    result: "Updates flaky test rules and check mode without loosening pull-request safety boundaries.",
  },
  {
    prompt: "“Push my changes, watch PullUp, and fix anything it flags.”",
    result: "Runs `npx @pullup/cli watch --json`. Fixes verified-quote findings on exit 1, and stops to ask you on exit 2.",
  },
];

const ADOPTION_STEPS = [
  {
    title: "Same answers, now recorded",
    body: "Point PullUp's decision provider at your AskWithAI runtime. Your existing answers do not change, while every decision gains a tamper-evident receipt and full audit trail.",
  },
  {
    title: "Watch in shadow",
    body: "Switch the runtime to shadow mode. Pull requests still receive the same answers while AskWithAI records what routed models would have decided and what they would have cost.",
  },
  {
    title: "Go active",
    body: "Turn on routed serving. Routine concerns get fast, low-cost answers; a deeper reasoning model or a human reviewer steps in only where a wrong \"safe\" would be expensive.",
  },
];

export function Landing({
  gridVariation = DEFAULT_HERO_GRID_VARIATION,
}: {
  gridVariation?: HeroGridVariation;
}) {
  return (
    <div className="pullup-shell">
      <TopNav
        label="PullUp navigation"
        heading={
          <Link href="/" aria-label="PullUp home" className="pullup-logo">
            <span className="pullup-logo-inner">
              <PullUpMark size={24} />
              <Text type="code" size="lg" weight="bold" color="accent">
                PULLUP
              </Text>
            </span>
          </Link>
        }
        centerContent={
          <nav aria-label="Main" className="pullup-nav-center">
            <HStack gap={5} vAlign="center">
              <Link href="#coding-agent-setup" color="secondary" className="pullup-nav-link">
                <Text type="code" color="secondary">
                  FOR AGENTS
                </Text>
              </Link>
              <Link href="#interactive-demo" color="secondary" className="pullup-nav-link">
                <Text type="code" color="secondary">
                  HOW IT WORKS
                </Text>
              </Link>
              <Link href="#benefits" color="secondary" className="pullup-nav-link">
                <Text type="code" color="secondary">
                  BENEFITS
                </Text>
              </Link>
              <Link href="#adopt" color="secondary" className="pullup-nav-link">
                <Text type="code" color="secondary">
                  ADOPT ASKWITHAI
                </Text>
              </Link>
              <Link
                href={ASKWITHAI_URL}
                target="_blank"
                rel="noopener noreferrer"
                color="secondary"
                data-testid="nav-askwithai"
              >
                <span className="pullup-nav-link">
                  <AskWithAIMark size={16} />
                  <Text type="code" color="secondary">
                    ASK.WITH.AI
                  </Text>
                </span>
              </Link>
            </HStack>
          </nav>
        }
        endContent={
          <HStack gap={2} vAlign="center">
            <Button label="Sign in" variant="ghost" size="sm" href="/login" />
            <Button label="Get Started" variant="primary" size="sm" href="/login" />
          </HStack>
        }
      />

      <main id="main" className="pullup-main">
        {/* Hero section */}
        <div className="pullup-hero">
          <HeroGrid
            variation={gridVariation}
            restingOpacity={HERO_GRID_RESTING_OPACITY}
          />
          <section className="pullup-section">
            <div className="pullup-hero-text" data-testid="landing-hero">
              <VStack gap={5} hAlign="center">
                <Text type="code">
                  <span className="pullup-shiny-text">
                    PULLUP // CI DECISION AGENT
                  </span>
                </Text>

                <Heading level={1} type="display-3" justify="center">
                  A <span style={HERO_EMPHASIS}>CI check</span> that knows when
                  to <span style={HERO_EMPHASIS}>ask</span>
                </Heading>

                <Text
                  type="large"
                  color="secondary"
                  justify="center"
                  className="pullup-hero-subtitle"
                >
                  After your continuous integration finishes, PullUp fails real
                  breakage and passes routine changes with plain code. When a
                  pull request needs judgment—a flaky retry, deleted tests, or a
                  change to sign-in code—its bounded agent gathers the evidence,
                  asks its{" "}
                  <Link
                    href={ASKWITHAI_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    type="inherit"
                    hasUnderline
                  >
                    AskWithAI
                  </Link>{" "}
                  decision runtime, and brings in a reviewer only when it
                  matters.
                </Text>

                <HStack gap={3} wrap="wrap" justify="center" vAlign="center">
                  <Button
                    label="Connect Claude Code"
                    variant="primary"
                    size="lg"
                    href="#coding-agent-setup"
                    data-testid="hero-connect-agent"
                  />
                  <Button
                    label="Get Started"
                    variant="secondary"
                    size="lg"
                    href="/login"
                    data-testid="hero-get-started"
                  />
                  <Button
                    label="See how a run works"
                    variant="ghost"
                    size="lg"
                    href="#interactive-demo"
                  />
                </HStack>

                <Link
                  href={ASKWITHAI_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pullup-powered-pill"
                  data-testid="hero-askwithai-link"
                >
                  <span className="pullup-powered-pill-inner">
                    <AskWithAIMark size={18} />
                    <Text type="code" color="secondary">
                      BUILT ON ASK.WITH.AI — THE DECISION RUNTIME PLATFORM
                    </Text>
                  </span>
                </Link>
              </VStack>
            </div>
          </section>
        </div>

        {/* Core guarantees strip */}
        <div className="pullup-pillars" aria-label="Core architecture guarantees">
          <ul className="pullup-pillars-row">
            {PILLARS.map((p) => (
              <li key={p.label} className="pullup-pillar-item">
                <StatusDot variant={p.variant} label={p.label} />
                <Text type="code" color="secondary">
                  {p.label}
                </Text>
              </li>
            ))}
          </ul>
        </div>

        <Divider />

        {/* Coding Agent Setup (CLI + npx skills + copy-to-prompt) */}
        <section id="coding-agent-setup" className="pullup-section" data-testid="landing-agent-setup">
          <VStack gap={6}>
            <VStack gap={2} className="pullup-section-header">
              <Text type="code" color="accent">
                CLI &amp; AGENT SKILL
              </Text>
              <Heading level={2}>
                Hook up Claude Code. Let it handle CI from here.
              </Heading>
              <Text color="secondary" type="large">
                Install PullUp as an agent skill or standalone CLI (`@pullup/cli`). Your coding
                agent watches CI automatically after every push, fixes real issues with verified
                quotes, escalates only when a human reviewer is needed, and lets you configure
                PullUp rules just by talking to it.
              </Text>
            </VStack>

            <div className="pullup-agent-grid">
              <AgentSetupCard mode="public" />

              <Card padding={5} className="pullup-agent-examples">
                <VStack gap={4}>
                  <VStack gap={1}>
                    <Badge variant="cyan" label="CONVERSATIONAL CI" />
                    <Heading level={3}>Configure PullUp by talking to your agent</Heading>
                    <Text type="supporting" color="secondary">
                      Once the skill is installed, plain English turns into validated `.pullup/config.json`
                      updates and live PullUp checks—without ever letting an agent approve its own pull request.
                    </Text>
                  </VStack>

                  <VStack gap={3}>
                    {AGENT_CONVERSATIONS.map((item) => (
                      <div key={item.prompt} className="pullup-agent-quote">
                        <VStack gap={1}>
                          <Text weight="semibold">{item.prompt}</Text>
                          <Text type="supporting" color="secondary">
                            {item.result}
                          </Text>
                        </VStack>
                      </div>
                    ))}
                  </VStack>
                </VStack>
              </Card>
            </div>
          </VStack>
        </section>

        <Divider />

        {/* Interactive walkthrough */}
        <section id="interactive-demo" className="pullup-section">
          <VStack gap={5}>
            <VStack gap={2} className="pullup-section-header">
              <Text type="code" color="accent">
                HOW A RUN WORKS
              </Text>
              <Heading level={2}>
                One GitHub check. Four clear outcomes.
              </Heading>
              <Text color="secondary" type="large">
                Pick a pull request scenario below to see when plain code
                decides instantly, when the agent calls AskWithAI, and when a
                human reviewer is brought in.
              </Text>
            </VStack>

            <RunWalkthrough />
          </VStack>
        </section>

        <Divider />

        {/* Benefits grid */}
        <section id="benefits" className="pullup-section">
          <VStack gap={6}>
            <VStack gap={2} className="pullup-section-header">
              <Text type="code" color="accent">
                WHY TEAMS USE PULLUP
              </Text>
              <Heading level={2}>
                Safer merges without slowing down every pull request
              </Heading>
              <Text color="secondary" type="large">
                PullUp separates what code can prove from what needs judgment,
                keeping continuous integration fast, transparent, and
                accountable.
              </Text>
            </VStack>

            <Grid columns={{ minWidth: 300 }} gap={4}>
              {BENEFITS.map((b) => (
                <Card key={b.title} padding={5} className="pullup-benefit-card">
                  <VStack gap={3}>
                    <div>
                      <Badge variant="cyan" label={b.tag} />
                    </div>
                    <Heading level={3}>{b.title}</Heading>
                    <Text color="secondary" textWrap="pretty">
                      {b.body}
                    </Text>
                  </VStack>
                </Card>
              ))}
            </Grid>
          </VStack>
        </section>

        <Divider />

        {/* Three-step AskWithAI adoption section */}
        <section id="adopt" className="pullup-section">
          <VStack gap={6}>
            <VStack gap={2} className="pullup-section-header">
              <Text type="code" color="accent">
                ADOPTING ASKWITHAI IN THREE STEPS
              </Text>
              <Heading level={2}>
                From direct model calls to a calibrated decision runtime
              </Heading>
              <Text color="secondary" type="large">
                PullUp is also the worked example of adopting AskWithAI
                gradually—recording decisions first, comparing in shadow, and
                going active only when the numbers hold up.
              </Text>
            </VStack>

            <div className="pullup-adopt-layout">
              <ol className="pullup-timeline" data-testid="adoption-steps">
                <div aria-hidden className="pullup-timeline-track" />
                {ADOPTION_STEPS.map((step, i) => (
                  <li key={step.title}>
                    <div className="pullup-timeline-row">
                      <span className="pullup-timeline-number">{i + 1}</span>
                      <VStack gap={2}>
                        <Heading level={3}>{step.title}</Heading>
                        <Text color="secondary" textWrap="pretty">
                          {step.body}
                        </Text>
                      </VStack>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="pullup-askwithai-card">
                <ClickableCard
                  label="Explore AskWithAI at www.askwith.ai"
                  href={ASKWITHAI_URL}
                  target="_blank"
                  padding={6}
                  className="pullup-askwithai-card-inner"
                  data-testid="askwithai-showcase-card"
                >
                  <div aria-hidden className="pullup-shine-border" />
                  <VStack gap={4} hAlign="center">
                    <AskWithAIMark size={44} />
                    <Text type="code" color="accent">
                      ASK.WITH.AI
                    </Text>
                    <Heading level={3} justify="center">
                      Powered by AskWithAI, the Decision Runtime Platform
                    </Heading>
                    <Text color="secondary" justify="center" textWrap="pretty">
                      Every judgment call in PullUp—cost-aware routing, shadow
                      comparisons, calibration gates, and keyboard human
                      review—runs on AskWithAI.
                    </Text>
                    <Button
                      label="Visit www.askwith.ai"
                      variant="primary"
                      href={ASKWITHAI_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  </VStack>
                </ClickableCard>
              </div>
            </div>
          </VStack>
        </section>

        <Divider />

        {/* Closing CTA */}
        <section className="pullup-section" style={{ paddingBlockEnd: 96 }}>
          <VStack gap={4} hAlign="center">
            <Heading level={2} justify="center">
              Try PullUp in demo mode. No setup required.
            </Heading>
            <Text
              color="secondary"
              justify="center"
              className="pullup-hero-subtitle"
            >
              Demo mode runs every screen on synthetic pull requests so you can
              walk through record, shadow, active routing, and keyboard reviews
              before connecting a GitHub App or model keys.
            </Text>
            <HStack gap={3} wrap="wrap" justify="center">
              <Button
                label="Sign in to PullUp"
                variant="primary"
                size="lg"
                href="/login"
              />
              <Button
                label="Explore AskWithAI"
                variant="secondary"
                size="lg"
                href={ASKWITHAI_URL}
                target="_blank"
                rel="noopener noreferrer"
              />
            </HStack>
          </VStack>
        </section>
      </main>

      <Divider />

      <footer className="pullup-footer">
        <HStack justify="between" wrap="wrap" gap={4} vAlign="start">
          <VStack gap={2}>
            <HStack gap={2} vAlign="center">
              <PullUpMark size={20} />
              <Text type="code" color="accent">
                PULLUP // CI DECISION AGENT
              </Text>
            </HStack>
            <Text type="supporting" color="secondary">
              Plain code for clear pass/fail, bounded judgment via AskWithAI,
              and a human reviewer when it matters.
            </Text>
          </VStack>

          <HStack gap={5} wrap="wrap" vAlign="center">
            <Link
              href={ASKWITHAI_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-askwithai"
            >
              <span className="pullup-nav-link">
                <AskWithAIMark size={16} />
                <Text type="code" color="secondary">
                  ASK.WITH.AI
                </Text>
              </span>
            </Link>
            <Link href="#interactive-demo" className="pullup-nav-link">
              <Text type="code" color="secondary">
                HOW IT WORKS
              </Text>
            </Link>
            <Link href="#benefits" className="pullup-nav-link">
              <Text type="code" color="secondary">
                BENEFITS
              </Text>
            </Link>
            <Link href="/login" className="pullup-nav-link">
              <Text type="code" color="secondary">
                SIGN IN
              </Text>
            </Link>
          </HStack>
        </HStack>
      </footer>
    </div>
  );
}
