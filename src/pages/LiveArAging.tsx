import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type ArRow = { id: string; number: string; status: string; customerName: string; invoiceDate: string; totalCents: number; validPaidCents: number; outstandingCents: number; ageDays: number; bucket: string };
type ArData = { asOf: string; timezone: string; basedOn: string; totalOutstandingCents: number; buckets: Array<{ key: string; label: string; count: number; outstandingCents: number }>; rows: ArRow[] };
function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()); }

export function LiveArAging() {
  const { accessToken } = useAuth();
  const [asOf, setAsOf] = useState(today);
  const [data, setData] = useState<ArData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiRequest<ArData>(`/reports/ar-aging?asOf=${asOf}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取 AR aging。"));
  }, [accessToken, asOf]);
  return (
    <>
      <PageHead eyebrow="會計 · 應收" title="AR Aging" description="只計仍然 open 的 Invoice；age 以 Invoice 日期計算，未有 due date。" />
      {error ? <Empty title="未能讀取 AR Aging" description={error} /> : !data ? <p className="muted">正在讀取 AR Aging…</p> : (
        <>
          <div className="business-order-summary four">
            {data.buckets.map((bucket) => <div key={bucket.key}><span>{bucket.label}</span><strong>{money(bucket.outstandingCents / 100)}</strong><small>{bucket.count} 張 Invoice</small></div>)}
          </div>
          <div className="list-panel business-order-panel">
            <div className="business-order-toolbar">
              <label className="business-order-field">As of<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
              <div className="business-order-count">總應收 {money(data.totalOutstandingCents / 100)} · {data.timezone}</div>
            </div>
            {data.rows.length === 0 ? <Empty title="沒有未收 Invoice" /> : <div className="table-scroll"><table className="report-table">
              <thead><tr><th>客戶</th><th>Invoice</th><th>Invoice 日期</th><th className="numeric">總額</th><th className="numeric">已收</th><th className="numeric">未收</th><th className="numeric">Age</th><th>Bucket</th></tr></thead>
              <tbody>{data.rows.map((row) => <tr key={row.id}>
                <td>{row.customerName}</td><td>{row.number}</td><td>{row.invoiceDate}</td><td className="numeric">{money(row.totalCents / 100)}</td><td className="numeric">{money(row.validPaidCents / 100)}</td><td className="numeric"><strong>{money(row.outstandingCents / 100)}</strong></td><td className="numeric">{row.ageDays} 日</td><td>{row.bucket}</td>
              </tr>)}</tbody>
            </table></div>}
          </div>
        </>
      )}
    </>
  );
}
