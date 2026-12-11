import { downloadBlob } from "./download";
import { formatQuantity } from "./invoiceLayout";

export type MunicipalExportLine = {
  name: string;
  description?: string | null;
  position?: string | null;
  quantity: string | number;
  unit: string;
  unitPriceCents: number;
  amountCents: number;
};

export type MunicipalExportData = {
  number: string;
  createdAt: string;
  customer: { name: string; phone: string; address?: string | null; district?: string | null };
  principal?: { number: string } | null;
  lines: MunicipalExportLine[];
};

export async function exportMunicipalExcel(order: MunicipalExportData) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "好幫手家居裝修設計有限公司";
  const sheet = workbook.addWorksheet("報價單", { views: [{ showGridLines: false }] });
  const money = 'HK$#,##0.00';
  const thin = { style: "thin" as const, color: { argb: "FFB8C0CC" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  sheet.columns = [{ width: 6 }, { width: 34 }, { width: 28 }, { width: 12 }, { width: 10 }, { width: 14 }, { width: 14 }];
  sheet.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 } };

  sheet.mergeCells("A1:G1");
  sheet.getCell("A1").value = "好幫手家居裝修設計有限公司";
  sheet.getCell("A1").font = { name: "Microsoft JhengHei", size: 14, bold: true };
  sheet.mergeCells("A2:G2");
  sheet.getCell("A2").value = "報價單 / Quotation";
  sheet.getCell("A2").font = { name: "Microsoft JhengHei", size: 20, bold: true };
  sheet.getCell("A2").alignment = { horizontal: "center" };
  sheet.mergeCells("A3:D3");
  sheet.getCell("A3").value = order.number;
  sheet.getCell("A3").font = { name: "Arial", size: 14, bold: true, color: { argb: "FFC00000" } };
  sheet.mergeCells("E3:G3");
  sheet.getCell("E3").value = `日期：${order.createdAt.slice(0, 10)}`;
  sheet.getCell("E3").alignment = { horizontal: "right" };
  sheet.mergeCells("A5:G5");
  sheet.getCell("A5").value = `客戶：${order.customer.name}    電話：${order.customer.phone}`;
  sheet.mergeCells("A6:G6");
  sheet.getCell("A6").value = `地址：${order.customer.address || order.customer.district || "—"}`;
  for (const row of [5, 6]) sheet.getRow(row).height = 22;

  const header = 8;
  ["#", "工程項目", "說明", "位置", "數量", "單價", "金額"].forEach((value, index) => {
    const cell = sheet.getCell(header, index + 1);
    cell.value = value;
    cell.font = { name: "Microsoft JhengHei", size: 11, bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9DDE3" } };
    cell.border = border;
    cell.alignment = { horizontal: "center" };
  });
  let row = header + 1;
  order.lines.forEach((line, index) => {
    const values = [index + 1, line.name, line.description || "", line.position || "", `${formatQuantity(line.quantity)} ${line.unit}`, line.unitPriceCents / 100, line.amountCents / 100];
    values.forEach((value, column) => {
      const cell = sheet.getCell(row, column + 1);
      cell.value = value;
      cell.font = { name: "Microsoft JhengHei", size: 10 };
      cell.border = border;
      cell.alignment = { vertical: "top", wrapText: column === 1 || column === 2, horizontal: column >= 4 ? "right" : "left" };
      if (column === 5 || column === 6) cell.numFmt = money;
    });
    row += 1;
  });
  const totalCents = order.lines.reduce((sum, line) => sum + line.amountCents, 0);
  row += 1;
  sheet.mergeCells(row, 1, row, 6);
  sheet.getCell(row, 1).value = "報價總額";
  sheet.getCell(row, 1).font = { name: "Microsoft JhengHei", size: 12, bold: true };
  sheet.getCell(row, 1).alignment = { horizontal: "right" };
  sheet.getCell(row, 7).value = totalCents / 100;
  sheet.getCell(row, 7).numFmt = money;
  sheet.getCell(row, 7).font = { name: "Arial", size: 13, bold: true };
  row += 2;
  sheet.mergeCells(row, 1, row + 2, 7);
  sheet.getCell(row, 1).value = "此報價單只作政府8萬資助申請用途，不作正式會計。\n項目及金額可按政府申請要求調整；正單、Invoice及收款紀錄不受影響。";
  sheet.getCell(row, 1).alignment = { wrapText: true, vertical: "top" };
  sheet.getCell(row, 1).font = { name: "Microsoft JhengHei", size: 9, color: { argb: "FF6B7280" } };

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `好幫手_報價單_${order.number}.xlsx`);
}
