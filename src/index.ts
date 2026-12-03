import { Elysia } from "elysia";
import { bot } from "./bot";
import { registerBotCommands } from "./bot/commands";
import { pool } from "./db";
import { broadcastRoutes } from "./routes/broadcast";
import { groupRoutes } from "./routes/groups";
import { healthRoutes } from "./routes/health";

export function createApp(apiSecretKey = process.env.API_SECRET_KEY?.trim() ?? "") {
  return new Elysia()
    .get("/", () => ({
      message: "API running with Bun + ElysiaJS + Drizzle + MySQL",
    }))
    .use(healthRoutes)
    .onBeforeHandle({ as: "global" }, ({ path, request, set }) => {
      if (path !== "/api" && !path.startsWith("/api/")) {
        return;
      }
      const providedKey = request.headers.get("x-api-key")?.trim() ?? "";
      if (!apiSecretKey || providedKey !== apiSecretKey) {
        set.status = 401;
        return { error: "Unauthorized" };
      }
    })
    .use(groupRoutes)
    .use(broadcastRoutes);
}

export const app = createApp();

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Menerima sinyal ${signal}, menutup server dan bot...`);
  try {
    if (bot.isRunning()) {
      await bot.stop();
    }
    await app.stop();
    await pool.end();
  } catch (error) {
    console.error("Error saat shutdown:", error);
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  app.listen(port);
  console.log(
    `Server aktif di http://${app.server?.hostname}:${app.server?.port}`
  );

  registerBotCommands();
  void bot
    .start({
      allowed_updates: ["message", "my_chat_member"],
      onStart: (botInfo) => {
        console.log(`Bot Telegram aktif sebagai @${botInfo.username}`);
      },
    })
    .catch((error) => {
      console.error("Bot polling error:", error);
    });

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}
