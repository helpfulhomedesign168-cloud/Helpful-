import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type CommissionRow = { invoiceId: string; invoiceNumber: string; salesName: string | null; supervisorName: string | null; headName: string | null; beneficiaryName: string; role: string; rate: number; baseCents: number; commissionCents: number; reversalCents: number; netCommissionCents: number };
type CommissionData = { month: string; basis: "invoice" | "collected"; timezone: string; summary: { commissionCents: number; reversalCents: number; netCommissionCents: number; rowCount: number }; rows: CommissionRow[]; dataQualityWarning?: string };
const ROLE_LABELS: Record<string, string> = { sales: "Sales", supervisor: "Supervisor", head: "Head" };
function monthNow() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()).slice(0, 7); }

export function LiveCommissions() {
  const { accessToken } = useAuth();
  const [month, setMonth] = useState(monthNow);
  const [basis, setBasis] = useState<"invoice" | "collected">("invoice");
  const [data, setData] = useState<CommissionData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiRequest<CommissionData>(`/reports/commissions?month=${month}&basis=${basis}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取佣金報表。"));
  }, [accessToken, month, basis]);
  return (
    <>
      <PageHead eyebrow="會計 · 佣金" title="佣金報表" description="Calculated / Accrued，不是已支付；退款 reversal 會從佣金扣減。" />
      {error ? <Empty title="未能讀取佣金報表" description={error} /> : !data ? <p className="muted">正在讀取佣金報表…</p> : (
        <>
          <div className="accounting-kpis three">
            <div className="accounting-kpi primary"><span>應計佣金</span><strong>{money(data.summary.commissionCents / 100)}</strong><small>{data.summary.rowCount} 個受益人項目</small></div>
            <div className="accounting-kpi"><span>退款 Reversal</span><strong>{money(data.summary.reversalCents / 100)}</strong><small>從 completed refund 扣回</small></div>
            <div className="accounting-kpi net"><span>Net Commission</span><strong>{money(data.summary.netCommissionCents / 100)}</strong><small>Calculated / Accrued</small></div>
          </div>
          <div className="list-panel business-order-panel">
            <div className="business-order-toolbar">
              <label className="business-order-field">月份<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
              <label className="business-order-field">基準<select value={basis} onChange={(e) => setBasis(e.target.value as "invoice" | "collected")}><option value="invoice">Invoice（Accrual）</option><option value="collected">Collected（Cash）</option></select></label>
            </div>
            {data.dataQualityWarning && <p className="form-error">{data.dataQualityWarning}</p>}
            {data.rows.length === 0 ? <Empty title="本月未有佣金" /> : <div className="table-scroll"><table className="report-table">
              <thead><tr><th>Invoice</th><th>受益人</th><th>角色</th><th className="numeric">Base</th><th className="numeric">Rate</th><th className="numeric">Commission</th><th className="numeric">Reversal</th><th className="numeric">Net</th></tr></thead>
              <tbody>{data.rows.map((row, index) => <tr key={`${row.invoiceId}-${row.role}-${index}`}>
                <td>{row.invoiceNumber}</td><td>{row.beneficiaryName}</td><td>{ROLE_LABELS[row.role] ?? row.role}</td><td className="numeric">{money(row.baseCents / 100)}</td><td className="numeric">{(row.rate * 100).toFixed(1)}%</td><td className="numeric">{money(row.commissionCents / 100)}</td><td className="numeric">{money(row.reversalCents / 100)}</td><td className="numeric"><strong>{money(row.netCommissionCents / 100)}</strong></td>
              </tr>)}</tbody>
            </table></div>}
          </div>
        </>
      )}
    </>
  );
}
