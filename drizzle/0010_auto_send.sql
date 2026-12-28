CREATE TABLE `auto_switches` (
	`key` text PRIMARY KEY NOT NULL,
	`on` integer NOT NULL,
	`count_from` integer DEFAULT 0 NOT NULL,
	`changed_at` integer NOT NULL,
	`changed_by` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shadow` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enquiry_id` integer,
	`time` integer NOT NULL,
	`category` text NOT NULL,
	`basis` text NOT NULL,
	`outcome` text NOT NULL,
	`by` text NOT NULL,
	FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shadow_enquiry_idx` ON `shadow` (`enquiry_id`);--> statement-breakpoint
CREATE INDEX `shadow_category_idx` ON `shadow` (`category`,`time`);--> statement-breakpoint
ALTER TABLE `enquiries` ADD `sources` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `auto_held` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `auto_basis` text;--> statement-breakpoint
ALTER TABLE `sends` ADD `auto_category` text;