ALTER TABLE catan_lobbies ADD COLUMN online TEXT DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE catan_lobbies ADD COLUMN presence TEXT DEFAULT '{}' NOT NULL;
