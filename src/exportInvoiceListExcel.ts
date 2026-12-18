import { downloadBlob } from "./download";
import { documentMoney } from "./documentMoney";

export type InvoiceListExportRow = {
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  salesName: string;
  totalCents: number;
  validPaidCents: number;
  outstandingCents: number;
  percent: number;
  category: string;
  status: string;
};

export async function exportInvoiceListExcel(rows: InvoiceListExportRow[], from: string, to: string) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "好幫手家居裝修設計有限公司";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("單據列表", { views: [{ showGridLines: false }] });
  sheet.columns = [
    { width: 18 }, { width: 14 }, { width: 18 }, { width: 14 }, { width: 46 },
    { width: 14 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 12 }, { width: 16 }, { width: 18 },
  ];
  const header = ["Invoice單", "開單日期", "客戶", "電話", "地址", "Sales", "總額", "已核收款", "待收", "收款進度", "分類", "狀態"];
  const headerRow = sheet.addRow(header);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: "Microsoft JhengHei", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF172B4D" } };
    cell.alignment = { horizontal: "left", vertical: "middle" };
  });
  const thin = { style: "thin" as const, color: { argb: "FFD5DCE6" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  for (const row of rows) {
    const added = sheet.addRow([
      row.invoiceNumber,
      row.invoiceDate,
      row.customerName,
      row.customerPhone,
      row.customerAddress,
      row.salesName,
      documentMoney(row.totalCents / 100),
      documentMoney(row.validPaidCents / 100),
      documentMoney(row.outstandingCents / 100),
      `${row.percent}%`,
      row.category,
      row.status,
    ]);
    added.eachCell((cell, column) => {
      cell.font = { name: "Microsoft JhengHei", size: 10 };
      cell.border = border;
      cell.alignment = { vertical: "middle", horizontal: column >= 7 && column <= 10 ? "right" : "left", wrapText: column === 5 };
    });
  }
  if (rows.length > 0) {
    const total = rows.reduce((sum, row) => sum + row.totalCents, 0);
    const paid = rows.reduce((sum, row) => sum + row.validPaidCents, 0);
    const outstanding = rows.reduce((sum, row) => sum + row.outstandingCents, 0);
    const totalRow = sheet.addRow(["合計", "", "", "", "", "", documentMoney(total / 100), documentMoney(paid / 100), documentMoney(outstanding / 100), "", "", ""]);
    totalRow.eachCell((cell, column) => {
      cell.font = { name: "Microsoft JhengHei", size: 10, bold: true };
      cell.border = border;
      cell.alignment = { vertical: "middle", horizontal: column >= 7 && column <= 9 ? "right" : "left" };
    });
  }
  sheet.views = [{ state: "frozen", ySplit: 1, showGridLines: false }];
  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `單據列表_${from}_至_${to}.xlsx`,
  );
}
