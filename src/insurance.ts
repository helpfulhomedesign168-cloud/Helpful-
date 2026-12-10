export const LIABILITY_INSURANCE_RATE = 0.03;

export function liabilityInsuranceCents(transactionBaseCents: number) {
  return Math.round(Math.max(0, transactionBaseCents) * LIABILITY_INSURANCE_RATE);
}
