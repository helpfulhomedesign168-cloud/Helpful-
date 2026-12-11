export function documentMoney(value: number) {
  const hasCents = Math.abs(value % 1) > 0.004;
  return new Intl.NumberFormat("zh-HK", {
    style: "currency",
    currency: "HKD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
}
