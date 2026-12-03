CREATE TABLE `broadcast_campaigns` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(150) NOT NULL,
	`message_text` text NOT NULL,
	`parse_mode` enum('HTML','MarkdownV2') NOT NULL DEFAULT 'HTML',
	`target_category` varchar(100),
	`status` enum('pending','running','completed','failed') NOT NULL DEFAULT 'pending',
	`total_targets` int NOT NULL DEFAULT 0,
	`sent_count` int NOT NULL DEFAULT 0,
	`failed_count` int NOT NULL DEFAULT 0,
	`created_by` varchar(64) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`completed_at` timestamp,
	CONSTRAINT `broadcast_campaigns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `broadcast_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`campaign_id` int NOT NULL,
	`group_id` int NOT NULL,
	`status` enum('sent','failed','skipped') NOT NULL,
	`telegram_message_id` int,
	`error_code` int,
	`error_message` text,
	`sent_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `broadcast_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `target_groups` (
	`id` int AUTO_INCREMENT NOT NULL,
	`chat_id` varchar(32) NOT NULL,
	`title` varchar(255) NOT NULL,
	`category` varchar(100) NOT NULL DEFAULT 'jual-beli-akun-premium',
	`is_active` boolean NOT NULL DEFAULT true,
	`last_error` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `target_groups_id` PRIMARY KEY(`id`),
	CONSTRAINT `target_groups_chat_id_unique` UNIQUE(`chat_id`)
);
--> statement-breakpoint
ALTER TABLE `broadcast_logs` ADD CONSTRAINT `broadcast_logs_campaign_id_broadcast_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `broadcast_campaigns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `broadcast_logs` ADD CONSTRAINT `broadcast_logs_group_id_target_groups_id_fk` FOREIGN KEY (`group_id`) REFERENCES `target_groups`(`id`) ON DELETE cascade ON UPDATE no action;