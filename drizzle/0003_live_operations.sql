CREATE TABLE `gym_action_previews` (
	`token_hash` varchar(64) NOT NULL,
	`actor_id` int NOT NULL,
	`action` varchar(32) NOT NULL,
	`entity_type` varchar(24) NOT NULL,
	`entity_id` int NOT NULL,
	`snapshot_hash` varchar(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	CONSTRAINT `gym_action_previews_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `gym_expenses` (
	`id` int AUTO_INCREMENT NOT NULL,
	`amount` int NOT NULL,
	`spent_on` date NOT NULL,
	`category` varchar(100) NOT NULL,
	`description` varchar(1000) NOT NULL,
	`method` varchar(30) NOT NULL,
	`request_id` varchar(64) NOT NULL,
	`recorded_by` int NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `gym_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `gym_expenses_request_id_unique` UNIQUE(`request_id`),
	CONSTRAINT `expense_positive_amount` CHECK(`gym_expenses`.`amount` > 0)
);
--> statement-breakpoint
CREATE TABLE `gym_management_audit` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actor_id` int NOT NULL,
	`action` varchar(32) NOT NULL,
	`entity_type` varchar(24) NOT NULL,
	`entity_id` int NOT NULL,
	`details` text NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `gym_management_audit_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `gym_member_archives` (
	`member_id` int NOT NULL,
	`archived_at` datetime(3) NOT NULL,
	`archived_by` int NOT NULL,
	`previous_active` boolean NOT NULL,
	CONSTRAINT `gym_member_archives_member_id` PRIMARY KEY(`member_id`)
);
--> statement-breakpoint
CREATE TABLE `gym_test_records` (
	`id` int AUTO_INCREMENT NOT NULL,
	`entity_type` varchar(24) NOT NULL,
	`entity_id` int NOT NULL,
	`reason` varchar(500) NOT NULL,
	`declared_by` int NOT NULL,
	`declared_at` datetime(3) NOT NULL,
	CONSTRAINT `gym_test_records_id` PRIMARY KEY(`id`),
	CONSTRAINT `test_record_entity_unique` UNIQUE(`entity_type`,`entity_id`)
);
--> statement-breakpoint
ALTER TABLE `gym_action_previews` ADD CONSTRAINT `gym_action_previews_actor_id_gym_accounts_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_expenses` ADD CONSTRAINT `gym_expenses_recorded_by_gym_accounts_id_fk` FOREIGN KEY (`recorded_by`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_management_audit` ADD CONSTRAINT `gym_management_audit_actor_id_gym_accounts_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_member_archives` ADD CONSTRAINT `gym_member_archives_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_member_archives` ADD CONSTRAINT `gym_member_archives_archived_by_gym_accounts_id_fk` FOREIGN KEY (`archived_by`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_test_records` ADD CONSTRAINT `gym_test_records_declared_by_gym_accounts_id_fk` FOREIGN KEY (`declared_by`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;