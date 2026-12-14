ALTER TABLE `enquiries` ADD `source_id` text;--> statement-breakpoint
ALTER TABLE `enquiries` ADD `thread_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `enquiries_source_idx` ON `enquiries` (`source_id`);