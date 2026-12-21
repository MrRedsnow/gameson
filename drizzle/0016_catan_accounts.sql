CREATE TABLE IF NOT EXISTS `account_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_account_sessions_expiry` ON `account_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`identity_hash` text NOT NULL,
	`name` text NOT NULL,
	`avatar` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `idx_accounts_identity` ON `accounts` (`identity_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `catan_guest_skips` (
	`guest_hash` text NOT NULL,
	`account_id` text NOT NULL,
	`wins` integer NOT NULL,
	PRIMARY KEY(`guest_hash`, `account_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `catan_wins` (
	`game_id` text PRIMARY KEY NOT NULL,
	`account_id` text,
	`guest_hash` text,
	`won_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_catan_wins_account` ON `catan_wins` (`account_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_catan_wins_guest` ON `catan_wins` (`guest_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `social_login_states` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_social_login_expiry` ON `social_login_states` (`expires_at`);
