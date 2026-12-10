import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { invoiceDrafts, users } from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";

const draftSchema = z.object({
  title: z.string().trim().min(1).max(120),
  data: z.record(z.string(), z.unknown()),
});
const error = (code: string, message: string) => ({ error: { code, message } });

export const invoiceDraftsRoute = new Hono<AppEnv>();

invoiceDraftsRoute.get("/", requireAuth, requireCapability("invoice.create"), async (c) => {
  const user = c.get("user");
  const isAdmin = user.role === "admin";
  const rows = await getDb()
    .select({
      id: invoiceDrafts.id,
      title: invoiceDrafts.title,
      data: invoiceDrafts.data,
      createdAt: invoiceDrafts.createdAt,
      updatedAt: invoiceDrafts.updatedAt,
      createdBy: invoiceDrafts.createdBy,
      createdByName: users.name,
    })
    .from(invoiceDrafts)
    .innerJoin(users, eq(users.id, invoiceDrafts.createdBy))
    .where(isAdmin ? undefined : eq(invoiceDrafts.createdBy, user.id))
    .orderBy(desc(invoiceDrafts.updatedAt));
  return c.json(rows);
});

invoiceDraftsRoute.get("/:id", requireAuth, requireCapability("invoice.create"), async (c) => {
  const user = c.get("user");
  const [draft] = await getDb().select().from(invoiceDrafts).where(eq(invoiceDrafts.id, c.req.param("id"))).limit(1);
  if (!draft) return c.json(error("NOT_FOUND", "找不到草稿。"), 404);
  if (draft.createdBy !== user.id && user.role !== "admin") return c.json(error("FORBIDDEN", "沒有權限查看此草稿。"), 403);
  return c.json(draft);
});

invoiceDraftsRoute.post("/", requireAuth, requireCapability("invoice.create"), async (c) => {
  const parsed = draftSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "草稿資料不完整。"), 400);
  const [draft] = await getDb().insert(invoiceDrafts).values({
    createdBy: c.get("user").id,
    title: parsed.data.title,
    data: parsed.data.data,
  }).returning();
  return c.json(draft, 201);
});

invoiceDraftsRoute.put("/:id", requireAuth, requireCapability("invoice.create"), async (c) => {
  const parsed = draftSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "草稿資料不完整。"), 400);
  const user = c.get("user");
  const [existing] = await getDb().select().from(invoiceDrafts).where(eq(invoiceDrafts.id, c.req.param("id"))).limit(1);
  if (!existing) return c.json(error("NOT_FOUND", "找不到草稿。"), 404);
  if (existing.createdBy !== user.id && user.role !== "admin") return c.json(error("FORBIDDEN", "沒有權限修改此草稿。"), 403);
  const [draft] = await getDb().update(invoiceDrafts).set({
    title: parsed.data.title,
    data: parsed.data.data,
    updatedAt: new Date(),
  }).where(and(eq(invoiceDrafts.id, existing.id))).returning();
  return c.json(draft);
});

invoiceDraftsRoute.delete("/:id", requireAuth, requireCapability("invoice.create"), async (c) => {
  const user = c.get("user");
  const [existing] = await getDb().select().from(invoiceDrafts).where(eq(invoiceDrafts.id, c.req.param("id"))).limit(1);
  if (!existing) return c.json(error("NOT_FOUND", "找不到草稿。"), 404);
  if (existing.createdBy !== user.id && user.role !== "admin") return c.json(error("FORBIDDEN", "沒有權限刪除此草稿。"), 403);
  await getDb().delete(invoiceDrafts).where(eq(invoiceDrafts.id, existing.id));
  return c.json({ ok: true });
});
