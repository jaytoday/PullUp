ALTER TABLE `repos` ADD `review_depth` text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `trusted_authors` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `max_rounds` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `diff_only_after_round_1` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `circuit_breaker_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `revert_rate_threshold` real DEFAULT 0.05 NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `circuit_breaker_reset_at` integer;--> statement-breakpoint
ALTER TABLE `repos` ADD `extra_sensitive_globs` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `has_claude_md` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `repos` ADD `has_review_md` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `author` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `risk_tier` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `risk_summary` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `change_surface` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `required_approvals` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `approvals` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `findings` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `review_round` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `convergence` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `pr_evidence` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `review_depth` text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `repo_instructions` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `precedent_hits` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `council_used` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `walkthrough` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `promoted_to_eval_at` integer;