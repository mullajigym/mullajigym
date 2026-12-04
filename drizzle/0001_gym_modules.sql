CREATE TABLE `gym_accounts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`login` varchar(190) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`role` enum('admin','frontdesk','member') NOT NULL,
	`member_id` int,
	CONSTRAINT `gym_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `gym_accounts_login_unique` UNIQUE(`login`),
	CONSTRAINT `gym_accounts_member_id_unique` UNIQUE(`member_id`)
);
--> statement-breakpoint
CREATE TABLE `gym_allocations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`payment_id` int NOT NULL,
	`charge_id` int NOT NULL,
	`amount` int NOT NULL,
	CONSTRAINT `gym_allocations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `gym_charges` (
	`id` int AUTO_INCREMENT NOT NULL,
	`member_id` int NOT NULL,
	`charge_key` varchar(30) NOT NULL,
	`kind` enum('joining','monthly') NOT NULL,
	`due_on` date NOT NULL,
	`amount` int NOT NULL,
	CONSTRAINT `gym_charges_id` PRIMARY KEY(`id`),
	CONSTRAINT `member_charge_unique` UNIQUE(`member_id`,`charge_key`)
);
--> statement-breakpoint
CREATE TABLE `gym_members` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`phone` varchar(20) NOT NULL,
	`joined_on` date NOT NULL,
	`first_due_on` date NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `gym_members_id` PRIMARY KEY(`id`),
	CONSTRAINT `gym_members_phone_unique` UNIQUE(`phone`)
);
--> statement-breakpoint
CREATE TABLE `gym_payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`member_id` int NOT NULL,
	`receipt` varchar(50) NOT NULL,
	`amount` int NOT NULL,
	`method` varchar(30) NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	`paid_at` datetime(3) NOT NULL,
	`recorded_by` int NOT NULL,
	CONSTRAINT `gym_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `gym_payments_receipt_unique` UNIQUE(`receipt`)
);
--> statement-breakpoint
CREATE TABLE `gym_sessions` (
	`token_hash` varchar(64) NOT NULL,
	`account_id` int NOT NULL,
	`expires_at` datetime NOT NULL,
	CONSTRAINT `gym_sessions_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `gym_settings` (
	`id` int NOT NULL,
	`gym_name` varchar(160) NOT NULL,
	`joining_fee` int,
	`monthly_fee` int,
	`open_days` varchar(30) NOT NULL DEFAULT '0,1,2,3,4,5,6',
	CONSTRAINT `gym_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `gym_visit_corrections` (
	`id` int AUTO_INCREMENT NOT NULL,
	`visit_id` int NOT NULL,
	`previous_check_out` datetime(3),
	`corrected_check_out` datetime(3) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`corrected_by` int NOT NULL,
	`corrected_at` datetime(3) NOT NULL,
	CONSTRAINT `gym_visit_corrections_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `gym_visits` (
	`id` int AUTO_INCREMENT NOT NULL,
	`member_id` int NOT NULL,
	`check_in` datetime(3) NOT NULL,
	`check_out` datetime(3),
	`open_member_id` int,
	CONSTRAINT `gym_visits_id` PRIMARY KEY(`id`),
	CONSTRAINT `gym_visits_open_member_id_unique` UNIQUE(`open_member_id`)
);
--> statement-breakpoint
CREATE TABLE `gym_weights` (
	`id` int AUTO_INCREMENT NOT NULL,
	`member_id` int NOT NULL,
	`week_start` date NOT NULL,
	`measured_on` date NOT NULL,
	`kg` decimal(5,2) NOT NULL,
	CONSTRAINT `gym_weights_id` PRIMARY KEY(`id`),
	CONSTRAINT `member_weight_week_unique` UNIQUE(`member_id`,`week_start`)
);
--> statement-breakpoint
CREATE TABLE `gym_workouts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`member_id` int NOT NULL,
	`performed_on` date NOT NULL,
	`exercise` varchar(100) NOT NULL,
	`sets` int NOT NULL,
	`reps` int NOT NULL,
	`weight_kg` decimal(6,2) NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	CONSTRAINT `gym_workouts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `gym_accounts` ADD CONSTRAINT `gym_accounts_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_allocations` ADD CONSTRAINT `gym_allocations_payment_id_gym_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `gym_payments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_allocations` ADD CONSTRAINT `gym_allocations_charge_id_gym_charges_id_fk` FOREIGN KEY (`charge_id`) REFERENCES `gym_charges`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_charges` ADD CONSTRAINT `gym_charges_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_payments` ADD CONSTRAINT `gym_payments_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_payments` ADD CONSTRAINT `gym_payments_recorded_by_gym_accounts_id_fk` FOREIGN KEY (`recorded_by`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_sessions` ADD CONSTRAINT `gym_sessions_account_id_gym_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_visit_corrections` ADD CONSTRAINT `gym_visit_corrections_visit_id_gym_visits_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `gym_visits`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_visit_corrections` ADD CONSTRAINT `gym_visit_corrections_corrected_by_gym_accounts_id_fk` FOREIGN KEY (`corrected_by`) REFERENCES `gym_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_visits` ADD CONSTRAINT `gym_visits_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_visits` ADD CONSTRAINT `gym_visits_open_member_id_gym_members_id_fk` FOREIGN KEY (`open_member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_weights` ADD CONSTRAINT `gym_weights_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `gym_workouts` ADD CONSTRAINT `gym_workouts_member_id_gym_members_id_fk` FOREIGN KEY (`member_id`) REFERENCES `gym_members`(`id`) ON DELETE no action ON UPDATE no action;