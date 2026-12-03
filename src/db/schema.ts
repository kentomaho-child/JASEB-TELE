import { relations } from "drizzle-orm";
import {
  boolean,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

export const parseModes = ["HTML", "MarkdownV2"] as const;
export type ParseMode = (typeof parseModes)[number];

export const campaignStatuses = [
  "pending",
  "running",
  "completed",
  "failed",
] as const;
export type CampaignStatus = (typeof campaignStatuses)[number];

export const logStatuses = ["sent", "failed", "skipped"] as const;
export type LogStatus = (typeof logStatuses)[number];

export const targetGroups = mysqlTable("target_groups", {
  id: int("id").autoincrement().primaryKey(),
  chatId: varchar("chat_id", { length: 32 }).notNull().unique(),
  title: varchar("title", { length: 255 }).notNull(),
  category: varchar("category", { length: 100 })
    .notNull()
    .default("jual-beli-akun-premium"),
  isActive: boolean("is_active").notNull().default(true),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const broadcastCampaigns = mysqlTable("broadcast_campaigns", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 150 }).notNull(),
  messageText: text("message_text").notNull(),
  parseMode: mysqlEnum("parse_mode", parseModes).notNull().default("HTML"),
  targetCategory: varchar("target_category", { length: 100 }),
  status: mysqlEnum("status", campaignStatuses).notNull().default("pending"),
  totalTargets: int("total_targets").notNull().default(0),
  sentCount: int("sent_count").notNull().default(0),
  failedCount: int("failed_count").notNull().default(0),
  createdBy: varchar("created_by", { length: 64 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const broadcastLogs = mysqlTable("broadcast_logs", {
  id: int("id").autoincrement().primaryKey(),
  campaignId: int("campaign_id")
    .notNull()
    .references(() => broadcastCampaigns.id, { onDelete: "cascade" }),
  groupId: int("group_id")
    .notNull()
    .references(() => targetGroups.id, { onDelete: "cascade" }),
  status: mysqlEnum("status", logStatuses).notNull(),
  telegramMessageId: int("telegram_message_id"),
  errorCode: int("error_code"),
  errorMessage: text("error_message"),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
});

export const targetGroupsRelations = relations(targetGroups, ({ many }) => ({
  broadcastLogs: many(broadcastLogs),
}));

export const broadcastCampaignsRelations = relations(
  broadcastCampaigns,
  ({ many }) => ({
    broadcastLogs: many(broadcastLogs),
  })
);

export const broadcastLogsRelations = relations(broadcastLogs, ({ one }) => ({
  campaign: one(broadcastCampaigns, {
    fields: [broadcastLogs.campaignId],
    references: [broadcastCampaigns.id],
  }),
  group: one(targetGroups, {
    fields: [broadcastLogs.groupId],
    references: [targetGroups.id],
  }),
}));

export type TargetGroup = typeof targetGroups.$inferSelect;
export type NewTargetGroup = typeof targetGroups.$inferInsert;

export type BroadcastCampaign = typeof broadcastCampaigns.$inferSelect;
export type NewBroadcastCampaign = typeof broadcastCampaigns.$inferInsert;

export type BroadcastLog = typeof broadcastLogs.$inferSelect;
export type NewBroadcastLog = typeof broadcastLogs.$inferInsert;
