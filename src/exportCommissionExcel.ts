import { downloadBlob } from "./download";
import { documentMoney } from "./documentMoney";

export type CommissionExportRole = {
  beneficiaryName: string;
  rate: number;
  commissionCents: number;
};

export type CommissionExportInvoice = {
  invoiceNumber: string;
  createdAt: string;
  customerName: string;
  orderNumber: string | null;
  team: string | null;
  totalCents: number;
  sales?: CommissionExportRole;
  supervisor?: CommissionExportRole;
  head?: CommissionExportRole;
  commissionCents: number;
};

const cellMoney = (value: number) => documentMoney(value / 100);
const roleText = (role?: CommissionExportRole) =>
  role ? `${Math.round(role.rate * 100)}% · ${cellMoney(role.commissionCents)}` : "—";

export async function exportCommissionExcel(
  rows: CommissionExportInvoice[],
  meta: { month: string; basis: string; salesFilter: string; teamFilter: string },
) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "好幫手家居裝修設計有限公司";
  const sheet = workbook.addWorksheet("佣金明細", { views: [{ showGridLines: false }] });
  const thin = { style: "thin" as const, color: { argb: "FFB8C0CC" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  sheet.columns = [
    { width: 16 }, { width: 14 }, { width: 18 }, { width: 9 }, { width: 16 },
    { width: 22 }, { width: 22 }, { width: 22 }, { width: 16 },
  ];
  sheet.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.3, header: 0.1, footer: 0.1 } };

  sheet.mergeCells("A1:I1");
  sheet.getCell("A1").value = "佣金明細";
  sheet.getCell("A1").font = { name: "Microsoft JhengHei", size: 18, bold: true };
  sheet.mergeCells("A2:I2");
  sheet.getCell("A2").value = `${meta.month} · ${meta.basis === "invoice" ? "Invoice（Accrual）" : "Collected（Cash）"} · Sales：${meta.salesFilter} · Team：${meta.teamFilter}`;
  sheet.getCell("A2").font = { name: "Microsoft JhengHei", size: 10, color: { argb: "FF667085" } };

  const headers = ["Invoice", "開單日", "工程單號", "Team", "成交額", "Sale 比例／佣金", "Supervisor 比例／佣金", "Head 比例／佣金", "合計"];
  headers.forEach((value, index) => {
    const cell = sheet.getCell(4, index + 1);
    cell.value = value;
    cell.font = { name: "Microsoft JhengHei", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D3557" } };
    cell.border = border;
    cell.alignment = { horizontal: index >= 4 ? "right" : "left", vertical: "middle" };
  });
  sheet.getRow(4).height = 24;

  let row = 5;
  for (const item of rows) {
    const values = [
      item.invoiceNumber,
      item.createdAt.slice(0, 10),
      item.orderNumber || "未出工程單",
      item.team || "—",
      cellMoney(item.totalCents),
      roleText(item.sales),
      roleText(item.supervisor),
      roleText(item.head),
      cellMoney(item.commissionCents),
    ];
    values.forEach((value, index) => {
      const cell = sheet.getCell(row, index + 1);
      cell.value = value;
      cell.font = { name: "Microsoft JhengHei", size: 9 };
      cell.border = border;
      cell.alignment = { vertical: "middle", horizontal: index >= 4 ? "right" : "left", wrapText: index >= 5 };
    });
    sheet.getRow(row).height = 26;
    row += 1;
  }
  const total = rows.reduce((sum, item) => sum + item.commissionCents, 0);
  sheet.mergeCells(row, 1, row, 8);
  sheet.getCell(row, 1).value = "佣金合計";
  sheet.getCell(row, 1).font = { name: "Microsoft JhengHei", size: 11, bold: true };
  sheet.getCell(row, 1).alignment = { horizontal: "right" };
  sheet.getCell(row, 9).value = cellMoney(total);
  sheet.getCell(row, 9).font = { name: "Arial", size: 11, bold: true };
  sheet.getCell(row, 9).alignment = { horizontal: "right" };

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `佣金明細_${meta.month}.xlsx`);
}
