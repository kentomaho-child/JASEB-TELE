import { Bot } from "grammy";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();

if (!token) {
  throw new Error("Environment variable TELEGRAM_BOT_TOKEN belum diatur.");
}

export const adminTelegramIds = new Set<number>(
  (process.env.ADMIN_TELEGRAM_IDS ?? "")
    .split(",")
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isInteger(id) && id > 0)
);

export const bot = new Bot(token);

bot.catch((err) => {
  console.error("Bot error:", err);
});

export function isAdmin(userId?: number): boolean {
  if (!userId) return false;
  return adminTelegramIds.has(userId);
}
