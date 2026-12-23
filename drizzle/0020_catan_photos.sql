CREATE TABLE IF NOT EXISTS `account_catan_photos` (
	`account_id` text PRIMARY KEY NOT NULL,
	`shared_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
