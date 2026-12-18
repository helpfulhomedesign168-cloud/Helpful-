import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, ApiError, type ApiPayment, type InvoiceDetailData } from "../api/client";
import { Button, Empty } from "../components/ui";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import { documentFilename } from "../documentFilename";
import { depositPaymentFromPayments, invoiceDocumentFromLive } from "../invoiceLayout";
import { InvoiceExcelPreview } from "../components/InvoiceExcelPreview";

export function LiveInvoiceDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [payments, setPayments] = useState<ApiPayment[]>([]);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  React.useEffect(() => {
    Promise.all([
      apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken),
      apiRequest<ApiPayment[]>(`/invoices/${id}/payments`, accessToken).catch(() => []),
    ])
      .then(([detail, rows]) => { setInvoice(detail); setPayments(rows); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取發票。"));
  }, [accessToken, id]);

  if (error) return <Empty title="未能讀取發票" description={error} />;
  if (!invoice) return <p className="muted">正在讀取發票…</p>;
  function printInvoice() {
    const previousTitle = document.title;
    const filenameBase = documentFilename(
      invoice!.number,
      invoice!.customer.address || invoice!.customer.district || invoice!.customer.name,
      invoice!.customer.district,
      invoice!.customer.name,
    ).replace(/\.xlsx$/, "");
    document.title = filenameBase;
    const restoreTitle = () => {
      document.title = previousTitle;
      window.removeEventListener("afterprint", restoreTitle);
    };
    window.addEventListener("afterprint", restoreTitle);
    window.setTimeout(restoreTitle, 2000);
    window.print();
  }
  return (
    <div className="document-page quotation-page invoice-excel-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(-1)}><ArrowLeft size={20} /> 返回</Button>
        <span>Invoice 預覽</span>
        <div className="invoice-document-actions">
          <Button disabled={exporting} onClick={async () => { setExporting(true); try { await exportLiveInvoiceExcel(invoice, { depositPayment: depositPaymentFromPayments(payments) }); } catch (error) { window.alert(error instanceof Error ? error.message : "Excel 匯出失敗。"); } finally { setExporting(false); } }}>
            <Download size={18} /> {exporting ? "匯出中…" : "匯出 Excel"}
          </Button>
          <Button variant="primary" onClick={printInvoice}><Printer size={20} /> 列印／另存 PDF</Button>
        </div>
      </div>
      <InvoiceExcelPreview data={invoiceDocumentFromLive(invoice, payments)} />
    </div>
  );
}
