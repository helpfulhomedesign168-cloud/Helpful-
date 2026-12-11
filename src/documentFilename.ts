export function documentFilename(number: string, address: string | null | undefined, fallback = "客戶") {
  const safeAddress = String(address ?? "")
    .replace(/[\\/:*?"<>|\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${number}_${safeAddress || fallback}.xlsx`;
}
