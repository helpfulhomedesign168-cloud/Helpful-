import { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { auditLogs, contractors, customers, files, invoiceLines, invoices, workOrderAssignments, workOrders } from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { signedSupplierLogo, uploadSupplierLogo } from "../storage";

const contractorSchema = z.object({
  name: z.string().trim().min(1).max(160),
  phone: z.string().trim().max(40).optional(),
  phone2: z.string().trim().max(40).optional(),
  type: z.enum(["contractor", "staff"]).optional(),
  kind: z.enum(["foreman", "worker"]).nullable().optional(),
  specialty: z.string().trim().max(120).nullable().optional(),
  mainWork: z.string().trim().max(80).nullable().optional(),
  mainWorks: z.array(z.string().trim().max(80)).max(30).optional(),
  scope: z.string().trim().max(500).nullable().optional(),
  details: z.string().trim().max(1000).nullable().optional(),
  trades: z.array(z.string().trim().max(40)).max(30).optional(),
  active: z.boolean().optional(),
});

export const contractorsRoute = new Hono<AppEnv>();

async function withCertificate(row: typeof contractors.$inferSelect, storageKey: string | null) {
  return {
    ...row,
    workerCertificateUrl: storageKey
      ? await signedSupplierLogo(storageKey).catch(() => null)
      : null,
  };
}

contractorsRoute.get("/", requireAuth, requireCapability("workorder.read"), async (c) => {
  const rows = await getDb()
    .select({ contractor: contractors, file: files })
    .from(contractors)
    .leftJoin(files, eq(contractors.workerCertificateFileId, files.id))
    .orderBy(asc(contractors.name));
  return c.json(await Promise.all(rows.map(({ contractor, file }) =>
    withCertificate(contractor, file?.storageKey ?? null),
  )));
});

contractorsRoute.get(
  "/:id/assignments",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const id = c.req.param("id");
    const [contractor] = await getDb()
      .select()
      .from(contractors)
      .where(eq(contractors.id, id))
      .limit(1);
    if (!contractor) {
      return c.json({ error: { code: "NOT_FOUND", message: "找不到師傅。" } }, 404);
    }
    const rows = await getDb()
      .select({
        id: workOrderAssignments.id,
        workOrderId: workOrders.id,
        workOrderNumber: workOrders.number,
        workOrderStatus: workOrders.status,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        customerName: customers.name,
        customerPhone: customers.phone,
        releasedAt: workOrders.releasedAt,
        completedAt: workOrders.completedAt,
        workOrderStartDate: workOrders.startDate,
        workOrderEndDate: workOrders.endDate,
        workerName: workOrderAssignments.workerName,
        contractorId: workOrderAssignments.contractorId,
        trade: workOrderAssignments.trade,
        lineIds: workOrderAssignments.lineIds,
        startDate: workOrderAssignments.startDate,
        endDate: workOrderAssignments.endDate,
        time: workOrderAssignments.time,
        feeCents: workOrderAssignments.feeCents,
        materialDeductionItem: workOrderAssignments.materialDeductionItem,
        materialDeductionAmountCents: workOrderAssignments.materialDeductionAmountCents,
        projectCommissionEnabled: workOrderAssignments.projectCommissionEnabled,
        projectCommissionCents: workOrderAssignments.projectCommissionCents,
        notes: workOrderAssignments.notes,
        createdAt: workOrderAssignments.createdAt,
      })
      .from(workOrderAssignments)
      .innerJoin(workOrders, eq(workOrderAssignments.workOrderId, workOrders.id))
      .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(or(
        eq(workOrderAssignments.contractorId, id),
        and(isNull(workOrderAssignments.contractorId), eq(workOrderAssignments.workerName, contractor.name)),
      ))
      .orderBy(desc(workOrderAssignments.createdAt));
    const lineIds = [...new Set(rows.flatMap((row) => row.lineIds ?? []))];
    const lines = lineIds.length
      ? await getDb().select({ id: invoiceLines.id, name: invoiceLines.name }).from(invoiceLines).where(inArray(invoiceLines.id, lineIds))
      : [];
    const lineName = new Map(lines.map((line) => [line.id, line.name]));
    return c.json({
      contractor: {
        id: contractor.id,
        name: contractor.name,
        phone: contractor.phone,
        specialty: contractor.specialty,
        kind: contractor.kind,
      },
      assignments: rows.map((row) => ({
        ...row,
        lineNames: (row.lineIds ?? []).map((lineId) => lineName.get(lineId)).filter((name): name is string => Boolean(name)),
        incomeCents: Math.max(
          0,
          row.feeCents
            - row.materialDeductionAmountCents
            + (row.projectCommissionEnabled ? row.projectCommissionCents : 0),
        ),
      })),
    });
  },
);

contractorsRoute.post(
  "/",
  requireAuth,
  requireCapability("contractor.manage"),
  async (c) => {
    const parsed = contractorSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "師傅資料不正確。" } }, 400);
    }
    const [created] = await getDb().insert(contractors).values(parsed.data).returning();
    return c.json(await withCertificate(created, null), 201);
  },
);

contractorsRoute.patch(
  "/:id",
  requireAuth,
  requireCapability("contractor.manage"),
  async (c) => {
    const parsed = contractorSchema.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "師傅資料不正確。" } }, 400);
    }
    const [updated] = await getDb()
      .update(contractors)
      .set(parsed.data)
      .where(eq(contractors.id, c.req.param("id")))
      .returning();
    if (!updated) return c.json({ error: { code: "NOT_FOUND", message: "找不到師傅。" } }, 404);
    const [file] = updated.workerCertificateFileId
      ? await getDb().select({ storageKey: files.storageKey }).from(files).where(eq(files.id, updated.workerCertificateFileId)).limit(1)
      : [];
    return c.json(await withCertificate(updated, file?.storageKey ?? null));
  },
);

contractorsRoute.post(
  "/:id/worker-certificate",
  requireAuth,
  requireCapability("contractor.manage"),
  async (c) => {
    const [contractor] = await getDb()
      .select()
      .from(contractors)
      .where(eq(contractors.id, c.req.param("id")))
      .limit(1);
    if (!contractor) return c.json({ error: { code: "NOT_FOUND", message: "找不到師傅。" } }, 404);
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "請選擇工人證圖片。" } }, 400);
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return c.json({ error: { code: "UNSUPPORTED_FILE", message: "只支援 JPG／PNG／WebP。" } }, 415);
    }
    if (file.size > 5 * 1024 * 1024) {
      return c.json({ error: { code: "FILE_TOO_LARGE", message: "工人證圖片上限 5MB。" } }, 413);
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
    const storageKey = `contractor-certificates/${contractor.id}/${crypto.randomUUID()}-${safeName}`;
    await uploadSupplierLogo(storageKey, await file.arrayBuffer(), file.type);
    try {
      const [inserted] = await getDb().insert(files).values({
        ownerType: "contractor_certificate",
        ownerId: contractor.id,
        storageKey,
        filename: file.name.slice(0, 200),
        mime: file.type,
        sizeBytes: file.size,
        createdBy: c.get("user").id,
      }).returning();
      await getDb().update(contractors).set({ workerCertificateFileId: inserted.id }).where(eq(contractors.id, contractor.id));
      return c.json({
        id: inserted.id,
        filename: inserted.filename,
        url: await signedSupplierLogo(storageKey).catch(() => null),
      }, 201);
    } catch (error) {
      throw error;
    }
  },
);

contractorsRoute.delete(
  "/:id",
  requireAuth,
  requireCapability("contractor.manage"),
  async (c) => {
    try {
      const [deleted] = await getDb()
        .delete(contractors)
        .where(eq(contractors.id, c.req.param("id")))
        .returning({ id: contractors.id });
      if (!deleted) return c.json({ error: { code: "NOT_FOUND", message: "找不到師傅。" } }, 404);
      await getDb().insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "contractor_deleted",
        entityType: "contractor",
        entityId: deleted.id,
        requestId: c.get("requestId"),
      });
      return c.json({ ok: true });
    } catch (error) {
      if ((error as { code?: string }).code === "23503") {
        return c.json({ error: { code: "IN_USE", message: "此師傅已被工程安排使用，不可刪除。" } }, 409);
      }
      throw error;
    }
  },
);
