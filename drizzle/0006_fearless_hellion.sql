CREATE TABLE `seen_mail` (
	`source_hash` text PRIMARY KEY NOT NULL,
	`time` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `enquiries` ADD `used_proposal` integer;