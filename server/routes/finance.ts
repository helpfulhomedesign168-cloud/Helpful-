import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { customers, files, invoices, paymentProofs, payments } from "../db/schema";
import { signedPaymentProof } from "../storage";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";

export const financeRoute = new Hono<AppEnv>();

financeRoute.get(
  "/all",
  requireAuth,
  requireCapability("payment.validate"),
  async (c) => {
    const rows = await getDb()
      .select({
        payment: payments,
        proof: files,
        invoiceNumber: invoices.number,
        invoiceTotalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(payments)
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(files, eq(payments.proofFileId, files.id))
      .orderBy(desc(payments.createdAt));
    const proofLinks = await getDb()
      .select({ paymentId: paymentProofs.paymentId, file: files })
      .from(paymentProofs)
      .innerJoin(files, eq(paymentProofs.fileId, files.id))
      .innerJoin(payments, eq(paymentProofs.paymentId, payments.id))
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id));
    const proofsByPayment = new Map<string, Array<typeof files.$inferSelect>>();
    for (const link of proofLinks) {
      const current = proofsByPayment.get(link.paymentId) ?? [];
      if (!current.some((file) => file.id === link.file.id)) current.push(link.file);
      proofsByPayment.set(link.paymentId, current);
    }
    return c.json(
      await Promise.all(
        rows.map(async ({ payment, proof, invoiceNumber, invoiceTotalCents, validPaidCents, customerName, customerPhone }) => {
          const proofFiles = [...(proofsByPayment.get(payment.id) ?? [])];
          if (proof && !proofFiles.some((file) => file.id === proof.id)) proofFiles.push(proof);
          const proofs = await Promise.all(proofFiles.map(async (file) => ({
            id: file.id,
            filename: file.filename,
            url: await signedPaymentProof(file.storageKey).catch(() => null),
          })));
          return {
            ...payment,
            invoiceNumber,
            invoiceTotalCents,
            validPaidCents,
            customerName,
            customerPhone,
            proofs,
            proofFilename: proofs[0]?.filename ?? null,
            proofUrl: proofs[0]?.url ?? null,
          };
        }),
      ),
    );
  },
);

financeRoute.get(
  "/pending",
  requireAuth,
  requireCapability("payment.validate"),
  async (c) => {
    const rows = await getDb()
      .select({
        id: payments.id,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        installment: payments.installment,
        amountCents: payments.amountCents,
        method: payments.method,
        paidAt: payments.paidAt,
        reference: payments.reference,
        notes: payments.notes,
        createdAt: payments.createdAt,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(payments)
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(and(eq(payments.status, "pending")))
      .orderBy(desc(payments.createdAt));
    return c.json(rows);
  },
);
