import type {
  Assessment,
  BlockerActionability,
  BlockerItem,
  ChangeSurface,
  ConcernCase,
  ConvergenceState,
  Finding,
  HardFailure,
  HumanApproval,
  PrEvidenceSections,
  ReviewDepth,
  RiskTier,
} from "@pullup/engine";
import type { RunRepoInstructionsMeta, RunWalkthrough } from "./db/schema";

export interface OutcomeSignalView {
  id: string;
  repo: string;
  targetRunId: string;
  targetPull: number | null;
  fixCommitSha: string;
  fixPull: number | null;
  fixMessage: string;
  matchedPhrase: string;
  kind: "github_revert_pr" | "git_revert_commit" | "fixes_trailer" | "fix_commit_ref" | "fix_pr_ref";
  confidence: "high" | "medium";
  status: "confirmed" | "pending" | "dismissed";
  detectedAt: string;
  resolvedAt: string | null;
}

/** What the run screens receive from the server (dates as text). */
export interface RunView {
  id: string;
  /** False when a newer commit on the same pull request has its own run. */
  isLatestForPull: boolean;
  /** The newest run for this pull request (this run's own id when it is the newest). */
  latestRunId: string;
  repo: string;
  pull: number | null;
  title: string;
  author: string;
  headSha: string;
  state: string;
  result: "pass" | "fail" | "waiting" | null;
  reason: string | null;
  checkMode: "report_only" | "enforce";
  riskTier: RiskTier | null;
  riskSummary: string | null;
  changeSurface: ChangeSurface | null;
  requiredApprovals: number;
  approvals: HumanApproval[];
  findings: Finding[];
  reviewRound: number;
  roundsRemaining: number;
  actionability: BlockerActionability;
  commitFixable: BlockerItem[];
  humanOnly: BlockerItem[];
  convergence: ConvergenceState | null;
  prEvidence: PrEvidenceSections | null;
  reviewDepth: ReviewDepth;
  repoInstructions: RunRepoInstructionsMeta | null;
  precedentHits: number;
  councilUsed: boolean;
  walkthrough: RunWalkthrough | null;
  mergedAt: string | null;
  revertedAt: string | null;
  promotedToEvalAt: string | null;
  decider: string | null;
  harness: string | null;
  costUsd: number | null;
  synthetic: boolean;
  error: string | null;
  firstSeenAt: string;
  decidedAt: string | null;
  concerns: ConcernCase[];
  hardFailures: HardFailure[];
  agentSteps: Array<{ tool: string; summary: string; at: string }>;
  ci: Array<{ workflow: string; job: string; attempts: string[] }>;
  notes: string[];
  assessments: Assessment[];
  followUpSignals: OutcomeSignalView[];
}
