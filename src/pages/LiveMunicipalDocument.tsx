import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { apiRequest, ApiError, type InvoiceDetailData } from "../api/client";
import { useAuth } from "../auth";
import { Button, Empty } from "../components/ui";
import { InvoiceExcelPreview } from "../components/InvoiceExcelPreview";
import { invoiceDocumentFromLive } from "../invoiceLayout";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";

type MunicipalDocument = {
  id: string;
  number: string;
  createdAt: string;
  invoice: { id: string; number: string };
};

export function LiveMunicipalDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [order, setOrder] = useState<MunicipalDocument | null>(null);
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    apiRequest<MunicipalDocument>(`/municipal-orders/${id}`, accessToken)
      .then(setOrder)
      .catch((error) => setError(error instanceof ApiError ? error.message : "未能讀取報價單。"));
  }, [accessToken, id]);

  useEffect(() => {
    if (!order?.invoice.id) return;
    apiRequest<InvoiceDetailData>(`/invoices/${order.invoice.id}`, accessToken)
      .then(setInvoice)
      .catch((error) => setError(error instanceof ApiError ? error.message : "未能讀取 Invoice 資料。"));
  }, [accessToken, order?.invoice.id]);

  if (error) return <Empty title="未能讀取報價單" description={error} />;
  if (!order || !invoice) return <p className="muted">正在讀取報價單…</p>;

  return (
    <div className="document-page quotation-page invoice-excel-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(`/municipal-orders/${id}`)}><ArrowLeft size={20} /> 返回</Button>
        <span>報價單預覽</span>
        <div className="invoice-document-actions">
          <Button disabled={exporting} onClick={async () => {
            setExporting(true);
            try {
              await exportLiveInvoiceExcel(invoice, {
                title: "Quotation",
                showCategories: false,
                showPaymentPlan: false,
                number: order.number,
                filenamePrefix: "好幫手_報價單",
              });
            } catch (error) {
              window.alert(error instanceof Error ? error.message : "匯出失敗。");
            } finally {
              setExporting(false);
            }
          }}><Download size={18} /> {exporting ? "匯出中…" : "匯出 Excel"}</Button>
          <Button variant="primary" onClick={() => window.print()}><Printer size={20} /> 列印／另存 PDF</Button>
        </div>
      </div>
      <InvoiceExcelPreview
        data={{ ...invoiceDocumentFromLive(invoice), number: order.number }}
        title="Quotation"
        showCategories={false}
        showPaymentPlan={false}
      />
    </div>
  );
}
