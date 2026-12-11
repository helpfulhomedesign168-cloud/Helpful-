import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { apiRequest, ApiError } from "../api/client";
import { useAuth } from "../auth";
import { Button, Empty } from "../components/ui";
import { money } from "../domain/types";
import { formatQuantity } from "../invoiceLayout";
import { exportMunicipalExcel } from "../exportMunicipalExcel";

type MunicipalDocument = {
  id: string;
  number: string;
  createdAt: string;
  customer: { name: string; phone: string; address: string | null; district: string | null };
  principal: { number: string } | null;
  invoice: { number: string; totalCents: number; grantApplicationNumber: string | null };
  lines: Array<{ id: string; name: string; description: string | null; position: string | null; quantity: string; unit: string; unitPriceCents: number; amountCents: number }>;
};

export function LiveMunicipalDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [order, setOrder] = useState<MunicipalDocument | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    apiRequest<MunicipalDocument>(`/municipal-orders/${id}`, accessToken)
      .then(setOrder)
      .catch((error) => setError(error instanceof ApiError ? error.message : "未能讀取報價單。"));
  }, [accessToken, id]);

  if (error) return <Empty title="未能讀取報價單" description={error} />;
  if (!order) return <p className="muted">正在讀取報價單…</p>;

  const totalCents = order.lines.reduce((sum, line) => sum + line.amountCents, 0);

  return (
    <div className="document-page quotation-page municipal-document-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(`/municipal-orders/${id}`)}><ArrowLeft size={20} /> 返回</Button>
        <span>報價單預覽</span>
        <div className="invoice-document-actions">
          <Button disabled={exporting} onClick={async () => {
            setExporting(true);
            try { await exportMunicipalExcel(order); } catch (error) { window.alert(error instanceof Error ? error.message : "匯出失敗。"); } finally { setExporting(false); }
          }}><Download size={18} /> {exporting ? "匯出中…" : "匯出 Excel"}</Button>
          <Button variant="primary" onClick={() => window.print()}><Printer size={20} /> 列印／另存 PDF</Button>
        </div>
      </div>
      <article className="document-sheet quotation-sheet municipal-sheet">
        <header className="quotation-head">
          <div className="quotation-brand"><img src="/company-logo.png" alt="好幫手家居裝修設計有限公司" /></div>
          <div className="quotation-contact">
            <span>九龍荔枝角長義街 2-4 號新昌工業大廈 2 樓 202A 室</span>
            <span>info@helpfulhomedesign.com.hk</span>
            <span>+852 6600 2878 · +852 3615 0180 · 3615 0198</span>
          </div>
        </header>
        <div className="quotation-title"><h1>報價單</h1><span>Quotation</span></div>
        <div className="quotation-meta-line">
          <div>No. <strong className="document-number">{order.number}</strong></div>
          <div>日期：<strong>{order.createdAt.slice(0, 10)}</strong></div>
        </div>
        <div className="quotation-customer-lines">
          <div><span>客戶姓名：</span><strong>{order.customer.name}</strong><span className="quotation-phone-label">聯絡電話：</span><strong>{order.customer.phone}</strong></div>
          <div><span>客戶地址：</span><strong>{order.customer.address || order.customer.district || "—"}</strong></div>
        </div>
        <table className="document-table municipal-document-table">
          <thead><tr><th>#</th><th>工程項目</th><th>說明</th><th className="numeric">數量</th><th className="numeric">單價</th><th className="numeric">金額</th></tr></thead>
          <tbody>
            {order.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{index + 1}</td>
                <td><strong>{line.name}</strong>{line.position ? <small>{line.position}</small> : null}</td>
                <td>{line.description || "—"}</td>
                <td className="numeric">{formatQuantity(line.quantity)} {line.unit}</td>
                <td className="numeric">{money(line.unitPriceCents / 100)}</td>
                <td className="numeric">{money(line.amountCents / 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="document-totals">
          <div className="total"><span>報價總額</span><strong>{money(totalCents / 100)}</strong></div>
        </div>
        <div className="document-terms">
          <h3>報價單用途</h3>
          <p>此報價單只作政府8萬資助申請用途，不是客戶真實成交單，亦不計入公司會計。</p>
          <p>報價單項目及金額可按政府申請要求調整；正單、Invoice及收款紀錄不受影響。</p>
        </div>
      </article>
    </div>
  );
}
