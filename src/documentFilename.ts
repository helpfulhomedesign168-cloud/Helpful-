const STREET = /[道街路里巷徑]/;

function buildingPart(address: string | null | undefined, district: string | null | undefined, fallback: string) {
  let text = String(address ?? "").replace(/\s+/g, " ").trim();
  const districtText = String(district ?? "").trim();
  if (districtText && text.startsWith(districtText)) text = text.slice(districtText.length).trim();
  const tokens = text.split(" ").filter(Boolean);
  // Some callers only have the free-text address (no separate district field).
  if (!districtText && tokens.length > 1 && tokens[0].length <= 4 && !/[道街路里巷徑號樓座室苑邨大廈屋]/.test(tokens[0])) tokens.shift();
  const streetStart = tokens.findIndex((token) => STREET.test(token));
  if (streetStart >= 0 && streetStart <= 1) {
    let streetEnd = streetStart;
    while (streetEnd < tokens.length && !tokens[streetEnd].includes("號")) streetEnd += 1;
    if (streetEnd < tokens.length) tokens.splice(0, streetEnd + 1);
  }
  return tokens.join("") || fallback || "客戶";
}

export function documentFilename(number: string, address: string | null | undefined, district?: string | null, fallback = "客戶") {
  const safeName = buildingPart(address, district, fallback)
    .replace(/[\\/:*?"<>|\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${number}_${safeName || "客戶"}.xlsx`;
}
