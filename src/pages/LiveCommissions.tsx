import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type CommissionRow = { invoiceId: string; invoiceNumber: string; createdAt: string; customerName: string; orderNumber: string | null; team: string | null; totalCents: number; salesName: string | null; supervisorName: string | null; headName: string | null; beneficiaryName: string; role: string; rate: number; baseCents: number; commissionCents: number; reversalCents: number; netCommissionCents: number };
type CommissionGroup = { invoiceId: string; invoiceNumber: string; createdAt: string; customerName: string; orderNumber: string | null; team: string | null; totalCents: number; salesName: string | null; sales?: CommissionRow; supervisor?: CommissionRow; head?: CommissionRow; commissionCents: number; reversalCents: number; netCommissionCents: number };
const roleText = (row?: CommissionRow) => row ? `${Math.round(row.rate * 100)}% · ${money(row.commissionCents / 100)}` : "—";
type CommissionData = { month: string; basis: "invoice" | "collected"; summary: { commissionCents: number; reversalCents: number; netCommissionCents: number; rowCount: number }; rows: CommissionRow[]; dataQualityWarning?: string };
type Payout = { id: string; period: string; basis: "invoice" | "collected"; status: string; totalCommissionCents: number; totalReversalCents: number; totalNetCents: number; entryCount: number; adjustmentOfId: string | null };
const ROLE_LABELS: Record<string, string> = { sales: "Sales", supervisor: "Supervisor", head: "Head" };
const STATUS_LABELS: Record<string, string> = { draft: "草稿", approved: "已批核", paid: "已付款", cancelled: "已取消" };
function monthNow() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()).slice(0, 7); }

export function LiveCommissions() {
  const { accessToken, user } = useAuth();
  const [month, setMonth] = useState(monthNow);
  const [basis, setBasis] = useState<"invoice" | "collected">("invoice");
  const [data, setData] = useState<CommissionData | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [salesFilter, setSalesFilter] = useState("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"date_desc" | "date_asc" | "sales" | "team">("date_desc");
  const [exporting, setExporting] = useState(false);
  const canManage = ["admin", "finance_supervisor"].includes(user?.role ?? "");
  const active = payouts.find((payout) => payout.period === month && payout.basis === basis && ["draft", "approved", "paid"].includes(payout.status));

  async function loadPayouts() {
    try { setPayouts(await apiRequest<Payout[]>("/commission-payouts", accessToken)); }
    catch (e) { setError(e instanceof ApiError ? e.message : "未能讀取佣金批次。"); }
  }
  useEffect(() => {
    setError("");
    apiRequest<CommissionData>(`/reports/commissions?month=${month}&basis=${basis}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取佣金。"));
  }, [accessToken, month, basis]);
  useEffect(() => { void loadPayouts(); }, [accessToken]);

  async function create() {
    setBusy("create"); setError(""); setNotice("");
    try {
      await apiRequest("/commission-payouts", accessToken, { method: "POST", body: JSON.stringify({ period: month, basis }) });
      setNotice("佣金批次已建立，狀態為草稿。");
      await loadPayouts();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能建立佣金批次。"); }
    finally { setBusy(""); }
  }
  async function adjust(id: string) {
    setBusy("adjust"); setError(""); setNotice("");
    try {
      await apiRequest(`/commission-payouts/${id}/adjust`, accessToken, { method: "POST" });
      setNotice("佣金調整批次已建立，請批核。");
      await loadPayouts();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能建立佣金調整。"); }
    finally { setBusy(""); }
  }
  async function action(id: string, kind: "approve" | "paid" | "cancel") {
    if (kind === "paid" && !confirm("確認已支付此佣金批次？")) return;
    if (kind === "cancel" && !confirm("取消此佣金批次？")) return;
    setBusy(kind); setError(""); setNotice("");
    try {
      await apiRequest(`/commission-payouts/${id}/${kind}`, accessToken, { method: "POST" });
      setNotice(kind === "approve" ? "批次已批核。" : kind === "paid" ? "批次已標記為已付款。" : "批次已取消。");
      await loadPayouts();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能更新批次。"); }
    finally { setBusy(""); }
  }

  const salesOptions = Array.from(new Set((data?.rows ?? []).map((row) => row.salesName).filter((value): value is string => Boolean(value)))).sort();
  const groupsMap = new Map<string, CommissionGroup>();
  for (const row of data?.rows ?? []) {
    const group = groupsMap.get(row.invoiceId) ?? {
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      createdAt: row.createdAt,
      customerName: row.customerName,
      orderNumber: row.orderNumber,
      team: row.team,
      totalCents: row.totalCents,
      salesName: row.salesName,
      commissionCents: 0,
      reversalCents: 0,
      netCommissionCents: 0,
    };
    if (row.role === "sales") group.sales = row;
    else if (row.role === "supervisor") group.supervisor = row;
    else if (row.role === "head") group.head = row;
    group.commissionCents += row.commissionCents;
    group.reversalCents += row.reversalCents;
    group.netCommissionCents += row.netCommissionCents;
    groupsMap.set(row.invoiceId, group);
  }
  const groups = [...groupsMap.values()]
    .filter((group) => salesFilter === "all" || group.salesName === salesFilter)
    .filter((group) => teamFilter === "all" || (teamFilter === "none" ? !group.team : group.team === teamFilter))
    .sort((a, b) => {
      if (sortBy === "date_asc") return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === "sales") return (a.salesName ?? "").localeCompare(b.salesName ?? "") || b.createdAt.localeCompare(a.createdAt);
      if (sortBy === "team") return (a.team ?? "").localeCompare(b.team ?? "") || b.createdAt.localeCompare(a.createdAt);
      return b.createdAt.localeCompare(a.createdAt);
    });
  const filteredCommissionTotal = groups.reduce((sum, group) => sum + group.commissionCents, 0);

  async function exportExcel() {
    setExporting(true);
    try {
      const { exportCommissionExcel } = await import("../exportCommissionExcel");
      await exportCommissionExcel(groups.map((group) => ({
        invoiceNumber: group.invoiceNumber,
        createdAt: group.createdAt,
        customerName: group.customerName,
        orderNumber: group.orderNumber,
        team: group.team,
        totalCents: group.totalCents,
        sales: group.sales && { beneficiaryName: group.sales.beneficiaryName, rate: group.sales.rate, commissionCents: group.sales.commissionCents },
        supervisor: group.supervisor && { beneficiaryName: group.supervisor.beneficiaryName, rate: group.supervisor.rate, commissionCents: group.supervisor.commissionCents },
        head: group.head && { beneficiaryName: group.head.beneficiaryName, rate: group.head.rate, commissionCents: group.head.commissionCents },
        commissionCents: group.commissionCents,
      })), { month, basis, salesFilter: salesFilter === "all" ? "全部" : salesFilter, teamFilter: teamFilter === "all" ? "全部" : teamFilter === "none" ? "未設定" : teamFilter });
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHead title="佣金" />
      {error && <p className="commission-flash error">{error}</p>}
      {notice && <p className="commission-flash success">{notice}</p>}
      {!data ? <p className="muted">正在讀取佣金…</p> : (
        <>
          <div className="accounting-kpis three">
            <div className="accounting-kpi primary"><span>應計佣金</span><strong>{money(data.summary.commissionCents / 100)}</strong></div>
            <div className="accounting-kpi"><span>退款 Reversal</span><strong>{money(data.summary.reversalCents / 100)}</strong></div>
            <div className="accounting-kpi net"><span>Net Commission</span><strong>{money(data.summary.netCommissionCents / 100)}</strong></div>
          </div>
          <div className="list-panel business-order-panel">
            <div className="business-order-toolbar commission-payout-toolbar">
              <label className="business-order-field">月份<input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setNotice(""); }} /></label>
              <label className="business-order-field">基準<select value={basis} onChange={(e) => { setBasis(e.target.value as "invoice" | "collected"); setNotice(""); }}><option value="invoice">Invoice（Accrual）</option><option value="collected">Collected（Cash）</option></select></label>
              <label className="business-order-field">Sales<select value={salesFilter} onChange={(e) => setSalesFilter(e.target.value)}><option value="all">全部 Sales</option>{salesOptions.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
              <label className="business-order-field">Team<select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}><option value="all">全部 Team</option><option value="A">Team A</option><option value="B">Team B</option><option value="C">Team C</option><option value="none">未設定 Team</option></select></label>
              <label className="business-order-field">排序<select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}><option value="date_desc">日期：新至舊</option><option value="date_asc">日期：舊至新</option><option value="sales">Sales A–Z</option><option value="team">Team A–Z</option></select></label>
              <div className="commission-payout-action">
                {active && <Badge strong={active.status === "paid"}>{active.totalNetCents < 0 && active.status === "paid" ? "已收回" : STATUS_LABELS[active.status]}</Badge>}
                <Button onClick={() => void exportExcel()} disabled={exporting || groups.length === 0}>{exporting ? "匯出中…" : "匯出 Excel"}</Button>
                {canManage && !active && <Button variant="primary" onClick={() => void create()} disabled={busy === "create"}>{busy === "create" ? "建立中…" : "建立批次"}</Button>}
                {canManage && active?.status === "draft" && <Button variant="primary" onClick={() => void action(active.id, "approve")} disabled={busy === "approve"}>批核</Button>}
                {canManage && active?.status === "approved" && <Button variant="primary" onClick={() => void action(active.id, "paid")} disabled={busy === "paid"}>{active.totalNetCents < 0 ? "記錄收回" : "標記已付款"}</Button>}
                {canManage && active && ["draft", "approved"].includes(active.status) && <Button variant="ghost" onClick={() => void action(active.id, "cancel")} disabled={busy === "cancel"}>取消</Button>}
              </div>
            </div>
            {data.dataQualityWarning && <p className="commission-flash error">{data.dataQualityWarning}</p>}
            {groups.length === 0 ? <Empty title="本月未有佣金" /> : <div className="table-scroll"><table className="report-table commission-breakdown-table">
              <colgroup><col style={{ width: "10%" }} /><col style={{ width: "9%" }} /><col style={{ width: "11%" }} /><col style={{ width: "5%" }} /><col style={{ width: "9%" }} /><col style={{ width: "15%" }} /><col style={{ width: "15%" }} /><col style={{ width: "14%" }} /><col style={{ width: "12%" }} /></colgroup>
              <thead><tr><th>Invoice</th><th>開單日</th><th>工程單號</th><th>Team</th><th className="numeric">成交額</th><th className="numeric">Sale 比例／佣金</th><th className="numeric">Supervisor 比例／佣金</th><th className="numeric">Head 比例／佣金</th><th className="numeric">合計</th></tr></thead>
              <tbody>{groups.map((group) => <tr key={group.invoiceId}>
                <td><strong>{group.invoiceNumber}</strong></td>
                <td>{group.createdAt.slice(0, 10)}</td>
                <td>{group.orderNumber || "未出工程單"}</td>
                <td>{group.team || "—"}</td>
                <td className="numeric">{money(group.totalCents / 100)}</td>
                <td className="numeric">{roleText(group.sales)}<small className="commission-beneficiary">{group.sales?.beneficiaryName}</small></td>
                <td className="numeric">{roleText(group.supervisor)}<small className="commission-beneficiary">{group.supervisor?.beneficiaryName}</small></td>
                <td className="numeric">{roleText(group.head)}<small className="commission-beneficiary">{group.head?.beneficiaryName}</small></td>
                <td className="numeric"><strong>{money(group.commissionCents / 100)}</strong></td>
              </tr>)}</tbody>
              <tfoot><tr><td colSpan={8}>篩選後佣金合計（{groups.length} 張 Invoice）</td><td className="numeric"><strong>{money(filteredCommissionTotal / 100)}</strong></td></tr></tfoot>
            </table></div>}
          </div>
          <section className="list-panel commission-history-panel">
            <div className="accounting-section-head"><div><h2>佣金批次</h2></div></div>
            {payouts.length === 0 ? <Empty title="未有佣金批次" /> : <div className="table-scroll"><table className="report-table">
              <thead><tr><th>月份</th><th>基準</th><th>狀態</th><th className="numeric">Commission</th><th className="numeric">Reversal</th><th className="numeric">Net</th><th className="numeric">項目</th><th /></tr></thead>
              <tbody>{payouts.map((payout) => <tr key={payout.id} className={active?.id === payout.id ? "commission-active-row" : ""}>
                <td><strong>{payout.period}</strong>{payout.adjustmentOfId ? <small>調整</small> : null}</td><td>{payout.basis === "invoice" ? "Invoice" : "Collected"}</td><td><Badge strong={payout.status === "paid"}>{payout.status === "paid" && payout.totalNetCents < 0 ? "已收回" : STATUS_LABELS[payout.status] ?? payout.status}</Badge></td><td className="numeric">{money(payout.totalCommissionCents / 100)}</td><td className="numeric">{money(payout.totalReversalCents / 100)}</td><td className="numeric"><strong>{money(payout.totalNetCents / 100)}</strong></td><td className="numeric">{payout.entryCount}</td>
                <td>{canManage && payout.status === "paid" && !payout.adjustmentOfId && !payouts.some((candidate) => candidate.adjustmentOfId === payout.id && ["draft", "approved"].includes(candidate.status)) && <Button variant="ghost" onClick={() => void adjust(payout.id)} disabled={busy === "adjust"}>建立調整</Button>}</td>
              </tr>)}</tbody>
            </table></div>}
          </section>
        </>
      )}
    </>
  );
}
