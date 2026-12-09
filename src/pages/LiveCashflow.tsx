import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type CashflowData = {
  from: string; to: string; timezone: string;
  summary: {
    cashInCents: number; refundsOutCents: number; expensesOutCents: number; netCashCents: number;
    paymentsCount: number; refundsCount: number; expensesCount: number; receiptsIssuedCents: number;
  };
  byPeriod: Array<{ period: string; cashInCents: number; refundsOutCents: number; expensesOutCents: number; netCashCents: number }>;
  byCustody: Array<{ custody: string; cashInCents: number }>;
};

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date());
}
function monthStart() {
  return `${today().slice(0, 7)}-01`;
}

export function LiveCashflow() {
  const { accessToken } = useAuth();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [groupBy, setGroupBy] = useState<"month" | "day">("month");
  const [data, setData] = useState<CashflowData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    apiRequest<CashflowData>(`/reports/cashflow?from=${from}&to=${to}&groupBy=${groupBy}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取現金流。"));
  }, [accessToken, from, to, groupBy]);

  return (
    <>
      <PageHead title="現金收入" />
      {error ? <Empty title="未能讀取現金流" description={error} /> : !data ? <p className="muted">正在讀取現金流…</p> : (
        <>
          <div className="accounting-kpis five">
            <div className="accounting-kpi primary"><span>現金收入</span><strong>{money(data.summary.cashInCents / 100)}</strong><small>{data.summary.paymentsCount} 筆有效付款</small></div>
            <div className="accounting-kpi"><span>退款支出</span><strong>{money(data.summary.refundsOutCents / 100)}</strong><small>{data.summary.refundsCount} 筆退款</small></div>
            <div className="accounting-kpi"><span>公司支出</span><strong>{money(data.summary.expensesOutCents / 100)}</strong><small>{data.summary.expensesCount} 筆已付支出</small></div>
            <div className="accounting-kpi net"><span>淨現金</span><strong>{money(data.summary.netCashCents / 100)}</strong><small>收入 − 退款 − 公司支出</small></div>
            <div className="accounting-kpi"><span>已出收據（Memo）</span><strong>{money(data.summary.receiptsIssuedCents / 100)}</strong><small>不計入現金流</small></div>
          </div>
          <section className="list-panel business-order-panel">
            <div className="business-order-toolbar">
              <label className="business-order-field">由<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="business-order-field">至<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <label className="business-order-field">分組<select aria-label="現金流分組" value={groupBy} onChange={(e) => setGroupBy(e.target.value as "month" | "day")}><option value="month">按月</option><option value="day">按日</option></select></label>
            </div>
            <div className="table-scroll"><table className="report-table">
              <thead><tr><th>期間</th><th className="numeric">現金收入</th><th className="numeric">退款支出</th><th className="numeric">公司支出</th><th className="numeric">淨現金</th></tr></thead>
              <tbody>{data.byPeriod.length === 0 ? <tr><td colSpan={5}>此期間未有現金流。</td></tr> : data.byPeriod.map((row) => <tr key={row.period}><td>{row.period}</td><td className="numeric">{money(row.cashInCents / 100)}</td><td className="numeric">{money(row.refundsOutCents / 100)}</td><td className="numeric">{money(row.expensesOutCents / 100)}</td><td className="numeric"><strong>{money(row.netCashCents / 100)}</strong></td></tr>)}</tbody>
            </table></div>
          </section>
          <section className="list-panel accounting-jobs">
            <div className="accounting-section-head"><div><h2>按保管人</h2></div></div>
            <div className="table-scroll"><table className="report-table"><thead><tr><th>保管人</th><th className="numeric">現金收入</th></tr></thead><tbody>{data.byCustody.map((row) => <tr key={row.custody}><td>{row.custody === "sales" ? "Sales 保管" : "公司"}</td><td className="numeric">{money(row.cashInCents / 100)}</td></tr>)}</tbody></table></div>
          </section>
        </>
      )}
    </>
  );
}
