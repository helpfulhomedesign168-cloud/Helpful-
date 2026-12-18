import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { apiRequest, ApiError, type ApiPayment } from "../api/client";
import { useAuth } from "../auth";
import { Button, Empty } from "../components/ui";
import { InvoiceExcelPreview } from "../components/InvoiceExcelPreview";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import { depositPaymentFromPayments } from "../invoiceLayout";
import { documentFilename } from "../documentFilename";
import { municipalDocumentData, municipalExportInvoice, type MunicipalDocumentOrder } from "../municipalDocument";

export function LiveMunicipalDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [order, setOrder] = useState<MunicipalDocumentOrder | null>(null);
  const [payments, setPayments] = useState<ApiPayment[]>([]);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    apiRequest<MunicipalDocumentOrder>(`/municipal-orders/${id}`, accessToken)
      .then(async (data) => {
        setOrder(data);
        const rows = await apiRequest<ApiPayment[]>(`/invoices/${data.invoice.id}/payments`, accessToken).catch(() => []);
        setPayments(rows);
      })
      .catch((error) => setError(error instanceof ApiError ? error.message : "未能讀取報價單。"));
  }, [accessToken, id]);

  if (error) return <Empty title="未能讀取報價單" description={error} />;
  if (!order) return <p className="muted">正在讀取報價單…</p>;

  return (
    <div className="document-page quotation-page invoice-excel-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(`/municipal-orders/${id}`)}><ArrowLeft size={20} /> 返回</Button>
        <span>報價單預覽</span>
        <div className="invoice-document-actions">
          <Button disabled={exporting} onClick={async () => {
            setExporting(true);
            try {
              await exportLiveInvoiceExcel(municipalExportInvoice(order), {
                title: "Quotation",
                showCategories: false,
                showPaymentPlan: false,
                number: order.number,
                filename: documentFilename(order.number, order.customerAddress || order.customerDistrict, order.customerDistrict),
                contactPhone: "+852 6111 5338",
                depositPayment: depositPaymentFromPayments(payments),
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
        data={{ ...municipalDocumentData(order), depositPayment: depositPaymentFromPayments(payments) }}
        title="Quotation"
        showCategories={false}
        showPaymentPlan={false}
        contactPhone="+852 6111 5338"
      />
    </div>
  );
}
