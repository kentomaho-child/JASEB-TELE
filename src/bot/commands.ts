import { and, desc, eq } from "drizzle-orm";
import type { Context } from "grammy";
import { db } from "../db";
import { broadcastCampaigns, targetGroups } from "../db/schema";
import {
  createPendingCampaign,
  runCampaignExecution,
} from "../services/broadcast";
import { bot, isAdmin } from "./index";

const DEFAULT_CATEGORY = "jual-beli-akun-premium";

function requirePrivateAdmin(ctx: Context): boolean {
  if (ctx.chat?.type !== "private") return false;
  if (!isAdmin(ctx.from?.id)) {
    void ctx.reply("Akses ditolak. Perintah ini hanya untuk admin.");
    return false;
  }
  return true;
}

export function registerBotCommands(): void {
  bot.on("my_chat_member", async (ctx) => {
    const { chat, new_chat_member: newMember } = ctx.myChatMember;
    if (chat.type !== "group" && chat.type !== "supergroup") {
      return;
    }

    const chatId = String(chat.id);
    const title = "title" in chat && chat.title ? chat.title : `Group ${chatId}`;

    if (
      newMember.status === "left" ||
      newMember.status === "kicked" ||
      (newMember.status === "restricted" && !newMember.is_member)
    ) {
      await db
        .update(targetGroups)
        .set({
          isActive: false,
          lastError: `Bot dikeluarkan dari grup (${newMember.status})`,
        })
        .where(eq(targetGroups.chatId, chatId));
      return;
    }

    if (
      newMember.status === "member" ||
      newMember.status === "administrator" ||
      (newMember.status === "restricted" && newMember.is_member)
    ) {
      await db
        .insert(targetGroups)
        .values({
          chatId,
          title,
          category: DEFAULT_CATEGORY,
          isActive: true,
          lastError: null,
        })
        .onDuplicateKeyUpdate({
          set: {
            title,
            isActive: true,
            lastError: null,
          },
        });
    }
  });

  bot.command("start", async (ctx) => {
    if (ctx.chat?.type !== "private") return;

    if (!isAdmin(ctx.from?.id)) {
      await ctx.reply("Bot aktif. Hubungi admin untuk akses pengelolaan.");
      return;
    }

    await ctx.reply(
      [
        "Bot JASEB Telegram Broadcast aktif.",
        "",
        "Daftar perintah admin:",
        "- /register_group [kategori] (jalankan di dalam grup)",
        "- /list_groups [kategori]",
        "- /set_category <group_id> <kategori>",
        "- /toggle_group <group_id>",
        "- /broadcast <kategori|all> | <pesan>",
        "- /status <campaign_id>",
      ].join("\n")
    );
  });

  bot.command("register_group", async (ctx) => {
    if (ctx.chat?.type !== "group" && ctx.chat?.type !== "supergroup") {
      await ctx.reply("Perintah /register_group hanya dapat dijalankan di dalam grup.");
      return;
    }
    if (!isAdmin(ctx.from?.id)) {
      return;
    }

    const category = ctx.match.trim() || DEFAULT_CATEGORY;
    const chatId = String(ctx.chat.id);
    const title = ctx.chat.title || `Group ${chatId}`;

    await db
      .insert(targetGroups)
      .values({
        chatId,
        title,
        category,
        isActive: true,
        lastError: null,
      })
      .onDuplicateKeyUpdate({
        set: {
          title,
          category,
          isActive: true,
          lastError: null,
        },
      });

    await ctx.reply(
      `Grup "${title}" berhasil didaftarkan/diaktifkan dengan kategori "${category}".`
    );
  });

  bot.command("list_groups", async (ctx) => {
    if (!requirePrivateAdmin(ctx)) return;

    const categoryFilter = ctx.match.trim();
    const groups = await db
      .select()
      .from(targetGroups)
      .where(
        categoryFilter
          ? and(
              eq(targetGroups.isActive, true),
              eq(targetGroups.category, categoryFilter)
            )
          : eq(targetGroups.isActive, true)
      )
      .orderBy(desc(targetGroups.id));

    if (groups.length === 0) {
      await ctx.reply("Belum ada grup aktif yang cocok.");
      return;
    }

    const lines = groups
      .slice(0, 50)
      .map(
        (g) =>
          `#${g.id} | ${g.title} | chatId: ${g.chatId} | kategori: ${g.category}`
      );
    await ctx.reply(`Daftar Grup Aktif (${groups.length}):\n${lines.join("\n")}`);
  });

  bot.command("set_category", async (ctx) => {
    if (!requirePrivateAdmin(ctx)) return;

    const parts = ctx.match.trim().split(/\s+/);
    const groupId = Number(parts[0]);
    const category = parts.slice(1).join(" ").trim();

    if (!Number.isInteger(groupId) || groupId <= 0 || !category) {
      await ctx.reply("Format salah. Gunakan: /set_category <group_id> <kategori>");
      return;
    }

    const [result] = await db
      .update(targetGroups)
      .set({ category })
      .where(eq(targetGroups.id, groupId));

    if (result.affectedRows === 0) {
      await ctx.reply(`Grup #${groupId} tidak ditemukan.`);
      return;
    }

    await ctx.reply(`Kategori grup #${groupId} diubah menjadi "${category}".`);
  });

  bot.command("toggle_group", async (ctx) => {
    if (!requirePrivateAdmin(ctx)) return;

    const groupId = Number(ctx.match.trim());
    if (!Number.isInteger(groupId) || groupId <= 0) {
      await ctx.reply("Format salah. Gunakan: /toggle_group <group_id>");
      return;
    }

    const [group] = await db
      .select()
      .from(targetGroups)
      .where(eq(targetGroups.id, groupId))
      .limit(1);

    if (!group) {
      await ctx.reply(`Grup #${groupId} tidak ditemukan.`);
      return;
    }

    const nextActive = !group.isActive;
    await db
      .update(targetGroups)
      .set({ isActive: nextActive })
      .where(eq(targetGroups.id, groupId));

    await ctx.reply(
      `Grup #${group.id} (${group.title}) sekarang ${nextActive ? "AKTIF" : "NONAKTIF"}.`
    );
  });

  bot.command("broadcast", async (ctx) => {
    if (!requirePrivateAdmin(ctx)) return;

    const sepIndex = ctx.match.indexOf("|");
    if (sepIndex === -1) {
      await ctx.reply(
        "Format salah. Gunakan: /broadcast <kategori|all> | <pesan>"
      );
      return;
    }

    const targetCategory = ctx.match.slice(0, sepIndex).trim();
    const messageText = ctx.match.slice(sepIndex + 1).trim();

    if (!targetCategory || !messageText) {
      await ctx.reply(
        "Kategori dan pesan tidak boleh kosong. Contoh: /broadcast jual-beli-akun-premium | Promo hari ini"
      );
      return;
    }

    const { campaign, groups } = await createPendingCampaign({
      title: `Telegram Broadcast (${targetCategory})`,
      messageText,
      parseMode: "HTML",
      targetCategory,
      createdBy: `telegram:${ctx.from?.id ?? "admin"}`,
    });

    const chatId = ctx.chat.id;
    await ctx.reply(
      `Broadcast #${campaign.id} dimulai ke ${groups.length} grup...`
    );

    if (groups.length === 0) {
      await runCampaignExecution(campaign, groups);
      await ctx.reply(
        `Broadcast #${campaign.id} selesai. Total: 0, Terkirim: 0, Gagal: 0`
      );
      return;
    }

    void runCampaignExecution(campaign, groups)
      .then(async (summary) => {
        await ctx.api.sendMessage(
          chatId,
          `Broadcast #${summary.campaignId} selesai.\nTotal Target: ${summary.totalTargets}\nTerkirim: ${summary.sentCount}\nGagal: ${summary.failedCount}`
        );
      })
      .catch(async (error) => {
        await ctx.api.sendMessage(
          chatId,
          `Broadcast #${campaign.id} gagal: ${
            error instanceof Error ? error.message : "Unknown error"
          }`
        );
      });
  });

  bot.command("status", async (ctx) => {
    if (!requirePrivateAdmin(ctx)) return;

    const campaignId = Number(ctx.match.trim());
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      await ctx.reply("Format salah. Gunakan: /status <campaign_id>");
      return;
    }

    const [campaign] = await db
      .select()
      .from(broadcastCampaigns)
      .where(eq(broadcastCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      await ctx.reply(`Campaign #${campaignId} tidak ditemukan.`);
      return;
    }

    await ctx.reply(
      [
        `Campaign #${campaign.id}: ${campaign.title}`,
        `Status: ${campaign.status}`,
        `Kategori Target: ${campaign.targetCategory ?? "all"}`,
        `Total Target: ${campaign.totalTargets}`,
        `Terkirim: ${campaign.sentCount}`,
        `Gagal: ${campaign.failedCount}`,
      ].join("\n")
    );
  });
}
