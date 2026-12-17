import type { Role } from "./roles";

export const CAPABILITIES = [
  "customer.read",
  "customer.write",
  "invoice.read",
  "payment.read",
  "payment.progress.read",
  "invoice.create",
  "invoice.release",
  "invoice.amend",
  "invoice.delete",
  "payment.register",
  "payment.validate",
  "receipt.issue",
  "workorder.read",
  "workorder.assign",
  "workorder.update",
  "workorder.complete",
  "workorder.collect_final",
  "contractor.manage",
  "custom_work.create",
  "custom_work.approve_invoice",
  "catalog.manage",
  "municipal.read",
  "municipal.write",
  "refund.manage",
  "user.manage",
  "feature_flags.manage",
  "audit.read",
  "report.read",
  "commission.payout",
  "expense.manage",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

const baseClerk: Capability[] = [
  "customer.read",
  "customer.write",
  "invoice.read",
  "payment.read",
  "invoice.create",
  "invoice.release",
  "invoice.amend",
  "invoice.delete",
  "payment.register",
  "payment.validate",
  "receipt.issue",
  "workorder.read",
  "municipal.read",
  "municipal.write",
  "custom_work.create",
  "catalog.manage",
];

const finance: Capability[] = [
  "customer.read",
  "invoice.read",
  "payment.read",
  "payment.validate",
  "workorder.read",
  "municipal.read",
  "refund.manage",
  "report.read",
  "expense.manage",
];

const financeSupervisor: Capability[] = [
  ...finance,
  "audit.read",
  "invoice.delete",
  "commission.payout",
];

const cs: Capability[] = [
  "customer.read",
  "invoice.read",
  "payment.progress.read",
  "invoice.amend",
  "workorder.read",
  "workorder.update",
  "workorder.complete",
  "workorder.collect_final",
  "contractor.manage",
  "custom_work.create",
];

const csSupervisor: Capability[] = [
  ...cs,
  "catalog.manage",
  "custom_work.approve_invoice",
  "workorder.assign",
  "contractor.manage",
  "custom_work.create",
];

const admin: Capability[] = [...CAPABILITIES];

const adminStaff: Capability[] = [
  "customer.read",
  "customer.write",
  "invoice.read",
  "invoice.create",
  "invoice.release",
  "workorder.read",
  "workorder.assign",
  "workorder.update",
  "workorder.complete",
  "contractor.manage",
  "custom_work.create",
  "municipal.read",
  "municipal.write",
  "catalog.manage",
];

export const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  invoice_clerk: baseClerk,
  finance,
  finance_supervisor: financeSupervisor,
  cs,
  group_buy_cs: cs,
  cs_supervisor: csSupervisor,
  admin,
  admin_staff: adminStaff,
  sales: [],
  supervisor: [],
  head: [],
  clerk: [],
};

export function hasCapability(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role]?.includes(capability) ?? false;
}
