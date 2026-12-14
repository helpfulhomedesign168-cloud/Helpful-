import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Empty, PageHead, Pagination, Search, usePagination } from "../components/ui";
import { money } from "../domain/types";

type AccountingData = {
  month: string;
  turnoverCents: number; refundedCents: number; netTurnoverCents: number;
  collectedCents: number; netCollectedCents: number; outstandingCents: number;
  expensesCents: number; overheadAccrualCents: number; cashExpensesCents: number; accruedTotalExpensesCents: number; plBasis: "accrual";
  grossProfitCents: number; commissionsCents: number; commissionReversalsCents: number; netCommissionsCents: number;
  accrualNetProfitCents: number; cashNetProfitCents: number; netProfitCents: number;
  dataQualityWarnings?: string[];
  jobCount: number; completedJobs: number;
  jobs: Array<{ invoiceId: string; invoiceNumber: string; orderNumber: string | null; customerName: string; salesName: string; category: string; createdAt: string; team: string | null; discountRate: number; salesRate: number; supervisorRate: number; headRate: number; revenueCents: number; refundedCents: number; netRevenueCents: number; collectedCents: number; netCollectedCents: number; outstandingCents: number; expensesCents: number; grossProfitCents: number; margin: number; commissionCents: number; commissionReversalCents: number; netCommissionCents: number; salesCommissionCents: number; supervisorCommissionCents: number; headCommissionCents: number; completed: boolean }>;
  sales: Array<{ name: string; jobCount: number; revenueCents: number; collectedCents: number; salesCommissionCents: number; supervisorCommissionCents: number; headCommissionCents: number; commissionCents: number; netCommissionCents: number; missingTeamCount: number }>;
  months: Array<{ month: string; turnoverCents: number; refundedCents: number; netRevenueCents: number; expensesCents: number; grossProfitCents: number }>;
};

export function LiveAccountingDashboard() {
  const { accessToken } = useAuth();
  const navigate = useNavigate();
  const [month, setMonth] = useState(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()).slice(0, 7));
  const [data, setData] = useState<AccountingData | null>(null);
  const [error, setError] = useState("");
  const [trendView, setTrendView] = useState<"list" | "chart">("list");
  const [selectedSales, setSelectedSales] = useState<string | null>(null);
  const [salesExporting, setSalesExporting] = useState(false);
  const jobsPager = usePagination(data?.jobs ?? [], month, 5);

  useEffect(() => {
    setError("");
    apiRequest<AccountingData>(`/reports/accounting?month=${month}`, accessToken)
      .then((next) => { setData(next); setError(""); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取會計數據。"));
  }, [accessToken, month]);

  if (error) {
    return (
      <>
        <PageHead title="儀表板" actions={<label className="month-picker"><span>統計月份</span><input type="month" aria-label="統計月份" value={month} onChange={(event) => setMonth(event.target.value)} /></label>} />
        <div className="list-panel"><Empty title="未能讀取會計數據" description={error} /></div>
      </>
    );
  }
  if (!data) return <p className="muted">正在讀取會計數據…</p>;

  async function exportSalesBreakdown() {
    if (!data || !selectedSales) return;
    setSalesExporting(true);
    try {
      const { exportSalesCommissionExcel } = await import("../exportSalesCommissionExcel");
      await exportSalesCommissionExcel(
        selectedSales,
        month,
        data.jobs
          .filter((job) => (job.salesName?.trim() || "未指定 Sales") === selectedSales)
          .map((job) => ({
            invoiceNumber: job.invoiceNumber,
            createdAt: job.createdAt,
            orderNumber: job.orderNumber,
            team: job.team,
            revenueCents: job.revenueCents,
            salesRate: job.salesRate,
            salesCommissionCents: job.salesCommissionCents,
            supervisorRate: job.supervisorRate,
            supervisorCommissionCents: job.supervisorCommissionCents,
            headRate: job.headRate,
            headCommissionCents: job.headCommissionCents,
            commissionCents: job.commissionCents,
          })),
      );
    } finally {
      setSalesExporting(false);
    }
  }

  return (
    <>
      <PageHead title="儀表板" actions={<label className="month-picker"><span>統計月份</span><input type="month" aria-label="統計月份" value={month} onChange={(event) => setMonth(event.target.value)} /></label>} />
      {data.dataQualityWarnings?.map((warning) => <p className="form-error" key={warning}>{warning}</p>)}
      <div className="acct-overview">
        <section className="acct-hero" aria-label="主要指標">
          <article className="acct-hero-card">
            <span>成交總額</span>
            <strong>{money(data.turnoverCents / 100)}</strong>
            <div className="acct-meta"><span className="acct-chip">{data.jobCount} 張 Invoice</span><span className="acct-chip">退款 −{money(data.refundedCents / 100)}</span></div>
          </article>
          <article className="acct-metric">
            <span>淨收款</span>
            <strong>{money(data.netCollectedCents / 100)}</strong>
            <div className="acct-split"><span>已收款 <b>{money(data.collectedCents / 100)}</b></span><span>應收未收 <b>{money(data.outstandingCents / 100)}</b></span></div>
          </article>
          <article className="acct-metric">
            <span>淨利（Accrual）</span>
            <strong>{money(data.accrualNetProfitCents / 100)}</strong>
            <div className="acct-split"><span>淨利率 <b>{data.netTurnoverCents ? ((data.accrualNetProfitCents / data.netTurnoverCents) * 100).toFixed(1) : "0.0"}%</b></span><span>淨佣金 <b>{money(data.netCommissionsCents / 100)}</b></span></div>
          </article>
        </section>

        <section className="acct-groups" aria-label="收入支出分組">
          <article className="acct-group">
            <div className="acct-group-head"><h2>收入</h2><em>Accrual + Cash</em></div>
            <div className="acct-rows">
              <div className="acct-row"><span>成交總額</span><strong>{money(data.turnoverCents / 100)}</strong></div>
              <div className="acct-row negative"><span>退款</span><strong>−{money(data.refundedCents / 100)}</strong></div>
              <div className="acct-row total"><span>淨營業額</span><strong>{money(data.netTurnoverCents / 100)}</strong></div>
              <div className="acct-row"><span>已收款</span><strong>{money(data.collectedCents / 100)}</strong></div>
              <div className="acct-row total"><span>淨收款</span><strong>{money(data.netCollectedCents / 100)}</strong></div>
            </div>
          </article>
          <article className="acct-group">
            <div className="acct-group-head"><h2>支出</h2><em>Accrual vs Cash</em></div>
            <div className="acct-rows">
              <div className="acct-row"><span>工程支出（Accrual）</span><strong>{money(data.expensesCents / 100)}</strong></div>
              <div className="acct-row"><span>營運支出（Accrual）</span><strong>{money(data.overheadAccrualCents / 100)}</strong></div>
              <div className="acct-row"><span>公司支出（Cash）</span><strong>{money(data.cashExpensesCents / 100)}</strong></div>
              <div className="acct-row"><span>應計 Sales 佣金</span><strong>{money(data.commissionsCents / 100)}</strong></div>
              <div className="acct-row negative"><span>佣金 Reversal</span><strong>−{money(data.commissionReversalsCents / 100)}</strong></div>
            </div>
          </article>
          <article className="acct-group net">
            <div className="acct-group-head"><h2>淨額</h2><em>管理層視角</em></div>
            <div className="acct-rows">
              <div className="acct-row"><span>毛利</span><strong>{money(data.grossProfitCents / 100)}</strong></div>
              <div className="acct-row"><span>淨佣金</span><strong>−{money(data.netCommissionsCents / 100)}</strong></div>
              <div className="acct-row"><span>現金淨利（參考）</span><strong>{signedMoney(data.cashNetProfitCents)}</strong></div>
              <div className="acct-row total"><span>淨利（Accrual）</span><strong>{money(data.accrualNetProfitCents / 100)}</strong></div>
            </div>
          </article>
        </section>
        <div className="acct-footnote"><span><strong>{data.jobCount} 張</strong> Invoice · <strong>{data.completedJobs} 張</strong> 已完成工程</span><span>正式 P&L 以 Accrual 為準；現金淨利只作現金流參考</span></div>
      </div>
        <section className="list-panel accounting-trend">
          <div className="accounting-section-head">
            <div><h2>營運趨勢</h2></div>
            <div className="accounting-period-tabs" role="tablist" aria-label="營運趨勢檢視">
              <button role="tab" aria-selected={trendView === "list"} className={trendView === "list" ? "active" : ""} onClick={() => setTrendView("list")}>列表</button>
              <button role="tab" aria-selected={trendView === "chart"} className={trendView === "chart" ? "active" : ""} onClick={() => setTrendView("chart")}>圖表</button>
            </div>
          </div>
          {trendView === "list" ? (
            <div className="table-scroll"><table className="report-table"><thead><tr><th>月份</th><th className="numeric">營業額</th><th className="numeric">退款</th><th className="numeric">淨營業額</th><th className="numeric">項目成本</th><th className="numeric">項目毛利</th></tr></thead><tbody>{data.months.map((row) => <tr key={row.month}><td>{row.month}</td><td className="numeric">{money(row.turnoverCents / 100)}</td><td className="numeric">{money(row.refundedCents / 100)}</td><td className="numeric">{money(row.netRevenueCents / 100)}</td><td className="numeric">{money(row.expensesCents / 100)}</td><td className="numeric">{money(row.grossProfitCents / 100)}</td></tr>)}</tbody></table></div>
          ) : <TrendChart rows={data.months} />}
          <div className="accounting-trend-total">項目毛利率：<strong>{data.netTurnoverCents > 0 ? ((data.grossProfitCents / data.netTurnoverCents) * 100).toFixed(1) : "0.0"}%</strong></div>
        </section>
      <section className="list-panel accounting-jobs">
        <div className="accounting-section-head">
          <div><h2>營業單</h2></div>
          <Link className="btn" to={`/business-orders?month=${month}`}>查看全部營業單</Link>
        </div>
        {data.jobs.length === 0 ? <Empty title="本月未有 Invoice" /> : (
          <div className="table-scroll">
            <table className="accounting-job-table accounting-jobs-compact">
              <thead><tr><th>Invoice／工程單</th><th>客戶</th><th>Sales</th><th>分類</th><th className="numeric">收入</th><th className="numeric">支出</th><th className="numeric">毛利</th><th className="numeric">已收款</th><th>狀態</th></tr></thead>
              <tbody>{jobsPager.items.map((job) => <tr key={job.invoiceId}><td><button type="button" className="text-button" onClick={() => navigate(`/invoices/${job.invoiceId}`)}><strong>{job.invoiceNumber}</strong><small>{job.orderNumber || "未出工程單"}</small></button></td><td>{job.customerName}</td><td>{job.salesName}</td><td>{job.category}</td><td className="numeric">{money(job.revenueCents / 100)}</td><td className="numeric">{money(job.expensesCents / 100)}</td><td className="numeric"><strong>{money(job.grossProfitCents / 100)}</strong><small>{job.margin.toFixed(1)}%</small></td><td className="numeric">{money(job.collectedCents / 100)}</td><td><Badge strong={job.completed}>{job.completed ? "已完成工程" : "進行中"}</Badge></td></tr>)}</tbody>
            </table>
          </div>
        )}
        <Pagination page={jobsPager.page} pages={jobsPager.pages} total={jobsPager.total} onChange={jobsPager.setPage} />
      </section>
      <section className="list-panel accounting-sales">
        <div className="accounting-section-head">
          <div>
            <h2>{selectedSales ? `${selectedSales} · 佣金明細` : "每個 Sales 應計佣金"}</h2>
            {!selectedSales && <p>點擊 Sales 可查看該同事本月的 Invoice 佣金明細。</p>}
          </div>
          <div className="accounting-section-actions">
            {!selectedSales && data.sales.some((row) => row.missingTeamCount > 0) && <Badge>未設定 Team：{data.sales.reduce((sum, row) => sum + row.missingTeamCount, 0)} 張</Badge>}
            {!selectedSales && <label className="accounting-month-field"><span>月份</span><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>}
            {!selectedSales && <Link className="btn" to="/commissions">查看更多</Link>}
            {selectedSales && <Button onClick={() => void exportSalesBreakdown()} disabled={salesExporting}>{salesExporting ? "匯出中…" : "匯出 Excel"}</Button>}
            {selectedSales && <Button variant="ghost" onClick={() => setSelectedSales(null)}>返回</Button>}
          </div>
        </div>
        {selectedSales ? (() => {
          const breakdown = data.jobs.filter((job) => (job.salesName?.trim() || "未指定 Sales") === selectedSales);
          const total = breakdown.reduce((sum, job) => sum + job.commissionCents, 0);
          return <>
            {breakdown.length === 0 ? <p className="muted">沒有可顯示的 Invoice。</p> : <div className="table-scroll"><table className="report-table sales-breakdown-table"><thead><tr><th>Invoice</th><th>開單日</th><th>工程單號</th><th>Team</th><th className="numeric">成交額</th><th className="numeric">Sale 比例／佣金</th><th className="numeric">Supervisor 比例／佣金</th><th className="numeric">Head 比例／佣金</th><th className="numeric">合計</th></tr></thead><tbody>{breakdown.map((job) => <tr key={job.invoiceId}><td><button type="button" className="text-button" onClick={() => navigate(`/invoices/${job.invoiceId}`)}><strong>{job.invoiceNumber}</strong></button></td><td>{job.createdAt.slice(0, 10)}</td><td>{job.orderNumber || "未出工程單"}</td><td>{job.team || "—"}</td><td className="numeric">{money(job.revenueCents / 100)}</td><td className="numeric">{Math.round(job.salesRate * 100)}% · {money(job.salesCommissionCents / 100)}</td><td className="numeric">{Math.round(job.supervisorRate * 100)}% · {money(job.supervisorCommissionCents / 100)}</td><td className="numeric">{Math.round(job.headRate * 100)}% · {money(job.headCommissionCents / 100)}</td><td className="numeric"><strong>{money(job.commissionCents / 100)}</strong></td></tr>)}</tbody></table></div>}
          </>;
        })() : data.sales.length === 0 ? <Empty title="本月未有 Sales 佣金" /> : (
          <div className="table-scroll"><table className="accounting-sales-table"><thead><tr><th>Sales</th><th className="numeric">單數</th><th className="numeric">營業額</th><th className="numeric">Sales 佣金</th><th className="numeric">Supervisor 佣金</th><th className="numeric">Head 佣金</th><th className="numeric">合計</th></tr></thead><tbody>{data.sales.map((row) => <tr key={row.name} className="sales-row-clickable" onClick={() => setSelectedSales(row.name)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedSales(row.name); } }}><td><strong>{row.name}</strong><small className="sales-row-hint">查看明細</small></td><td className="numeric">{row.jobCount}</td><td className="numeric">{money(row.revenueCents / 100)}</td><td className="numeric">{money(row.salesCommissionCents / 100)}</td><td className="numeric">{money(row.supervisorCommissionCents / 100)}</td><td className="numeric">{money(row.headCommissionCents / 100)}</td><td className="numeric"><strong>{money(row.commissionCents / 100)}</strong></td></tr>)}</tbody><tfoot><tr><td colSpan={3}>佣金合計</td><td className="numeric">{money(data.sales.reduce((sum, row) => sum + row.salesCommissionCents, 0) / 100)}</td><td className="numeric">{money(data.sales.reduce((sum, row) => sum + row.supervisorCommissionCents, 0) / 100)}</td><td className="numeric">{money(data.sales.reduce((sum, row) => sum + row.headCommissionCents, 0) / 100)}</td><td className="numeric">{money(data.commissionsCents / 100)}</td></tr></tfoot></table></div>
        )}
      </section>
    </>
  );
}

function TrendChart({ rows }: { rows: AccountingData["months"] }) {
  const width = 820;
  const height = 270;
  const padX = 42;
  const padTop = 20;
  const padBottom = 34;
  const plotWidth = width - padX * 2;
  const plotHeight = height - padTop - padBottom;
  const values = rows.flatMap((row) => [row.turnoverCents, row.expensesCents, row.grossProfitCents]);
  const maxValue = Math.max(1, ...values);
  const slot = plotWidth / Math.max(1, rows.length);
  const barWidth = Math.max(18, slot * 0.46);
  const yFor = (value: number) => padTop + plotHeight - (Math.max(0, value) / maxValue) * plotHeight;
  const xFor = (index: number) => padX + slot * (index + 0.5);
  const pathFor = (key: "expensesCents" | "grossProfitCents") =>
    rows.map((row, index) => `${xFor(index)},${yFor(row[key])}`).join(" ");
  return (
    <div className="accounting-trend-chart">
      <div className="accounting-chart-legend">
        <span><i className="revenue" />營業額</span>
        <span><i className="expenses" />項目成本</span>
        <span><i className="profit" />項目毛利</span>
      </div>
      <svg className="accounting-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="營運趨勢圖表">
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + plotHeight * ratio;
          return <g key={ratio}>
            <line x1={padX} x2={width - padX} y1={y} y2={y} className="chart-grid" />
            <text x={4} y={y + 4} className="chart-axis">{ratio === 1 ? "0" : `${Math.round((maxValue * (1 - ratio)) / 1_000_000)}萬`}</text>
          </g>;
        })}
        {rows.map((row, index) => <rect key={row.month} x={xFor(index) - barWidth / 2} y={yFor(row.turnoverCents)} width={barWidth} height={padTop + plotHeight - yFor(row.turnoverCents)} rx={2} className="chart-revenue" />)}
        <polyline points={pathFor("expensesCents")} className="chart-expenses" />
        <polyline points={pathFor("grossProfitCents")} className="chart-profit" />
        {rows.map((row, index) => <text key={row.month} x={xFor(index)} y={height - 10} textAnchor="middle" className="chart-axis">{row.month.slice(5)}月</text>)}
      </svg>
    </div>
  );
}

function signedMoney(cents: number) {
  return `${cents < 0 ? "−" : ""}${money(Math.abs(cents) / 100)}`;
}

const STATUS_LABELS: Record<string, string> = {
  issued: "待收訂金", partially_paid: "收款中", paid: "已收足", released: "已發工程",
  completed: "已完成工程", voided: "已退訂", refunded: "已退款",
};

type BusinessRow = {
  id: string; invoiceNumber: string; orderNumber: string | null; createdAt: string; customerName: string; customerPhone: string;
  salesName: string | null; category: string; totalCents: number; validPaidCents: number; expensesCents: number;
  grossProfitCents: number; margin: number; commissionCents: number; status: "ongoing" | "completed" | "voided";
};

export function LiveBusinessOrders() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const now = new Date();
  const initialMonth = params.get("month") || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [year, setYear] = useState(initialMonth.slice(0, 4));
  const [month, setMonth] = useState(initialMonth.slice(5, 7));
  const [status, setStatus] = useState<"all" | "ongoing" | "completed" | "voided">("all");
  const [sales, setSales] = useState("all");
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<BusinessRow[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams({ month: `${year}-${month}` });
    if (status !== "all") params.set("status", status);
    apiRequest<BusinessRow[]>(`/reports/business-orders?${params}`, accessToken)
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取營業單。"));
  }, [accessToken, year, month, status]);
  if (error) return <Empty title="未能讀取營業單" description={error} />;
  const salesOptions = Array.from(new Set(rows.map((row) => row.salesName).filter((value): value is string => Boolean(value)))).sort();
  const categories = Array.from(new Set(rows.map((row) => row.category))).sort();
  const filtered = rows
    .filter((row) => sales === "all" || row.salesName === sales)
    .filter((row) => category === "all" || row.category === category)
    .filter((row) => `${row.invoiceNumber} ${row.orderNumber ?? ""} ${row.customerName}`.toLowerCase().includes(search.toLowerCase()));
  const sum = (key: "totalCents" | "validPaidCents" | "expensesCents") => filtered.reduce((total, row) => total + row[key], 0);
  const pager = usePagination(filtered, `${year}-${month}-${status}-${sales}-${category}-${search}`);
  return (
    <>
      <PageHead title="營業單" />
      <div className="list-panel business-order-panel">
        <div className="business-order-toolbar">
          <Search value={search} onChange={setSearch} placeholder="搜尋 Invoice、工程單或客戶" />
          <select aria-label="營業單年份" value={year} onChange={(e) => setYear(e.target.value)}>{["2024","2025","2026","2027","2028"].map((value) => <option key={value} value={value}>{value}</option>)}</select>
          <select aria-label="營業單月份" value={month} onChange={(e) => setMonth(e.target.value)}>{Array.from({length:12},(_,index)=>String(index+1).padStart(2,"0")).map((value) => <option key={value} value={value}>{value} 月</option>)}</select>
          <select aria-label="營業單Sales" value={sales} onChange={(e) => setSales(e.target.value)}><option value="all">全部 Sales</option>{salesOptions.map((name) => <option key={name} value={name}>{name}</option>)}</select>
          <select aria-label="營業單分類" value={category} onChange={(e) => setCategory(e.target.value)}><option value="all">全部分類</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select>
        </div>
        <div className="business-order-status-tabs" role="tablist">
          {([["all","全部"],["ongoing","進行中"],["completed","完成單"],["voided","退單"]] as const).map(([value,label]) => <button key={value} role="tab" aria-selected={status===value} className={status===value?"active":""} onClick={() => setStatus(value)}>{label}</button>)}
        </div>
        <div className="business-order-summary"><div><span>營業額</span><strong>{money(sum("totalCents") / 100)}</strong></div><div><span>工程支出</span><strong>{money(sum("expensesCents") / 100)}</strong></div><div><span>毛利</span><strong>{money((sum("totalCents") - sum("expensesCents")) / 100)}</strong></div><div><span>已收款</span><strong>{money(sum("validPaidCents") / 100)}</strong></div></div>
        {filtered.length === 0 ? <Empty title={status === "voided" ? "本月未有退單" : status === "completed" ? "本月未有完成單" : "找不到營業單"} /> : (
          <div className="table-scroll"><table className="accounting-job-table business-order-table"><thead><tr><th>Invoice／工程單</th><th>開單日期</th><th>客戶</th><th>Sales</th><th>分類</th><th className="numeric">收入</th><th className="numeric">支出</th><th className="numeric">毛利</th><th className="numeric">已收款</th><th>狀態</th></tr></thead><tbody>{pager.items.map((row) => <tr key={row.id}><td><button type="button" className="text-button" onClick={() => nav(`/invoices/${row.id}`)}><strong>{row.invoiceNumber}</strong><small>{row.orderNumber || "未出工程單"}</small></button></td><td>{row.createdAt.slice(0,10)}</td><td>{row.customerName}</td><td>{row.salesName || "—"}</td><td>{row.category}</td><td className="numeric">{money(row.totalCents/100)}</td><td className="numeric">{money(row.expensesCents/100)}</td><td className="numeric"><strong>{money(row.grossProfitCents/100)}</strong><small>{row.margin.toFixed(1)}%</small></td><td className="numeric">{money(row.validPaidCents/100)}</td><td><Badge strong={row.status !== "ongoing"}>{row.status === "voided" ? "退單" : row.status === "completed" ? "完成單" : "進行中"}</Badge></td></tr>)}</tbody></table></div>
        )}
        <Pagination page={pager.page} pages={pager.pages} total={pager.total} onChange={pager.setPage} />
      </div>
    </>
  );
}
