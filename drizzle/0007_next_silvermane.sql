CREATE TABLE `cases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`sender` text NOT NULL,
	`details` text DEFAULT '{}' NOT NULL,
	`stage` text DEFAULT 'new' NOT NULL,
	`quoted_cents` integer,
	`first_at` integer NOT NULL,
	`last_inbound_at` integer NOT NULL,
	`quoted_at` integer,
	`followed_up_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cases_key_unique` ON `cases` (`key`);--> statement-breakpoint
ALTER TABLE `enquiries` ADD `case_id` integer;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `follow_up` integer;