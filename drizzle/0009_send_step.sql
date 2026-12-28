CREATE TABLE `sends` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enquiry_id` integer,
	`time` integer NOT NULL,
	`sent_by` text NOT NULL,
	`recipient` text,
	`transport` text NOT NULL,
	`state` text NOT NULL,
	`message_id` text,
	`error_code` text,
	`finished_at` integer,
	FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sends_once_idx` ON `sends` (`enquiry_id`) WHERE state <> 'failed';--> statement-breakpoint
CREATE INDEX `sends_time_idx` ON `sends` (`time`);--> statement-breakpoint
ALTER TABLE `enquiries` ADD `message_id_header` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `flags_cleared_at` integer;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `flags_cleared_by` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `flags_cleared_for` text;