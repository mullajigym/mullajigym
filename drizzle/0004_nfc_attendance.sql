CREATE TABLE `gym_attendance_tags` (
	`id` int NOT NULL,
	`origin` varchar(255) NOT NULL,
	`check_in_key` varchar(64) NOT NULL,
	`check_out_key` varchar(64) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `gym_attendance_tags_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `gym_nfc_confirmations` (
	`token_hash` varchar(64) NOT NULL,
	`account_id` int NOT NULL,
	`member_id` int NOT NULL,
	`action` varchar(16) NOT NULL,
	`tag_key_hash` varchar(64) NOT NULL,
	`expected_visit_id` int,
	`expected_latest_visit_id` int,
	`created_at` datetime(3) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	`result` text,
	CONSTRAINT `gym_nfc_confirmations_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
ALTER TABLE `gym_nfc_confirmations` ADD CONSTRAINT `gym_nfc_confirmations_account_id_gym_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_nfc_confirmations` ADD CONSTRAINT `gym_nfc_confirmations_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `nfc_confirmation_member` ON `gym_nfc_confirmations` (`member_id`);