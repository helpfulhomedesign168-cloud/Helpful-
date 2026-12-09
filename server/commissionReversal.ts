export const COMMISSION_REVERSAL_ROLES = ["sales", "supervisor", "head"] as const;
export type CommissionReversalRole = (typeof COMMISSION_REVERSAL_ROLES)[number];

export type CommissionReversalInput = {
  name: string;
  role?: string | null;
  amountCents: number;
};

export type CommissionRoleRow = {
  role: CommissionReversalRole;
  name: string;
  commissionCents: number;
};

export type CommissionReversalAllocation = {
  allocations: Map<string, number>;
  unallocatedCents: number;
  warningCount: number;
};

export function commissionReversalKey(name: string, role: string) {
  return `${role}|${name.trim()}`;
}

export function isCommissionReversalRole(value: string | null | undefined): value is CommissionReversalRole {
  return value === "sales" || value === "supervisor" || value === "head";
}

function normaliseName(value: string) {
  return value.trim();
}

function distributeProportionally(
  amountCents: number,
  candidates: CommissionRoleRow[],
): Array<{ role: CommissionReversalRole; name: string; amountCents: number }> {
  const totalWeight = candidates.reduce((sum, row) => sum + Math.max(0, row.commissionCents), 0);
  if (totalWeight <= 0) return [];
  const base = candidates.map((row) => {
    const raw = (amountCents * Math.max(0, row.commissionCents)) / totalWeight;
    return { ...row, amountCents: Math.floor(raw), fraction: raw - Math.floor(raw) };
  });
  let remainder = amountCents - base.reduce((sum, row) => sum + row.amountCents, 0);
  const order: Record<CommissionReversalRole, number> = { sales: 0, supervisor: 1, head: 2 };
  const sorted = [...base].sort((a, b) => b.fraction - a.fraction || order[a.role] - order[b.role]);
  for (const row of sorted) {
    if (remainder <= 0) break;
    row.amountCents += 1;
    remainder -= 1;
  }
  return base.map((row) => ({ role: row.role, name: row.name, amountCents: row.amountCents }));
}

export function allocateCommissionReversals(
  entries: CommissionReversalInput[],
  roleRows: CommissionRoleRow[],
): CommissionReversalAllocation {
  const allocations = new Map<string, number>();
  const legacyByName = new Map<string, number>();
  let unallocatedCents = 0;
  let warningCount = 0;
  const roleByName = new Map<string, CommissionRoleRow[]>();
  for (const row of roleRows) {
    const name = normaliseName(row.name);
    if (!name) continue;
    const list = roleByName.get(name) ?? [];
    list.push({ ...row, name });
    roleByName.set(name, list);
  }

  for (const entry of entries) {
    const name = normaliseName(entry.name);
    if (!name || !Number.isFinite(entry.amountCents) || entry.amountCents < 0) {
      warningCount += 1;
      continue;
    }
    if (isCommissionReversalRole(entry.role)) {
      const key = commissionReversalKey(name, entry.role);
      const exists = roleRows.some((row) => normaliseName(row.name) === name && row.role === entry.role);
      if (!exists) {
        unallocatedCents += entry.amountCents;
        warningCount += 1;
        continue;
      }
      allocations.set(key, (allocations.get(key) ?? 0) + entry.amountCents);
      continue;
    }
    legacyByName.set(name, (legacyByName.get(name) ?? 0) + entry.amountCents);
  }

  for (const [name, amountCents] of legacyByName) {
    const candidates = (roleByName.get(name) ?? []).filter((row) => row.commissionCents > 0);
    if (candidates.length === 0) {
      unallocatedCents += amountCents;
      warningCount += 1;
      continue;
    }
    if (candidates.length === 1) {
      const row = candidates[0];
      const key = commissionReversalKey(name, row.role);
      allocations.set(key, (allocations.get(key) ?? 0) + amountCents);
      continue;
    }
    const distributed = distributeProportionally(amountCents, candidates);
    if (distributed.length === 0) {
      unallocatedCents += amountCents;
      warningCount += 1;
      continue;
    }
    for (const row of distributed) {
      const key = commissionReversalKey(name, row.role);
      allocations.set(key, (allocations.get(key) ?? 0) + row.amountCents);
    }
  }

  return { allocations, unallocatedCents, warningCount };
}
