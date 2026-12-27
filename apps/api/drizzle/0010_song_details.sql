CREATE TABLE `cover` (
	`song_id` text PRIMARY KEY NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`song_id`) REFERENCES `song`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `song` ADD `file_details` text;--> statement-breakpoint
ALTER TABLE `song` ADD `cover_at` integer;