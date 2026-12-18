import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { ROLES } from "../roles";

export const roleEnum = pgEnum("role", ROLES);
export const invoiceStatusEnum = pgEnum("invoice_status", [
  "issued",
  "partially_paid",
  "paid",
  "released",
  "completed",
  "voided",
  "refunded",
  "partially_refunded",
]);
export const invoiceCategoryEnum = pgEnum("invoice_category", [
  "self-pay",
  "grant-80k",
  "group-buy",
]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "fps",
  "transfer",
  "cheque",
  "na",
]);
export const paymentCustodyEnum = pgEnum("payment_custody", [
  "company",
  "sales",
]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "valid",
  "rejected",
]);
export const customWorkStatusEnum = pgEnum("custom_work_status", [
  "pending",
  "approved",
  "rejected",
]);
export const cancellationStatusEnum = pgEnum("cancellation_status", [
  "pending",
  "awaiting_credit_note",
  "awaiting_transfer",
  "completed",
]);
export const workOrderStatusEnum = pgEnum("work_order_status", [
  "unassigned",
  "assigned",
  "in_progress",
  "completed",
]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
};

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: roleEnum("role").notNull(),
  active: boolean("active").default(true).notNull(),
  code: text("code"),
  surname: text("surname"),
  salutation: text("salutation"),
  phone: text("phone"),
  companyPhone: text("company_phone"),
  address: text("address"),
  emergencyName: text("emergency_name"),
  emergencyPhone: text("emergency_phone"),
  bio: text("bio"),
  team: text("team"),
  avatarFileId: uuid("avatar_file_id").references((): AnyPgColumn => files.id, { onDelete: "set null" }),
  ...timestamps,
});

export const userGrants = pgTable(
  "user_grants",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.capability] })],
);

export const customers = pgTable("customers", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  whatsapp: text("whatsapp"),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  address: text("address"),
  district: text("district"),
  idNumberCiphertext: text("id_number_ciphertext"),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => users.id),
  ...timestamps,
});

export const serviceCategories = pgTable("service_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const services = pgTable("services", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  unit: text("unit").notNull(),
  priceCents: integer("price_cents").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  measure: text("measure").notNull(),
  costMode: text("cost_mode").default("ratio").notNull(),
  published: boolean("published").default(false).notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  ...timestamps,
});

export const invoices = pgTable("invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: text("number").notNull().unique(),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id),
  status: invoiceStatusEnum("status").default("issued").notNull(),
  invoiceDate: date("invoice_date").notNull(),
  currentVersion: integer("current_version").default(1).notNull(),
  categories: jsonb("categories").$type<string[]>().notNull(),
  salesName: text("sales_name"),
  discountRate: numeric("discount_rate", { precision: 5, scale: 4 }).default("1").notNull(),
  team: text("team"),
  isAdditional: boolean("is_additional").default(false).notNull(),
  saleCommissionEligible: boolean("sale_commission_eligible").default(true).notNull(),
  parentInvoiceId: uuid("parent_invoice_id").references((): AnyPgColumn => invoices.id, { onDelete: "set null" }),
  supervisorName: text("supervisor_name"),
  idempotencyKey: text("idempotency_key").unique(),
  idempotencyHash: text("idempotency_hash"),
  grantApplicationNumber: text("grant_application_number"),
  grantApprovedAmountCents: integer("grant_approved_amount_cents"),
  totalCents: integer("total_cents").notNull(),
  notes: text("notes"),
  handwrittenNumber: text("handwritten_number"),
  priceAdjustmentCents: integer("price_adjustment_cents").default(0).notNull(),
  priceAdjustmentReason: text("price_adjustment_reason"),
  priceAdjustedBy: uuid("price_adjusted_by").references(() => users.id),
  priceAdjustedAt: timestamp("price_adjusted_at", { withTimezone: true }),
  validPaidCents: integer("valid_paid_cents").default(0).notNull(),
  handwrittenTotalCents: integer("handwritten_total_cents"),
  handwrittenProofFileId: uuid("handwritten_proof_file_id").references(() => files.id),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  ...timestamps,
});

export const invoiceDrafts = pgTable(
  "invoice_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    ...timestamps,
  },
  (table) => [
    index("invoice_drafts_created_by_idx").on(table.createdBy, table.updatedAt),
  ],
);

export const invoiceNumberReservations = pgTable(
  "invoice_number_reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    number: text("number").notNull().unique(),
    prefix: text("prefix").notNull(),
    year: text("year").notNull(),
    sequence: integer("sequence").notNull(),
    invoiceDate: text("invoice_date").notNull(),
    salesName: text("sales_name"),
    supervisorName: text("supervisor_name"),
    status: text("status").default("reserved").notNull(),
    consumedInvoiceId: uuid("consumed_invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").unique(),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    ...timestamps,
  },
  (table) => [
    index("invoice_number_reservations_status_idx").on(table.status, table.createdAt),
  ],
);

export const invoiceVersions = pgTable(
  "invoice_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    reason: text("reason"),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("invoice_versions_invoice_version").on(
      table.invoiceId,
      table.versionNo,
    ),
  ],
);

export const invoicePaymentPlan = pgTable(
  "invoice_payment_plan",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    installment: integer("installment").notNull(),
    label: text("label").notNull(),
    percentage: integer("percentage").notNull(),
    amountCents: integer("amount_cents").notNull(),
    cumulativeCents: integer("cumulative_cents").notNull(),
  },
  (table) => [uniqueIndex("invoice_payment_plan_invoice_installment").on(table.invoiceId, table.installment)],
);

export const invoiceLines = pgTable("invoice_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  versionId: uuid("version_id")
    .notNull()
    .references(() => invoiceVersions.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => services.id),
  name: text("name").notNull(),
  position: text("position"),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: text("unit").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  amountCents: integer("amount_cents").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  productStyleText: text("product_style_text"),
  costSnapshot: jsonb("cost_snapshot").$type<Record<string, unknown>>(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
}, (table) => [
  index("invoice_lines_version_idx").on(table.versionId),
  uniqueIndex("invoice_lines_version_sort_unique").on(table.versionId, table.sortOrder),
]);

export const files = pgTable("files", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerType: text("owner_type").notNull(),
  ownerId: uuid("owner_id").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const payments = pgTable("payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  versionId: uuid("version_id")
    .notNull()
    .references(() => invoiceVersions.id),
  installment: integer("installment").notNull(),
  amountCents: integer("amount_cents").notNull(),
  method: paymentMethodEnum("method").notNull(),
  custody: paymentCustodyEnum("custody").default("company").notNull(),
  paymentAccount: text("payment_account"),
  cleared: boolean("cleared").default(false).notNull(),
  status: paymentStatusEnum("status").default("pending").notNull(),
  paidAt: date("paid_at").notNull(),
  reference: text("reference"),
  notes: text("notes"),
  proofFileId: uuid("proof_file_id").references(() => files.id),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  validatedBy: uuid("validated_by").references(() => users.id),
  validatedAt: timestamp("validated_at", { withTimezone: true }),
  isFinal: boolean("is_final").default(false).notNull(),
  collectionSource: text("collection_source"),
  bankReference: text("bank_reference"),
  bankCheckedAt: date("bank_checked_at"),
  validationNotes: text("validation_notes"),
  idempotencyKey: text("idempotency_key").unique(),
  idempotencyHash: text("idempotency_hash"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  index("payments_invoice_idx").on(table.invoiceId),
  index("payments_status_idx").on(table.status),
]);

export const paymentProofs = pgTable("payment_proofs", {
  paymentId: uuid("payment_id")
    .notNull()
    .references(() => payments.id, { onDelete: "cascade" }),
  fileId: uuid("file_id")
    .notNull()
    .references(() => files.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  primaryKey({ columns: [table.paymentId, table.fileId] }),
  index("payment_proofs_payment_idx").on(table.paymentId),
]);

export const apVendorTypeEnum = pgEnum("ap_vendor_type", ["contractor", "supplier", "commission", "other"]);

export const apBills = pgTable(
  "ap_bills",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorType: apVendorTypeEnum("vendor_type").notNull(),
    vendorName: text("vendor_name").notNull(),
    description: text("description").notNull(),
    billNumber: text("bill_number"),
    billDate: date("bill_date").notNull(),
    dueDate: date("due_date").notNull(),
    amountCents: integer("amount_cents").notNull(),
    paidCents: integer("paid_cents").default(0).notNull(),
    paidAt: date("paid_at"),
    paymentReference: text("payment_reference"),
    notes: text("notes"),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    ...timestamps,
  },
  (table) => [
    index("ap_bills_due_date_idx").on(table.dueDate),
    uniqueIndex("ap_bills_source_unique").on(table.sourceType, table.sourceId).where(sql`${table.sourceId} is not null`),
  ],
);

export const expenseCategoryEnum = pgEnum("expense_category", ["contractor_fee", "commission", "materials", "other"]);

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    category: expenseCategoryEnum("category").notNull(),
    amountCents: integer("amount_cents").notNull(),
    paidAt: date("paid_at").notNull(),
    method: paymentMethodEnum("method").notNull(),
    reference: text("reference"),
    workOrderId: uuid("work_order_id").references(() => workOrders.id, { onDelete: "set null" }),
    contractorId: uuid("contractor_id").references(() => contractors.id, { onDelete: "set null" }),
    supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
    commissionPayoutId: uuid("commission_payout_id").references(() => commissionPayouts.id, { onDelete: "set null" }),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").unique(),
    idempotencyHash: text("idempotency_hash"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    ...timestamps,
  },
  (table) => [
    index("expenses_paid_at_idx").on(table.paidAt),
    index("expenses_category_paid_at_idx").on(table.category, table.paidAt),
    index("expenses_voided_paid_at_idx").on(table.voidedAt, table.paidAt),
    uniqueIndex("expenses_commission_payout_unique").on(table.commissionPayoutId),
  ],
);

export const commissionBasisEnum = pgEnum("commission_basis", ["invoice", "collected"]);
export const commissionEntryStatusEnum = pgEnum("commission_entry_status", ["accrued", "payable", "paid", "reversed"]);
export const commissionPayoutStatusEnum = pgEnum("commission_payout_status", ["draft", "approved", "paid", "cancelled"]);

export const commissionPayouts = pgTable(
  "commission_payouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    period: text("period").notNull(),
    basis: commissionBasisEnum("basis").notNull(),
    status: commissionPayoutStatusEnum("status").default("draft").notNull(),
    totalCommissionCents: integer("total_commission_cents").default(0).notNull(),
    totalReversalCents: integer("total_reversal_cents").default(0).notNull(),
    totalNetCents: integer("total_net_cents").default(0).notNull(),
    adjustmentOfId: uuid("adjustment_of_id").references((): AnyPgColumn => commissionPayouts.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    approvedBy: uuid("approved_by").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("commission_payouts_period_basis_idx").on(table.period, table.basis),
    uniqueIndex("commission_payouts_active_period_basis_unique")
      .on(table.period, table.basis)
      .where(sql`${table.status} in ('draft', 'approved', 'paid') and ${table.adjustmentOfId} is null`),
  ],
);

export const commissionEntries = pgTable(
  "commission_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    payoutId: uuid("payout_id").notNull().references(() => commissionPayouts.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    beneficiaryName: text("beneficiary_name").notNull(),
    role: text("role").notNull(),
    rate: numeric("rate", { precision: 6, scale: 4 }).notNull(),
    baseCents: integer("base_cents").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    reversalCents: integer("reversal_cents").default(0).notNull(),
    netCommissionCents: integer("net_commission_cents").notNull(),
    status: commissionEntryStatusEnum("status").default("accrued").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("commission_entries_payout_invoice_beneficiary_unique").on(
      table.payoutId,
      table.invoiceId,
      table.beneficiaryName,
      table.role,
    ),
    index("commission_entries_payout_idx").on(table.payoutId),
  ],
);

export const receipts = pgTable("receipts", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: text("number").notNull().unique(),
  paymentId: uuid("payment_id")
    .notNull()
    .unique()
    .references(() => payments.id),
  amountCents: integer("amount_cents").notNull(),
  issuedBy: uuid("issued_by")
    .notNull()
    .references(() => users.id),
  issuedAt: timestamp("issued_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const workOrders = pgTable("work_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: text("number").notNull().unique(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .unique()
    .references(() => invoices.id),
  versionId: uuid("version_id")
    .notNull()
    .references(() => invoiceVersions.id),
  status: workOrderStatusEnum("status").default("unassigned").notNull(),
  csOwnerId: uuid("cs_owner_id").references(() => users.id),
  startDate: date("start_date"),
  endDate: date("end_date"),
  notes: text("notes"),
  groupId: text("group_id"),
  dateChanges: jsonb("date_changes").$type<Array<Record<string, unknown>>>().default([]).notNull(),
  releasedAt: timestamp("released_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedBy: uuid("closed_by").references(() => users.id),
  ...timestamps,
}, (table) => [index("work_orders_invoice_idx").on(table.invoiceId)]);

export const workOrderAssignments = pgTable("work_order_assignments", {
  id: uuid("id").defaultRandom().primaryKey(),
  workOrderId: uuid("work_order_id")
    .notNull()
    .references(() => workOrders.id, { onDelete: "cascade" }),
  contractorId: uuid("contractor_id").references(() => contractors.id),
  workerName: text("worker_name").notNull(),
  trade: text("trade"),
  lineIds: jsonb("line_ids").$type<string[]>().default([]).notNull(),
  startDate: date("start_date"),
  endDate: date("end_date"),
  time: text("time"),
  feeCents: integer("fee_cents").default(0).notNull(),
  feeMode: text("fee_mode").default("custom").notNull(),
  projectCommissionEnabled: boolean("project_commission_enabled").default(false).notNull(),
  projectCommissionCents: integer("project_commission_cents").default(0).notNull(),
  materialDeductionItem: text("material_deduction_item"),
  materialDeductionAmountCents: integer("material_deduction_amount_cents").default(0).notNull(),
  notes: text("notes"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [index("work_order_assignments_order_idx").on(table.workOrderId)]);

export const workOrderDeductions = pgTable("work_order_deductions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workOrderId: uuid("work_order_id")
    .notNull()
    .references(() => workOrders.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amountCents: integer("amount_cents").default(0).notNull(),
  notes: text("notes"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const workOrderExtraWorks = pgTable("work_order_extra_works", {
  id: uuid("id").defaultRandom().primaryKey(),
  workOrderId: uuid("work_order_id")
    .notNull()
    .references(() => workOrders.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  resourceId: uuid("resource_id").references(() => contractors.id),
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  category: text("category"),
  startDate: date("start_date"),
  endDate: date("end_date"),
  time: text("time"),
  notes: text("notes"),
  priceCents: integer("price_cents").default(0).notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const municipalOrders = pgTable("municipal_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: text("number").notNull().unique(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .unique()
    .references(() => invoices.id),
  workOrderId: uuid("work_order_id")
    .unique()
    .references(() => workOrders.id),
  status: text("status").default("active").notNull(),
  sent: boolean("sent").default(false).notNull(),
  sentDate: date("sent_date"),
  discountCents: integer("discount_cents").default(0).notNull(),
  notes: text("notes"),
  salesName: text("sales_name"),
  supervisorName: text("supervisor_name"),
  team: text("team"),
  customerName: text("customer_name"),
  customerPhone: text("customer_phone"),
  customerContactName: text("customer_contact_name"),
  customerContactPhone: text("customer_contact_phone"),
  customerWhatsapp: text("customer_whatsapp"),
  customerAddress: text("customer_address"),
  customerDistrict: text("customer_district"),
  ...timestamps,
});

export const municipalOrderLines = pgTable("municipal_order_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  municipalOrderId: uuid("municipal_order_id")
    .notNull()
    .references(() => municipalOrders.id, { onDelete: "cascade" }),
  sourceLineId: uuid("source_line_id"),
  name: text("name").notNull(),
  description: text("description"),
  position: text("position"),
  measure: text("measure"),
  length: numeric("length", { precision: 12, scale: 2 }),
  width: numeric("width", { precision: 12, scale: 2 }),
  dimensionUnit: text("dimension_unit"),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: text("unit").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  amountCents: integer("amount_cents").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  productStyleText: text("product_style_text"),
}, (table) => [
  uniqueIndex("municipal_order_lines_order_sort_unique").on(table.municipalOrderId, table.sortOrder),
]);

export const cancellationCases = pgTable(
  "cancellation_cases",
  {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  reason: text("reason").notNull(),
  status: cancellationStatusEnum("status").default("pending").notNull(),
  refundAmountCents: integer("refund_amount_cents").default(0).notNull(),
  deductionsCents: integer("deductions_cents").default(0).notNull(),
  refundReason: text("refund_reason"),
  bankName: text("bank_name"),
  bankAccountName: text("bank_account_name"),
  bankAccountNumber: text("bank_account_number"),
  transferReference: text("transfer_reference"),
  creditNoteFileId: uuid("credit_note_file_id").references(() => files.id, { onDelete: "set null" }),
  signedCreditNoteFileId: uuid("signed_credit_note_file_id").references(() => files.id, { onDelete: "set null" }),
  transferProofFileId: uuid("transfer_proof_file_id").references(() => files.id, { onDelete: "set null" }),
  commissionReversals: jsonb("commission_reversals").$type<Array<Record<string, unknown>>>().default([]).notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  completedBy: uuid("completed_by").references(() => users.id),
  },
  (table) => [uniqueIndex("cancellation_cases_invoice_unique").on(table.invoiceId)],
);

export const contractors = pgTable("contractors", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  phone2: text("phone2"),
  workerCertificateFileId: uuid("worker_certificate_file_id").references(() => files.id, { onDelete: "set null" }),
  type: text("type").default("contractor").notNull(),
  kind: text("kind"),
  specialty: text("specialty"),
  mainWork: text("main_work"),
  mainWorks: jsonb("main_works").$type<string[]>().default([]).notNull(),
  scope: text("scope"),
  details: text("details"),
  trades: jsonb("trades").$type<string[]>().default([]).notNull(),
  feeMode: text("fee_mode"),
  feeAmount: integer("fee_amount").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const suppliers = pgTable("suppliers", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  contact: text("contact"),
  contact2: text("contact2"),
  phone2: text("phone2"),
  address: text("address"),
  categories: jsonb("categories").$type<string[]>().default([]).notNull(),
  hasProductStyles: boolean("has_product_styles").default(true).notNull(),
  logoFileId: uuid("logo_file_id").references(() => files.id, {
    onDelete: "set null",
  }),
  active: boolean("active").default(true).notNull(),
});

export const customWorkRequests = pgTable("custom_work_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workOrderId: uuid("work_order_id").references(() => workOrders.id, {
    onDelete: "cascade",
  }),
  invoiceId: uuid("invoice_id").references(() => invoices.id, {
    onDelete: "cascade",
  }),
  invoiceLineId: uuid("invoice_line_id").references(() => invoiceLines.id, {
    onDelete: "set null",
  }),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  unit: text("unit").notNull(),
  status: customWorkStatusEnum("status").default("pending").notNull(),
  priceCents: integer("price_cents"),
  catalogServiceId: uuid("catalog_service_id").references(() => services.id),
  addedInvoiceLineId: uuid("added_invoice_line_id").references(() => invoiceLines.id, { onDelete: "set null" }),
  additionalInvoiceId: uuid("additional_invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  notes: text("notes"),
  requestedBy: uuid("requested_by")
    .notNull()
    .references(() => users.id),
  requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
  respondedBy: uuid("responded_by").references(() => users.id),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
});

export const productStyleSeries = pgTable("product_style_series", {
  id: uuid("id").defaultRandom().primaryKey(),
  supplierId: uuid("supplier_id")
    .notNull()
    .references(() => suppliers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const productStyleImages = pgTable("product_style_images", {
  id: uuid("id").defaultRandom().primaryKey(),
  seriesId: uuid("series_id")
    .notNull()
    .references(() => productStyleSeries.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull(),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  entityType: text("entity_type"),
  entityId: uuid("entity_id"),
  read: boolean("read").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorId: uuid("actor_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id"),
  before: jsonb("before").$type<Record<string, unknown>>(),
  after: jsonb("after").$type<Record<string, unknown>>(),
  requestId: text("request_id"),
  ip: text("ip"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const numberSequences = pgTable(
  "number_sequences",
  {
    key: text("key").notNull(),
    period: text("period").notNull(),
    nextValue: integer("next_value").default(1).notNull(),
  },
  (table) => [primaryKey({ columns: [table.key, table.period] })],
);

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").default(false).notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
