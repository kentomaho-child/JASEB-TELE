import { sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { db } from "../db";

export const healthRoutes = new Elysia({ prefix: "/health" }).get(
  "/",
  async ({ set }) => {
    try {
      await db.execute(sql`SELECT 1`);
      return {
        status: "ok",
        database: "connected",
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      set.status = 503;
      return {
        status: "error",
        database: "disconnected",
        message:
          error instanceof Error ? error.message : "Database check failed",
      };
    }
  }
);
