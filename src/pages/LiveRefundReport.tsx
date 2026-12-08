import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type RefundData = {
  from: string; to: string; timezone: string;
  summary: { count: number; refundAmountCents: number; deductionsCents: number };
  rows: Array<{ caseId: string; invoiceId: string; invoiceNumber: string; customerName: string | null; status: string; completedAt: string | null; createdAt: string; refundAmountCents: number; deductionsCents: number; bankName: string | null; transferReference: string | null; createdByName: string | null; completedByName: string | null }>;
};
function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()); }
export function LiveRefundReport() {
  const { accessToken } = useAuth();
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState<"completed" | "all">("completed");
  const [data, setData] = useState<RefundData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiRequest<RefundData>(`/reports/refunds?from=${from}&to=${to}&status=${status}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取退款報表。"));
  }, [accessToken, from, to, status]);
  return (
    <>
      <PageHead eyebrow="會計 · 退款" title="退款報表" actions={<div className="list-toolbar">
        <label>由 <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>至 <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <select aria-label="退款狀態" value={status} onChange={(e) => setStatus(e.target.value as "completed" | "all")}><option value="completed">已完成</option><option value="all">全部</option></select>
      </div>} />
      {error ? <Empty title="未能讀取退款報表" description={error} /> : !data ? <p className="muted">正在讀取退款報表…</p> : (
        <>
          <div className="accounting-kpis">
            <div className="accounting-kpi primary"><span>退款個案</span><strong>{data.summary.count}</strong><small>{data.from} 至 {data.to}</small></div>
            <div className="accounting-kpi"><span>退款金額</span><strong>{money(data.summary.refundAmountCents / 100)}</strong></div>
            <div className="accounting-kpi"><span>扣減</span><strong>{money(data.summary.deductionsCents / 100)}</strong><small>獨立披露，不自動淨額</small></div>
          </div>
          <section className="list-panel"><div className="table-scroll"><table>
            <thead><tr><th>個案</th><th>Invoice</th><th>客戶</th><th>狀態</th><th>完成日期</th><th className="numeric">退款</th><th className="numeric">扣減</th><th>銀行</th><th>轉賬參考</th></tr></thead>
            <tbody>{data.rows.length === 0 ? <tr><td colSpan={9}>此期間未有退款。</td></tr> : data.rows.map((row) => <tr key={row.caseId}>
              <td>{row.completedByName ?? row.createdByName ?? "—"}</td><td>{row.invoiceNumber}</td><td>{row.customerName ?? "—"}</td><td>{row.status}</td><td>{row.completedAt?.slice(0, 10) ?? "—"}</td><td className="numeric">{money(row.refundAmountCents / 100)}</td><td className="numeric">{money(row.deductionsCents / 100)}</td><td>{row.bankName ?? "—"}</td><td>{row.transferReference ?? "—"}</td>
            </tr>)}</tbody>
          </table></div></section>
        </>
      )}
    </>
  );
}
