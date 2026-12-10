CREATE TABLE `outcome_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`repo` text NOT NULL,
	`target_run_id` text NOT NULL,
	`target_pull` integer,
	`fix_commit_sha` text NOT NULL,
	`fix_pull` integer,
	`fix_message` text NOT NULL,
	`matched_phrase` text NOT NULL,
	`kind` text NOT NULL,
	`confidence` text NOT NULL,
	`status` text NOT NULL,
	`detected_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outcome_signals_unique` ON `outcome_signals` (`repo`,`target_run_id`,`fix_commit_sha`);--> statement-breakpoint
CREATE INDEX `outcome_signals_repo_status` ON `outcome_signals` (`repo`,`status`);--> statement-breakpoint
CREATE INDEX `outcome_signals_target` ON `outcome_signals` (`target_run_id`);--> statement-breakpoint
ALTER TABLE `runs` ADD `merge_commit_sha` text;--> statement-breakpoint
CREATE INDEX `runs_merge_sha` ON `runs` (`repo`,`merge_commit_sha`);