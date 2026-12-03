import { and, eq } from "drizzle-orm";
import { GrammyError } from "grammy";
import { bot } from "../bot";
import { db } from "../db";
import {
  broadcastCampaigns,
  broadcastLogs,
  targetGroups,
  type BroadcastCampaign,
  type ParseMode,
  type TargetGroup,
} from "../db/schema";

export interface ExecuteBroadcastInput {
  title: string;
  messageText: string;
  parseMode?: ParseMode;
  targetCategory?: string | null;
  createdBy: string;
}

export interface BroadcastSummary {
  campaignId: number;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
}

export type SendMessageFn = (
  chatId: string,
  text: string,
  options?: { parse_mode?: ParseMode }
) => Promise<{ message_id: number }>;

export interface BroadcastDependencies {
  sendMessage?: SendMessageFn;
  sleep?: (ms: number) => Promise<void>;
  delayMs?: number;
}

const DEACTIVATE_BAD_REQUEST_PATTERNS = [
  "chat not found",
  "group chat was upgraded",
  "have no rights to send a message",
  "not enough rights",
  "bot was kicked",
  "group chat was deactivated",
];

interface ParsedTelegramError {
  errorCode: number | null;
  message: string;
  retryAfterSeconds: number | null;
}

function parseTelegramError(error: unknown): ParsedTelegramError {
  if (error instanceof GrammyError) {
    return {
      errorCode: error.error_code,
      message: error.description || error.message,
      retryAfterSeconds:
        typeof error.parameters?.retry_after === "number"
          ? error.parameters.retry_after
          : null,
    };
  }

  if (error && typeof error === "object") {
    const err = error as {
      error_code?: unknown;
      description?: unknown;
      message?: unknown;
      parameters?: { retry_after?: unknown };
    };
    if (typeof err.error_code === "number") {
      return {
        errorCode: err.error_code,
        message:
          typeof err.description === "string"
            ? err.description
            : typeof err.message === "string"
              ? err.message
              : "Telegram API error",
        retryAfterSeconds:
          typeof err.parameters?.retry_after === "number"
            ? err.parameters.retry_after
            : null,
      };
    }
  }

  return {
    errorCode: null,
    message: error instanceof Error ? error.message : String(error),
    retryAfterSeconds: null,
  };
}

function shouldDeactivateGroup(
  errorCode: number | null,
  message: string
): boolean {
  if (errorCode === 403) return true;
  if (errorCode === 400) {
    const lower = message.toLowerCase();
    return DEACTIVATE_BAD_REQUEST_PATTERNS.some((pattern) =>
      lower.includes(pattern)
    );
  }
  return false;
}

function isParseEntitiesError(
  errorCode: number | null,
  message: string
): boolean {
  return (
    errorCode === 400 && message.toLowerCase().includes("can't parse entities")
  );
}

export function getBroadcastDelayMs(): number {
  const parsed = Number(process.env.BROADCAST_DELAY_MS ?? 1500);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1500;
}

export async function getActiveTargetGroups(
  targetCategory?: string | null
): Promise<TargetGroup[]> {
  const normalized = targetCategory?.trim();
  const useCategoryFilter = Boolean(normalized && normalized !== "all");

  return await db
    .select()
    .from(targetGroups)
    .where(
      useCategoryFilter
        ? and(
            eq(targetGroups.isActive, true),
            eq(targetGroups.category, normalized!)
          )
        : eq(targetGroups.isActive, true)
    );
}

export async function sendGroupMessageWithRetry(
  chatId: string,
  messageText: string,
  parseMode: ParseMode,
  sendMessage: SendMessageFn,
  sleep: (ms: number) => Promise<void>
): Promise<
  | { ok: true; telegramMessageId: number }
  | {
      ok: false;
      errorCode: number | null;
      errorMessage: string;
      deactivateGroup: boolean;
    }
> {
  let retriedRateLimit = false;
  let useParseMode: ParseMode | undefined = parseMode;

  while (true) {
    try {
      const sent = await sendMessage(
        chatId,
        messageText,
        useParseMode ? { parse_mode: useParseMode } : undefined
      );
      return { ok: true, telegramMessageId: sent.message_id };
    } catch (error) {
      const parsed = parseTelegramError(error);

      if (parsed.errorCode === 429 && !retriedRateLimit) {
        retriedRateLimit = true;
        const retryAfter = parsed.retryAfterSeconds ?? 5;
        await sleep((retryAfter + 1) * 1000);
        continue;
      }

      if (useParseMode && isParseEntitiesError(parsed.errorCode, parsed.message)) {
        useParseMode = undefined;
        continue;
      }

      return {
        ok: false,
        errorCode: parsed.errorCode,
        errorMessage: parsed.message,
        deactivateGroup: shouldDeactivateGroup(
          parsed.errorCode,
          parsed.message
        ),
      };
    }
  }
}

export async function createPendingCampaign(
  input: ExecuteBroadcastInput
): Promise<{ campaign: BroadcastCampaign; groups: TargetGroup[] }> {
  const normalizedCategory = input.targetCategory?.trim() || null;
  const groups = await getActiveTargetGroups(normalizedCategory);

  const [result] = await db.insert(broadcastCampaigns).values({
    title: input.title.trim(),
    messageText: input.messageText,
    parseMode: input.parseMode ?? "HTML",
    targetCategory: normalizedCategory,
    status: "pending",
    totalTargets: groups.length,
    sentCount: 0,
    failedCount: 0,
    createdBy: input.createdBy,
  });

  const [campaign] = await db
    .select()
    .from(broadcastCampaigns)
    .where(eq(broadcastCampaigns.id, result.insertId))
    .limit(1);

  if (!campaign) {
    throw new Error("Gagal membuat record broadcast campaign.");
  }

  return { campaign, groups };
}

export async function runCampaignExecution(
  campaign: BroadcastCampaign,
  preloadedGroups?: TargetGroup[],
  deps: BroadcastDependencies = {}
): Promise<BroadcastSummary> {
  const sendMessage: SendMessageFn =
    deps.sendMessage ??
    ((chatId, text, options) => bot.api.sendMessage(chatId, text, options));
  const sleep = deps.sleep ?? ((ms: number) => Bun.sleep(ms));
  const delayMs = deps.delayMs ?? getBroadcastDelayMs();

  await db
    .update(broadcastCampaigns)
    .set({ status: "running" })
    .where(eq(broadcastCampaigns.id, campaign.id));

  let sentCount = 0;
  let failedCount = 0;

  try {
    const groups =
      preloadedGroups ?? (await getActiveTargetGroups(campaign.targetCategory));

    for (let i = 0; i < groups.length; i++) {
      const group = groups[i]!;
      const outcome = await sendGroupMessageWithRetry(
        group.chatId,
        campaign.messageText,
        campaign.parseMode,
        sendMessage,
        sleep
      );

      if (outcome.ok) {
        sentCount++;
        await db.insert(broadcastLogs).values({
          campaignId: campaign.id,
          groupId: group.id,
          status: "sent",
          telegramMessageId: outcome.telegramMessageId,
          errorCode: null,
          errorMessage: null,
        });

        if (group.lastError !== null) {
          await db
            .update(targetGroups)
            .set({ lastError: null })
            .where(eq(targetGroups.id, group.id));
        }
      } else {
        failedCount++;
        await db.insert(broadcastLogs).values({
          campaignId: campaign.id,
          groupId: group.id,
          status: "failed",
          telegramMessageId: null,
          errorCode: outcome.errorCode,
          errorMessage: outcome.errorMessage,
        });

        if (outcome.deactivateGroup) {
          await db
            .update(targetGroups)
            .set({
              isActive: false,
              lastError: outcome.errorMessage,
            })
            .where(eq(targetGroups.id, group.id));
        } else {
          await db
            .update(targetGroups)
            .set({ lastError: outcome.errorMessage })
            .where(eq(targetGroups.id, group.id));
        }
      }

      if (i < groups.length - 1 && delayMs > 0) {
        await sleep(delayMs);
      }
    }

    await db
      .update(broadcastCampaigns)
      .set({
        status: "completed",
        sentCount,
        failedCount,
        completedAt: new Date(),
      })
      .where(eq(broadcastCampaigns.id, campaign.id));

    return {
      campaignId: campaign.id,
      totalTargets: groups.length,
      sentCount,
      failedCount,
    };
  } catch (error) {
    await db
      .update(broadcastCampaigns)
      .set({
        status: "failed",
        sentCount,
        failedCount,
        completedAt: new Date(),
      })
      .where(eq(broadcastCampaigns.id, campaign.id));
    throw error;
  }
}

export async function executeBroadcastCampaign(
  input: ExecuteBroadcastInput,
  deps: BroadcastDependencies = {}
): Promise<BroadcastSummary> {
  const { campaign, groups } = await createPendingCampaign(input);
  return await runCampaignExecution(campaign, groups, deps);
}
