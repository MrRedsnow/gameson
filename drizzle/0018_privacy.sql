CREATE TABLE `account_public_profiles` (
	`account_id` text PRIMARY KEY NOT NULL,
	`published_at` integer NOT NULL,
	`avatar_published_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `catan_lobbies` ADD `spectators_allowed` integer DEFAULT false NOT NULL;