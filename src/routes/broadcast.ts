import { desc, eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../db";
import { broadcastCampaigns, broadcastLogs, parseModes } from "../db/schema";
import {
  createPendingCampaign,
  runCampaignExecution,
} from "../services/broadcast";

const parseModeSchema = t.Union(parseModes.map((mode) => t.Literal(mode)));

export const broadcastRoutes = new Elysia({ prefix: "/api/broadcast" })
  .post(
    "/",
    async ({ body, set }) => {
      const { campaign, groups } = await createPendingCampaign({
        title: body.title,
        messageText: body.messageText,
        parseMode: body.parseMode ?? "HTML",
        targetCategory: body.targetCategory ?? null,
        createdBy: "api",
      });

      void runCampaignExecution(campaign, groups).catch((error) => {
        console.error(
          `[Broadcast] Campaign #${campaign.id} gagal dijalankan:`,
          error
        );
      });

      set.status = 202;
      return {
        campaignId: campaign.id,
        status: campaign.status,
        totalTargets: campaign.totalTargets,
      };
    },
    {
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 150 }),
        messageText: t.String({ minLength: 1 }),
        parseMode: t.Optional(parseModeSchema),
        targetCategory: t.Optional(t.Nullable(t.String({ maxLength: 100 }))),
      }),
    }
  )
  .get("/", async () => {
    return await db
      .select()
      .from(broadcastCampaigns)
      .orderBy(desc(broadcastCampaigns.createdAt))
      .limit(20);
  })
  .get(
    "/:id",
    async ({ params, set }) => {
      const [campaign] = await db
        .select()
        .from(broadcastCampaigns)
        .where(eq(broadcastCampaigns.id, params.id))
        .limit(1);

      if (!campaign) {
        set.status = 404;
        return { error: `Campaign #${params.id} tidak ditemukan.` };
      }

      const logs = await db
        .select()
        .from(broadcastLogs)
        .where(eq(broadcastLogs.campaignId, params.id))
        .orderBy(desc(broadcastLogs.id));

      return {
        ...campaign,
        logs,
      };
    },
    {
      params: t.Object({
        id: t.Numeric({ minimum: 1 }),
      }),
    }
  );
