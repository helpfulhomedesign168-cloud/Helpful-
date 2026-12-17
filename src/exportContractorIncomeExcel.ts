import { downloadBlob } from "./download";
import { documentMoney } from "./documentMoney";

export type ContractorIncomeExportMonth = {
  monthLabel: string;
  orderCount: number;
  assignmentCount: number;
  incomeCents: number;
};

export type ContractorIncomeExportRow = {
  date: string;
  time: string;
  workOrderNumber: string;
  customerName: string;
  itemName: string;
  incomeCents: number;
};

export async function exportContractorIncomeExcel(
  contractorName: string,
  monthLabel: string,
  months: ContractorIncomeExportMonth[],
  rows: ContractorIncomeExportRow[],
) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "好幫手家居裝修設計有限公司";
  workbook.created = new Date();
  const thin = { style: "thin" as const, color: { argb: "FFB8C0CC" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const styleHeader = (sheet: import("exceljs").Worksheet, count: number) => {
    sheet.views = [{ showGridLines: false }];
    sheet.getRow(1).eachCell((cell, column) => {
      if (column > count) return;
      cell.font = { name: "Microsoft JhengHei", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D3557" } };
      cell.border = border;
      cell.alignment = { horizontal: column === 1 ? "left" : "right", vertical: "middle" };
    });
    sheet.getRow(1).height = 24;
  };

  const monthly = workbook.addWorksheet("每月總收入");
  monthly.columns = [{ width: 16 }, { width: 12 }, { width: 12 }, { width: 18 }];
  monthly.addRow(["月份", "工程單數", "施工項目數", "總收入"]);
  for (const item of months) monthly.addRow([item.monthLabel, item.orderCount, item.assignmentCount, documentMoney(item.incomeCents / 100)]);
  const monthTotalCents = months.reduce((sum, item) => sum + item.incomeCents, 0);
  monthly.addRow(["合計", "", "", documentMoney(monthTotalCents / 100)]);
  styleHeader(monthly, 4);
  for (let row = 2; row <= monthly.rowCount; row += 1) {
    for (let column = 1; column <= 4; column += 1) {
      const cell = monthly.getCell(row, column);
      cell.font = { name: "Microsoft JhengHei", size: 10, bold: row === monthly.rowCount };
      cell.border = border;
      cell.alignment = { horizontal: column === 1 ? "left" : "right", vertical: "middle" };
    }
  }

  const detail = workbook.addWorksheet("工程明細");
  detail.columns = [{ width: 14 }, { width: 10 }, { width: 16 }, { width: 18 }, { width: 52 }, { width: 16 }];
  detail.addRow(["日期", "時間", "工程單", "客戶", "施工項目", "進帳"]);
  for (const row of rows) detail.addRow([row.date, row.time, row.workOrderNumber, row.customerName, row.itemName, documentMoney(row.incomeCents / 100)]);
  const detailTotalCents = rows.reduce((sum, row) => sum + row.incomeCents, 0);
  detail.addRow([`${monthLabel}合計`, "", "", "", "", documentMoney(detailTotalCents / 100)]);
  styleHeader(detail, 6);
  for (let row = 2; row <= detail.rowCount; row += 1) {
    for (let column = 1; column <= 6; column += 1) {
      const cell = detail.getCell(row, column);
      cell.font = { name: "Microsoft JhengHei", size: 10, bold: row === detail.rowCount };
      cell.border = border;
      cell.alignment = { horizontal: column === 6 ? "right" : "left", vertical: "middle", wrapText: column === 5 };
    }
  }
  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `師傅進帳_${contractorName}_${monthLabel}.xlsx`,
  );
}
