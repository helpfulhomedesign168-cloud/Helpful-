import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type RefundData = {
  from: string; to: string; timezone: string;
  summary: { count: number; refundAmountCents: number; deductionsCents: number; completedCount: number; completedRefundAmountCents: number; pendingCount: number; pendingRefundAmountCents: number };
  rows: Array<{ caseId: string; invoiceId: string; invoiceNumber: string; customerName: string | null; status: string; completedAt: string | null; createdAt: string; refundAmountCents: number; deductionsCents: number; bankName: string | null; transferReference: string | null; createdByName: string | null; completedByName: string | null }>;
};
function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()); }
const STATUS_LABELS: Record<string, string> = { pending: "待處理", awaiting_credit_note: "待 Credit Note", awaiting_transfer: "待退款", completed: "已完成" };

export function LiveRefundReport() {
  const { accessToken } = useAuth();
  const navigate = useNavigate();
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState<"completed" | "all">("all");
  const [data, setData] = useState<RefundData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiRequest<RefundData>(`/reports/refunds?from=${from}&to=${to}&status=${status}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取退款報表。"));
  }, [accessToken, from, to, status]);
  return (
    <>
      <PageHead eyebrow="會計 · 退款" title="退款報表" description="預設顯示全部退款，包括待處理個案；可切換只看已完成。" />
      <div className="accounting-kpis">
        <div className="accounting-kpi primary"><span>退款個案</span><strong>{data?.summary.count ?? 0}</strong><small>{data ? `${data.from} 至 ${data.to}` : "正在讀取…"}</small></div>
        <div className="accounting-kpi"><span>已完成退款</span><strong>{money((data?.summary.completedRefundAmountCents ?? 0) / 100)}</strong><small>{data?.summary.completedCount ?? 0} 個完成個案</small></div>
        <div className="accounting-kpi"><span>待處理退款</span><strong>{money((data?.summary.pendingRefundAmountCents ?? 0) / 100)}</strong><small>{data?.summary.pendingCount ?? 0} 個待處理個案</small></div>
        <div className="accounting-kpi"><span>扣減</span><strong>{money((data?.summary.deductionsCents ?? 0) / 100)}</strong><small>獨立披露，不自動淨額</small></div>
      </div>
      <div className="list-panel business-order-panel">
        <div className="business-order-toolbar">
          <label className="business-order-field">由<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="business-order-field">至<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="business-order-field">狀態<select aria-label="退款狀態" value={status} onChange={(e) => setStatus(e.target.value as "completed" | "all")}><option value="all">全部</option><option value="completed">已完成</option></select></label>
        </div>
        {error ? <Empty title="未能讀取退款報表" description={error} /> : !data ? <p className="muted">正在讀取退款報表…</p> : (
          <div className="table-scroll"><table className="report-table">
            <thead><tr><th>處理人</th><th>Invoice</th><th>客戶</th><th>狀態</th><th>完成日期</th><th className="numeric">退款</th><th className="numeric">扣減</th><th>銀行</th><th>轉賬參考</th></tr></thead>
            <tbody>{data.rows.length === 0 ? <tr><td colSpan={9}>此期間未有退款。</td></tr> : data.rows.map((row) => <tr
              key={row.caseId}
              className="invoice-clickable-row"
              role="button"
              tabIndex={0}
              aria-label={`查看退款個案 ${row.invoiceNumber}`}
              onClick={() => navigate(`/cancellation-cases/${row.caseId}`)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  navigate(`/cancellation-cases/${row.caseId}`);
                }
              }}
            >
              <td>{row.completedByName ?? row.createdByName ?? "—"}</td><td>{row.invoiceNumber}</td><td>{row.customerName ?? "—"}</td><td>{STATUS_LABELS[row.status] ?? row.status}</td><td>{row.completedAt?.slice(0, 10) ?? "—"}</td><td className="numeric">{money(row.refundAmountCents / 100)}</td><td className="numeric">{money(row.deductionsCents / 100)}</td><td>{row.bankName ?? "—"}</td><td>{row.transferReference ?? "—"}</td>
            </tr>)}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
