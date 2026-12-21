CREATE TABLE IF NOT EXISTS `initial_photos` (
	`account_id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`url` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_initial_photos_expiry` ON `initial_photos` (`expires_at`);
