import { Hono } from "hono";
import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { customers, invoices, workOrders } from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hasCapability } from "../permissions";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  whatsapp: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  district: z.string().trim().max(80).nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(5).max(30),
  whatsapp: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  district: z.string().trim().max(80).optional(),
});

async function csCustomerIds(csOwnerId: string) {
  const rows = await getDb()
    .selectDistinct({ customerId: invoices.customerId })
    .from(workOrders)
    .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
    .where(eq(workOrders.csOwnerId, csOwnerId));
  return rows.map((row) => row.customerId);
}

function canAccessCustomer(user: { role: string; id: string }, customerId: string, ownedIds: string[]) {
  return user.role !== "cs" || ownedIds.includes(customerId);
}

export const customersRoute = new Hono<AppEnv>();

customersRoute.get(
  "/",
  requireAuth,
  requireCapability("customer.read"),
  async (c) => {
    const user = c.get("user");
    const q = c.req.query("q")?.trim();
    const limit = Math.min(Number(c.req.query("limit") ?? 25) || 25, 100);
    const conditions = [];
    if (q) conditions.push(or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q}%`)));
    if (user.role === "cs") {
      const ids = await csCustomerIds(user.id);
      if (ids.length === 0) return c.json([]);
      conditions.push(inArray(customers.id, ids));
    }
    const rows = await getDb()
      .select()
      .from(customers)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(customers.name))
      .limit(limit);
    return c.json(rows);
  },
);

customersRoute.post(
  "/",
  requireAuth,
  requireCapability("customer.write"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "客戶資料不完整。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const input = parsed.data;
    const existing = await getDb()
      .select()
      .from(customers)
      .where(eq(customers.phone, input.phone))
      .limit(1);
    if (existing[0]) return c.json(existing[0], 200);
    const created = await getDb()
      .insert(customers)
      .values({
        ...input,
        createdBy: c.get("user").id,
      })
      .returning();
    return c.json(created[0], 201);
  },
);

customersRoute.patch(
  "/:id",
  requireAuth,
  requireCapability("customer.write"),
  async (c) => {
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "客戶資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    if (parsed.data.phone) {
      const existing = await getDb()
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.phone, parsed.data.phone))
        .limit(1);
      if (existing[0] && existing[0].id !== c.req.param("id")) {
        return c.json(
          { error: { code: "PHONE_EXISTS", message: "此電話已有客戶。" } },
          409,
        );
      }
    }
    const [updated] = await getDb()
      .update(customers)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(customers.id, c.req.param("id")))
      .returning();
    if (!updated) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "找不到客戶。" } },
        404,
      );
    }
    return c.json(updated);
  },
);

customersRoute.get(
  "/:id/invoices",
  requireAuth,
  requireCapability("invoice.read"),
  async (c) => {
    const user = c.get("user");
    if (user.role === "cs") {
      const ids = await csCustomerIds(user.id);
      if (!ids.includes(c.req.param("id"))) return c.json({ error: { code: "NOT_FOUND", message: "找不到客戶。" } }, 404);
    }
    const rows = await getDb()
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        categories: invoices.categories,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        createdAt: invoices.createdAt,
      })
      .from(invoices)
      .where(eq(invoices.customerId, c.req.param("id")))
      .orderBy(desc(invoices.createdAt));
    if (!hasCapability(user.role, "payment.read")) {
      return c.json(rows.map((row) => ({ ...row, validPaidCents: 0 })));
    }
    return c.json(rows);
  },
);

customersRoute.get(
  "/:id",
  requireAuth,
  requireCapability("customer.read"),
  async (c) => {
    const user = c.get("user");
    if (user.role === "cs" && !canAccessCustomer(user, c.req.param("id"), await csCustomerIds(user.id))) {
      return c.json({ error: { code: "NOT_FOUND", message: "找不到客戶。" } }, 404);
    }
    const rows = await getDb()
      .select()
      .from(customers)
      .where(eq(customers.id, c.req.param("id")))
      .limit(1);
    if (!rows[0]) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "找不到客戶。" } },
        404,
      );
    }
    return c.json(rows[0]);
  },
);
