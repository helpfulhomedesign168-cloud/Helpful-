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
  const sheet = workbook.addWorksheet("師傅進帳", {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.1, footer: 0.1 } },
  });
  sheet.columns = [{ width: 18 }, { width: 14 }, { width: 16 }, { width: 20 }, { width: 52 }, { width: 18 }];
  const thin = { style: "thin" as const, color: { argb: "FFB8C0CC" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  const sectionTitle = (value: string) => {
    const row = sheet.addRow([value]);
    sheet.mergeCells(row.number, 1, row.number, 6);
    row.getCell(1).font = { name: "Microsoft JhengHei", size: 13, bold: true };
    row.height = 24;
    sheet.addRow([]);
  };
  const headerRow = (values: string[]) => {
    const row = sheet.addRow(values);
    row.eachCell((cell, column) => {
      if (column > values.length) return;
      cell.font = { name: "Microsoft JhengHei", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D3557" } };
      cell.border = border;
      cell.alignment = { horizontal: column === 1 ? "left" : "right", vertical: "middle" };
    });
    row.height = 24;
    return row;
  };
  const dataRow = (values: Array<string | number>, columns: number, bold = false) => {
    const row = sheet.addRow(values);
    for (let column = 1; column <= columns; column += 1) {
      const cell = row.getCell(column);
      cell.font = { name: "Microsoft JhengHei", size: 10, bold };
      cell.border = border;
      cell.alignment = { horizontal: column === 4 && columns === 4 ? "right" : column === columns ? "right" : "left", vertical: "middle", wrapText: columns === 6 && column === 5 };
    }
    return row;
  };

  sectionTitle("每月總收入");
  headerRow(["月份", "工程單數", "施工項目數", "總收入"]);
  for (const item of months) dataRow([item.monthLabel, item.orderCount, item.assignmentCount, documentMoney(item.incomeCents / 100)], 4);
  dataRow(["合計", "", "", documentMoney(months.reduce((sum, item) => sum + item.incomeCents, 0) / 100)], 4, true);
  sheet.addRow([]);
  sectionTitle(`工程明細（${monthLabel}）`);
  headerRow(["日期", "時間", "工程單", "客戶", "施工項目", "進帳"]);
  for (const item of rows) dataRow([item.date, item.time, item.workOrderNumber, item.customerName, item.itemName, documentMoney(item.incomeCents / 100)], 6);
  dataRow(["合計", "", "", "", "", documentMoney(rows.reduce((sum, item) => sum + item.incomeCents, 0) / 100)], 6, true);

  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `師傅進帳_${contractorName}_${monthLabel}.xlsx`,
  );
}
