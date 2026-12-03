import { and, desc, eq, type SQL } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../db";
import { targetGroups } from "../db/schema";

export const groupRoutes = new Elysia({ prefix: "/api/groups" })
  .get(
    "/",
    async ({ query }) => {
      const conditions: SQL[] = [];

      if (query.category?.trim()) {
        conditions.push(eq(targetGroups.category, query.category.trim()));
      }
      if (query.active !== undefined) {
        conditions.push(eq(targetGroups.isActive, query.active === "true"));
      }

      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

      return await db
        .select()
        .from(targetGroups)
        .where(whereClause)
        .orderBy(desc(targetGroups.id));
    },
    {
      query: t.Object({
        category: t.Optional(t.String()),
        active: t.Optional(t.Union([t.Literal("true"), t.Literal("false")])),
      }),
    }
  )
  .patch(
    "/:id",
    async ({ params, body, set }) => {
      if (body.category === undefined && body.isActive === undefined) {
        set.status = 400;
        return { error: "Minimal satu field (category atau isActive) wajib diisi." };
      }

      const [result] = await db
        .update(targetGroups)
        .set({
          ...(body.category !== undefined
            ? { category: body.category.trim() }
            : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        })
        .where(eq(targetGroups.id, params.id));

      if (result.affectedRows === 0) {
        set.status = 404;
        return { error: `Grup #${params.id} tidak ditemukan.` };
      }

      const [updated] = await db
        .select()
        .from(targetGroups)
        .where(eq(targetGroups.id, params.id))
        .limit(1);

      return updated;
    },
    {
      params: t.Object({
        id: t.Numeric({ minimum: 1 }),
      }),
      body: t.Object({
        category: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        isActive: t.Optional(t.Boolean()),
      }),
    }
  )
  .delete(
    "/:id",
    async ({ params, set }) => {
      const [result] = await db
        .delete(targetGroups)
        .where(eq(targetGroups.id, params.id));

      if (result.affectedRows === 0) {
        set.status = 404;
        return { error: `Grup #${params.id} tidak ditemukan.` };
      }

      return { deleted: true, id: params.id };
    },
    {
      params: t.Object({
        id: t.Numeric({ minimum: 1 }),
      }),
    }
  );
