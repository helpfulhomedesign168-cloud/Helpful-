export function workOrderReleaseRate(categories: string[]) {
  return categories.includes("grant-80k") || categories.includes("group-buy") ? 0.5 : 0.3;
}

export function workOrderReleaseCents(categories: string[], totalCents: number) {
  return Math.ceil(Math.max(0, totalCents) * workOrderReleaseRate(categories));
}
