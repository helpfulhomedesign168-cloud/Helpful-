import type { InvoiceDetailData } from "./api/client";
import { downloadBlob } from "./download";
import { documentMoney } from "./documentMoney";
import { documentFilename } from "./documentFilename";
import {
  invoiceAmounts,
  invoiceDate,
  invoiceLineDescription,
  invoiceQuantity,
  invoiceUnitPrice,
  splitInvoicePages,
} from "./invoiceLayout";

const FONT = "Microsoft JhengHei";
const NUM = "Arial";
const MONEY = 'HK$#,##0.##;[Red]-HK$#,##0.##';
const INK = "FF1F2937";
const MUTED = "FF6B7280";
const LINE = "FFB8C0CC";
const HEADER_FILL = "FFD9DDE3";
const TOTAL_FILL = "FFF2F4F7";

const thin = { style: "thin" as const, color: { argb: LINE } };
const border = { top: thin, left: thin, bottom: thin, right: thin };

function base64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

async function addImage(workbook: import("exceljs").Workbook, url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return workbook.addImage({ base64: base64(await response.arrayBuffer()), extension: "png" });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function merge(sheet: import("exceljs").Worksheet, row: number, from: number, to: number, value?: string | number | null) {
  sheet.mergeCells(row, from, row, to);
  const cell = sheet.getCell(row, from);
  if (value !== undefined) cell.value = value;
  return cell;
}

function mergeRows(sheet: import("exceljs").Worksheet, top: number, left: number, bottom: number, right: number, value?: string) {
  sheet.mergeCells(top, left, bottom, right);
  const cell = sheet.getCell(top, left);
  if (value !== undefined) cell.value = value;
  return cell;
}

function style(
  sheet: import("exceljs").Worksheet,
  row: number,
  from: number,
  to: number,
  options: { font?: string; size?: number; bold?: boolean; color?: string; fill?: string; align?: "left" | "center" | "right"; valign?: "top" | "middle" | "bottom"; wrap?: boolean; numFmt?: string } = {},
) {
  for (let column = from; column <= to; column += 1) {
    const cell = sheet.getCell(row, column);
    cell.font = { name: options.font ?? FONT, size: options.size ?? 9.5, bold: options.bold ?? false, color: { argb: options.color ?? INK } };
    cell.alignment = {
      horizontal: options.align ?? "left",
      vertical: options.valign ?? "middle",
      wrapText: options.wrap ?? true,
    };
    cell.border = border;
    if (options.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: options.fill } };
    if (options.numFmt) cell.numFmt = options.numFmt;
  }
}

function configureSheet(sheet: import("exceljs").Worksheet) {
  sheet.views = [{ showGridLines: false }];
  sheet.columns = [
    { width: 5 }, { width: 18 }, { width: 4 }, { width: 14 }, { width: 18 },
    { width: 14 }, { width: 10 }, { width: 14 }, { width: 16 },
  ];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    margins: { left: 0.25, right: 0.25, top: 0.22, bottom: 0.28, header: 0.1, footer: 0.1 },
  };
  sheet.pageSetup.printArea = "A1:I30";
  for (let row = 1; row <= 30; row += 1) sheet.getRow(row).height = 18;
  sheet.getRow(1).height = 8;
  sheet.getRow(2).height = 58;
  sheet.getRow(3).height = 20;
  sheet.getRow(4).height = 32;
  sheet.getRow(5).height = 28;
  sheet.getRow(6).height = 42;
  sheet.getRow(7).height = 29;
  sheet.getRow(8).height = 29;
  sheet.getRow(9).height = 29;
}

function addHeader(sheet: import("exceljs").Worksheet, invoice: InvoiceDetailData, logoId: number | null, options?: { title?: string; showCategories?: boolean; number?: string; contactPhone?: string }) {
  if (logoId !== null) sheet.addImage(logoId, { tl: { col: 1, row: 1 }, ext: { width: 330, height: 59 } });
  sheet.mergeCells("B2:F3");
  const number = mergeRows(sheet, 2, 8, 2, 9, options?.number ?? invoice.number);
  style(sheet, 2, 8, 9, { size: 20, bold: true, color: "FFC00000", align: "right" });
  const dateLabel = sheet.getCell(3, 8);
  dateLabel.value = "開單日期 :";
  style(sheet, 3, 8, 8, { size: 11, align: "right", wrap: false });
  const date = sheet.getCell(3, 9);
  date.value = invoiceDate(invoice.invoiceDate ?? invoice.createdAt);
  date.numFmt = "dd / mm / yyyy";
  style(sheet, 3, 9, 9, { size: 11, align: "center", numFmt: "dd / mm / yyyy" });
  mergeRows(sheet, 4, 2, 4, 9, `九龍荔枝角長義街 2-4 號新昌工業大廈 2 樓 202A 室\ninfo@helpfulhomedesign.com.hk   |   ${options?.contactPhone ?? "+852 6600 2878"}   |   +852 3615 0180`);
  style(sheet, 4, 2, 9, { size: 9, color: MUTED });
  if (options?.showCategories !== false) {
    const flags: Array<[string, string, number, number]> = [
      ["group-buy", "團購", 2, 3],
      ["grant-80k", "8萬資助", 4, 5],
      ["self-pay", "自費", 6, 7],
    ];
    for (const [key, label, from, to] of flags) {
      sheet.mergeCells(5, from, 5, to);
      sheet.getCell(5, from).value = `${invoice.categories.includes(key) ? "✓ " : ""}${label}`;
      style(sheet, 5, from, to, { size: 10, bold: invoice.categories.includes(key), align: "left" });
    }
  }
  const title = mergeRows(sheet, 6, 2, 6, 9, options?.title ?? "Invoice");
  style(sheet, 6, 2, 9, { size: 22, bold: true, align: "center", wrap: false });
  return number;
}

function addCustomer(sheet: import("exceljs").Worksheet, invoice: InvoiceDetailData) {
  merge(sheet, 7, 1, 2, "客戶姓名");
  style(sheet, 7, 1, 2, { size: 12, bold: true, fill: HEADER_FILL, align: "center" });
  merge(sheet, 7, 3, 6, [invoice.customer.name, invoice.customer.contactName].filter(Boolean).join(" / "));
  style(sheet, 7, 3, 6, { size: 12 });
  const phoneLabel = sheet.getCell(7, 7);
  phoneLabel.value = "客戶電話";
  style(sheet, 7, 7, 7, { size: 10, bold: true, fill: HEADER_FILL, align: "center" });
  merge(sheet, 7, 8, 9, [invoice.customer.phone, invoice.customer.contactPhone].filter(Boolean).join(" / "));
  style(sheet, 7, 8, 9, { size: 11, align: "center" });
  merge(sheet, 8, 1, 2, "客戶地址");
  style(sheet, 8, 1, 2, { size: 12, bold: true, fill: HEADER_FILL, align: "center" });
  merge(sheet, 8, 3, 9, invoice.customer.address || invoice.customer.district || "—");
  style(sheet, 8, 3, 9, { size: 11.5 });
}

function addTableHeader(sheet: import("exceljs").Worksheet) {
  const cells: Array<[number, number, number, string]> = [[9, 1, 1, "#"], [9, 2, 6, "工程項目"], [9, 7, 7, "數量"], [9, 8, 8, "價錢"], [9, 9, 9, "金額"]];
  for (const [row, from, to, value] of cells) {
    if (from !== to) sheet.mergeCells(row, from, row, to);
    sheet.getCell(row, from).value = value;
    style(sheet, row, from, to, { size: 11.5, bold: true, fill: HEADER_FILL, align: "center" });
  }
}

function addItems(sheet: import("exceljs").Worksheet, invoice: InvoiceDetailData, lines: InvoiceDetailData["lines"], startRow: number) {
  lines.forEach((line, index) => {
    const row = startRow + index;
    const description = invoiceLineDescription(line);
    const lineCount = description.split("\n").length;
    sheet.getRow(row).height = Math.max(42, 20 + lineCount * 15);
    sheet.getCell(row, 1).value = index + 1;
    sheet.mergeCells(row, 2, row, 6);
    const cell = sheet.getCell(row, 2);
    const [nameLine, ...detailLines] = description.split("\n");
    cell.value = { richText: [
      { font: { name: FONT, size: 11.5, bold: true, color: { argb: "FF111827" } }, text: nameLine },
      ...(detailLines.length ? [{ font: { name: FONT, size: 10.5, color: { argb: "FF6B7280" } }, text: `\n${detailLines.join("\n")}` }] : []),
    ] } as any;
    sheet.getCell(row, 7).value = invoiceQuantity(line);
    sheet.getCell(row, 8).value = line.isTotalPrice || (line.priceAdjustmentCents ?? 0) !== 0 ? "總價" : documentMoney(invoiceUnitPrice(line) / 100);
    sheet.getCell(row, 9).value = documentMoney(line.amountCents / 100);
    style(sheet, row, 1, 9, { size: 11.5, valign: "top" });
    style(sheet, row, 1, 1, { size: 11.5, align: "center" });
    style(sheet, row, 7, 7, { size: 11.5, align: "center", wrap: false });
    style(sheet, row, 8, 9, { size: 11.5, align: "right", wrap: false });
  });
  return startRow + lines.length;
}

function addSummary(
  sheet: import("exceljs").Worksheet,
  invoice: InvoiceDetailData,
  summaryRow: number,
  includeBankTerms: boolean,
  stampId: number | null,
  showPaymentPlan = true,
  depositPayment?: { date: string; method: string },
) {
  const amounts = invoiceAmounts(invoice);
  merge(sheet, summaryRow, 1, 7, "備註：工程項目以現場實際情況及雙方確認圖紙為準。");
  style(sheet, summaryRow, 1, 7, { size: 8.5, color: MUTED, wrap: true });
  sheet.getRow(summaryRow).height = 22;

  const rows: Array<[string, string, boolean]> = [
    ["工程小計", documentMoney(amounts.subtotalCents / 100), false],
    ["折扣／調整", documentMoney(amounts.adjustmentCents / 100), false],
    ["成交總額", documentMoney(amounts.totalCents / 100), true],
  ];
  const summaryRowsStart = summaryRow + 1;
  rows.forEach(([label, value, total], index) => {
    const row = summaryRowsStart + index;
    const labelCell = sheet.getCell(row, 8);
    labelCell.value = label;
    style(sheet, row, 8, 8, { size: total ? 12 : 11, bold: total, fill: total ? TOTAL_FILL : undefined, align: "right" });
    const valueCell = sheet.getCell(row, 9);
    valueCell.value = value;
    style(sheet, row, 9, 9, { size: total ? 13 : 11, bold: total, fill: total ? TOTAL_FILL : undefined, align: "right" });
    sheet.getRow(row).height = total ? 27 : 22;
  });

  const first = amounts.plan[0];
  const payStart = summaryRowsStart + 3;
  const payRows: Array<[string, string]> = [];
  if (showPaymentPlan) {
    payRows.push([`來訂（${first.percentage}%）`, documentMoney(first.amountCents / 100)]);
    if (amounts.plan.length === 2) {
      payRows.push([`餘數（${amounts.plan[1].percentage}%）`, documentMoney(amounts.balanceCents / 100)]);
    } else {
      for (let index = 1; index < amounts.plan.length; index += 1) {
        const item = amounts.plan[index];
        const last = index === amounts.plan.length - 1;
        payRows.push([last ? `餘數（${item.percentage}%）` : `第${index + 1}期 ${item.percentage}%`, documentMoney((last ? amounts.balanceCents : item.amountCents) / 100)]);
      }
    }
  }
  const payRowsWithMeta: Array<[string, number | string, boolean]> = [];
  payRows.forEach(([label, value], index) => {
    payRowsWithMeta.push([label, value, false]);
    if (index === 0 && depositPayment) {
      payRowsWithMeta.push(["入數日期", depositPayment.date, true]);
      payRowsWithMeta.push(["入數方式", depositPayment.method, true]);
    }
  });
  payRowsWithMeta.forEach(([label, value, meta], index) => {
    const row = payStart + index;
    const labelCell = sheet.getCell(row, 8);
    labelCell.value = label;
    style(sheet, row, 8, 8, { size: meta ? 9.5 : 10.5, align: "right", fill: HEADER_FILL });
    const valueCell = sheet.getCell(row, 9);
    valueCell.value = value;
    style(sheet, row, 9, 9, { size: meta ? 9.5 : 10.5, align: "right" });
    sheet.getRow(row).height = meta ? 20 : 30;
  });

  if (!includeBankTerms) return;
  const bankRow = summaryRow + 1;
  mergeRows(sheet, bankRow, 1, bankRow + 2, 7, "客戶入賬戶口：HELPFUL HOME DESIGN LIMITED\n中國銀行：012 866 2028 1718　轉數快(FPS)：130341225\n匯豐銀行：004 521 363952 838　轉數快(FPS)：130739378");
  style(sheet, bankRow, 1, 7, { size: 10, valign: "top" });
  for (let row = bankRow; row < bankRow + 3; row += 1) sheet.getRow(row).height = 18;

  const termsRow = bankRow + 3;
  mergeRows(sheet, termsRow, 1, termsRow + 1, 7, "此工程單經客戶確認簽署後正式生效，表示客戶同意清楚明白價單所有維修項目內容不能減少。如客戶要求取消工程，所付之訂金將不獲退還。如需更改工程日期，請於工程前兩星期通知，否則公司將有機會收取客人港幣 $1,500 行政費用。完成工程後客戶須於 7 日內付清餘數。");
  style(sheet, termsRow, 1, 7, { size: 8.5, color: MUTED, valign: "top" });
  sheet.getRow(termsRow).height = 28;
  sheet.getRow(termsRow + 1).height = 28;

  merge(sheet, termsRow + 2, 1, 7, "公司蓋印：");
  style(sheet, termsRow + 2, 1, 7, { size: 11, wrap: false });
  sheet.getRow(termsRow + 2).height = 24;
  addStamp(sheet, stampId, termsRow + 2);
}

function addStamp(sheet: import("exceljs").Worksheet, stampId: number | null, row: number) {
  if (stampId === null) return;
  sheet.addImage(stampId, { tl: { col: 7, row }, ext: { width: 100, height: 98 } });
}

export async function exportLiveInvoiceExcel(invoice: InvoiceDetailData, options?: { title?: string; showCategories?: boolean; showPaymentPlan?: boolean; number?: string; filename?: string; contactPhone?: string; depositPayment?: { date: string; method: string } }) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "好幫手家居裝修設計有限公司";
  workbook.created = new Date();

  const logoId = await addImage(workbook, "/company-logo.png");
  const stampId = await addImage(workbook, "/company-stamp.png");
  const pages = splitInvoicePages(invoice.lines);

  pages.forEach((lines, pageIndex) => {
    const isFirst = pageIndex === 0;
    const isLast = pageIndex === pages.length - 1;
    const sheet = workbook.addWorksheet(pageIndex === 0 ? "Invoice" : `續頁${pageIndex > 1 ? ` ${pageIndex}` : ""}`);
    configureSheet(sheet);
    if (isFirst) {
      addHeader(sheet, invoice, logoId, options);
      addCustomer(sheet, invoice);
      addTableHeader(sheet);
    }
    const startRow = isFirst ? 10 : 3;
    const endRow = addItems(sheet, invoice, lines, startRow);

    if (isLast) {
      const noteRow = endRow + 1;
      if (invoice.notes?.trim()) {
        mergeRows(sheet, noteRow, 1, noteRow, 9, `備註：${invoice.notes.trim()}`);
        style(sheet, noteRow, 1, 9, { size: 11.5, color: INK, wrap: true });
        sheet.getRow(noteRow).height = 28;
      }
      const summaryRow = Math.max(isFirst ? 16 : 9, noteRow + (invoice.notes?.trim() ? 1 : 0));
      addSummary(sheet, invoice, summaryRow, true, stampId, options?.showPaymentPlan !== false, options?.depositPayment);
    } else {
      merge(sheet, endRow, 1, 7, "備註：尚有工程項目，請參閱下一頁。");
      style(sheet, endRow, 1, 7, { size: 8.5, color: MUTED });
      merge(sheet, endRow, 8, 9, "續下頁");
      style(sheet, endRow, 8, 9, { size: 10, bold: true, align: "center" });
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), options?.filename ?? documentFilename(options?.number ?? invoice.number, invoice.customer.address || invoice.customer.district || invoice.customer.name));
}
