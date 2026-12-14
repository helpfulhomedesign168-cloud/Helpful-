import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { saleCommissionExclusionsByInvoice } from "../commissionBase";
import { auditLogs, cancellationCases, customers, files, invoices, users } from "../db/schema";
import { signedCancellationProof, uploadCancellationProof } from "../storage";
import { commissionReversalShares, normalizeCommissionReversals } from "../commission";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";

const createSchema = z.object({
  invoiceId: z.string().uuid(),
  reason: z.string().trim().min(3).max(1000),
});

const updateSchema = z.object({
  status: z
    .enum(["pending", "awaiting_credit_note", "awaiting_transfer"])
    .optional(),
  refundAmountCents: z.number().int().nonnegative().optional(),
  deductionsCents: z.number().int().nonnegative().optional(),
  refundReason: z.string().trim().max(1000).nullable().optional(),
  bankName: z.string().trim().max(120).nullable().optional(),
  bankAccountName: z.string().trim().max(120).nullable().optional(),
  bankAccountNumber: z.string().trim().max(80).nullable().optional(),
  transferReference: z.string().trim().max(200).nullable().optional(),
});

const error = (code: string, message: string) => ({
  error: { code, message },
});

export const cancellationsRoute = new Hono<AppEnv>();

cancellationsRoute.get(
  "/",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const rows = await getDb()
      .select({
        id: cancellationCases.id,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        validPaidCents: invoices.validPaidCents,
        customerName: customers.name,
        customerPhone: customers.phone,
        reason: cancellationCases.reason,
        status: cancellationCases.status,
        refundAmountCents: cancellationCases.refundAmountCents,
        deductionsCents: cancellationCases.deductionsCents,
        createdAt: cancellationCases.createdAt,
        updatedAt: cancellationCases.updatedAt,
      })
      .from(cancellationCases)
      .innerJoin(invoices, eq(cancellationCases.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .orderBy(desc(cancellationCases.createdAt));
    return c.json(rows);
  },
);

cancellationsRoute.get(
  "/:id",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const rows = await getDb()
      .select({
        case: cancellationCases,
        invoice: {
          id: invoices.id,
          number: invoices.number,
          totalCents: invoices.totalCents,
          validPaidCents: invoices.validPaidCents,
          status: invoices.status,
        },
        customer: {
          name: customers.name,
          phone: customers.phone,
          address: customers.address,
          district: customers.district,
        },
      })
      .from(cancellationCases)
      .innerJoin(invoices, eq(cancellationCases.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(eq(cancellationCases.id, c.req.param("id")))
      .limit(1);
    if (!rows[0]) return c.json(error("NOT_FOUND", "找不到退款個案。"), 404);
    const filesById = async (id: string | null) => {
      if (!id) return null;
      const [file] = await getDb().select().from(files).where(eq(files.id, id)).limit(1);
      if (!file) return null;
      return { id: file.id, filename: file.filename, mime: file.mime, url: await signedCancellationProof(file.storageKey).catch(() => null) };
    };
    return c.json({
      ...rows[0],
      case: {
        ...rows[0].case,
        commissionReversals: normalizeCommissionReversals(rows[0].case.commissionReversals),
      },
      creditNote: await filesById(rows[0].case.creditNoteFileId),
      signedCreditNote: await filesById(rows[0].case.signedCreditNoteFileId),
      transferProof: await filesById(rows[0].case.transferProofFileId),
    });
  },
);

cancellationsRoute.post(
  "/",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(error("VALIDATION_ERROR", "退款資料不正確。"), 400);
    }
    const [invoice] = await getDb()
      .select()
      .from(invoices)
      .where(eq(invoices.id, parsed.data.invoiceId))
      .limit(1);
    if (!invoice) return c.json(error("NOT_FOUND", "找不到發票。"), 404);
    if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) {
      return c.json(error("INVOICE_CLOSED", "此發票已關閉，不可再退款。"), 409);
    }
    const [existingCase] = await getDb()
      .select({ id: cancellationCases.id })
      .from(cancellationCases)
      .where(eq(cancellationCases.invoiceId, invoice.id))
      .limit(1);
    if (existingCase) {
      return c.json(error("CASE_EXISTS", "此發票已有退款個案。"), 409);
    }
    let created: typeof cancellationCases.$inferSelect;
    try {
      [created] = await getDb()
        .insert(cancellationCases)
        .values({
          invoiceId: invoice.id,
          reason: parsed.data.reason,
          createdBy: c.get("user").id,
        })
        .returning();
    } catch (e) {
      if ((e as { code?: string }).code === "23505") {
        return c.json(error("CASE_EXISTS", "此發票已有退款個案。"), 409);
      }
      throw e;
    }
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "cancellation_case_created",
      entityType: "cancellation_case",
      entityId: created.id,
      after: { invoiceNumber: invoice.number, reason: parsed.data.reason },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

cancellationsRoute.patch(
  "/:id",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: { code: "VALIDATION_ERROR", message: "退款資料不正確。" } },
        400,
      );
    }
    const outcome = await getDb().transaction(async (tx) => {
      const [currentCase] = await tx
        .select()
        .from(cancellationCases)
        .where(eq(cancellationCases.id, c.req.param("id")))
        .for("update");
      if (!currentCase) return { status: 404, body: error("NOT_FOUND", "找不到退款個案。") };
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, currentCase.invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      const current = { case: currentCase, invoice };
      if (current.case.status === "completed") {
        return { status: 409, body: error("CASE_COMPLETED", "已完成的退款不可修改。") };
      }
      const rank: Record<string, number> = { pending: 0, awaiting_credit_note: 1, awaiting_transfer: 2 };
      if (
        parsed.data.status &&
        rank[parsed.data.status] !== undefined &&
        rank[parsed.data.status] < rank[current.case.status]
      ) {
        return { status: 409, body: error("INVALID_STATUS_TRANSITION", "退款狀態不可倒退。") };
      }
      if (
        parsed.data.refundAmountCents !== undefined &&
        parsed.data.refundAmountCents > current.invoice.validPaidCents
      ) {
        return { status: 422, body: error("REFUND_EXCEEDS_PAID", "退款金額不可超過已收金額。") };
      }
      const [updated] = await tx
        .update(cancellationCases)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(cancellationCases.id, current.case.id))
        .returning();
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "cancellation_case_updated",
        entityType: "cancellation_case",
        entityId: current.case.id,
        before: {
          status: current.case.status,
          refundAmountCents: current.case.refundAmountCents,
        },
        after: parsed.data,
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

cancellationsRoute.post(
  "/:id/proofs",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const [current] = await getDb().select().from(cancellationCases).where(eq(cancellationCases.id, c.req.param("id"))).limit(1);
    if (!current) return c.json(error("NOT_FOUND", "找不到退款個案。"), 404);
    const body = await c.req.parseBody();
    const file = body.file;
    const kind = String(body.kind ?? "");
    if (!["credit_note", "signed_credit_note", "transfer_proof"].includes(kind)) {
      return c.json(error("VALIDATION_ERROR", "文件類型不正確。"), 400);
    }
    if (!(file instanceof File)) return c.json(error("VALIDATION_ERROR", "請選擇文件。"), 400);
    if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) {
      return c.json(error("UNSUPPORTED_FILE", "只支援 JPG／PNG／WebP／PDF。"), 415);
    }
    if (file.size > 4 * 1024 * 1024) return c.json(error("FILE_TOO_LARGE", "文件上限 4MB。"), 413);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
    const storageKey = `cancellations/${current.id}/${crypto.randomUUID()}-${safeName}`;
    await uploadCancellationProof(storageKey, await file.arrayBuffer(), file.type);
    const [inserted] = await getDb().insert(files).values({
      ownerType: "cancellation_case", ownerId: current.id, storageKey,
      filename: file.name.slice(0, 200), mime: file.type, sizeBytes: file.size,
      createdBy: c.get("user").id,
    }).returning();
    const field = kind === "credit_note" ? "creditNoteFileId" : kind === "signed_credit_note" ? "signedCreditNoteFileId" : "transferProofFileId";
    await getDb().update(cancellationCases).set({ [field]: inserted.id, updatedAt: new Date() }).where(eq(cancellationCases.id, current.id));
    return c.json({ id: inserted.id, filename: inserted.filename, url: await signedCancellationProof(storageKey).catch(() => null) }, 201);
  },
);

cancellationsRoute.post(
  "/:id/complete",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const saleExclusions = await saleCommissionExclusionsByInvoice(getDb());
    const outcome = await getDb().transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(cancellationCases)
        .where(eq(cancellationCases.id, c.req.param("id")))
        .for("update");
      if (!item) return { status: 404, body: error("NOT_FOUND", "找不到退款個案。") };
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, item.invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (item.status === "completed") return { status: 409, body: error("ALREADY_COMPLETED", "退款已完成。") };
      if (invoice.status === "voided") {
        return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉，不可再完成退款。") };
      }
      if (item.refundAmountCents <= 0 || !item.bankName || !item.bankAccountName || !item.bankAccountNumber) {
        return { status: 422, body: error("REFUND_INCOMPLETE", "請先填寫退款金額及銀行資料。") };
      }
      if (!item.creditNoteFileId || !item.signedCreditNoteFileId || !item.transferProofFileId) {
        return { status: 422, body: error("DOCUMENTS_INCOMPLETE", "請先上載 Credit Note、已簽 Credit Note 及轉帳證明。") };
      }
      if (item.refundAmountCents > invoice.validPaidCents) {
        return { status: 422, body: error("REFUND_EXCEEDS_PAID", "退款金額不可超過已收金額。") };
      }
      if (
        item.refundAmountCents * 2 >= invoice.totalCents &&
        !["finance_supervisor", "admin"].includes(c.get("user").role)
      ) {
        return { status: 403, body: error("REFUND_APPROVAL_REQUIRED", "退款達成交額 50% 或以上，需會計主管批核。") };
      }
      const [head] = await tx
        .select({ name: users.name })
        .from(users)
        .where(and(eq(users.role, "supervisor"), eq(users.team, "A"), eq(users.active, true)))
        .limit(1);
      const shares = commissionReversalShares(
        {
          totalCents: invoice.totalCents,
          salesName: invoice.salesName,
          supervisorName: invoice.supervisorName,
          team: invoice.team,
          discountRate: invoice.discountRate,
          saleCommissionEligible: invoice.saleCommissionEligible,
        },
        head?.name ?? null,
        saleExclusions.get(invoice.id) ?? 0,
        item.refundAmountCents,
      ).map((share) => ({
        actorId: null,
        actorName: share.actorName,
        role: share.role,
        amountCents: share.amountCents,
      }));
      await tx.update(cancellationCases).set({ status: "completed", commissionReversals: shares, completedAt: new Date(), completedBy: c.get("user").id, updatedAt: new Date() }).where(eq(cancellationCases.id, item.id));
      const nextInvoiceStatus = item.refundAmountCents >= invoice.validPaidCents ? "refunded" : "partially_refunded";
      await tx.update(invoices).set({ status: nextInvoiceStatus, updatedAt: new Date() }).where(eq(invoices.id, invoice.id));
      await tx.insert(auditLogs).values({ actorId: c.get("user").id, action: "cancellation_completed", entityType: "cancellation_case", entityId: item.id, after: { refundAmountCents: item.refundAmountCents, invoiceId: invoice.id }, requestId: c.get("requestId") });
      return { status: 200, body: { ok: true } };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

cancellationsRoute.post(
  "/:id/reopen",
  requireAuth,
  requireCapability("refund.manage"),
  async (c) => {
    const outcome = await getDb().transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(cancellationCases)
        .where(eq(cancellationCases.id, c.req.param("id")))
        .for("update");
      if (!item) return { status: 404, body: error("NOT_FOUND", "找不到退款個案。") };
      if (item.status !== "completed") {
        return { status: 409, body: error("NOT_COMPLETED", "只有已完成的退款可以重開。") };
      }
      const [updated] = await tx
        .update(cancellationCases)
        .set({
          status: "awaiting_transfer",
          completedAt: null,
          completedBy: null,
          updatedAt: new Date(),
        })
        .where(eq(cancellationCases.id, item.id))
        .returning();
      const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, item.invoiceId)).limit(1);
      if (invoice) {
        const nextStatus = invoice.validPaidCents >= invoice.totalCents ? "paid" : invoice.validPaidCents > 0 ? "partially_paid" : "issued";
        await tx.update(invoices).set({ status: nextStatus, updatedAt: new Date() }).where(eq(invoices.id, invoice.id));
      }
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "cancellation_case_reopened",
        entityType: "cancellation_case",
        entityId: item.id,
        after: { from: "completed", to: "awaiting_transfer" },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);
