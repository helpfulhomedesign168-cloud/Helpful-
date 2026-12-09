import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type CommissionRow = { invoiceId: string; invoiceNumber: string; salesName: string | null; supervisorName: string | null; headName: string | null; beneficiaryName: string; role: string; rate: number; baseCents: number; commissionCents: number; reversalCents: number; netCommissionCents: number };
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
              <div className="commission-payout-action">
                {active && <Badge strong={active.status === "paid"}>{active.totalNetCents < 0 && active.status === "paid" ? "已收回" : STATUS_LABELS[active.status]}</Badge>}
                {canManage && !active && <Button variant="primary" onClick={() => void create()} disabled={busy === "create"}>{busy === "create" ? "建立中…" : "建立批次"}</Button>}
                {canManage && active?.status === "draft" && <Button variant="primary" onClick={() => void action(active.id, "approve")} disabled={busy === "approve"}>批核</Button>}
                {canManage && active?.status === "approved" && <Button variant="primary" onClick={() => void action(active.id, "paid")} disabled={busy === "paid"}>{active.totalNetCents < 0 ? "記錄收回" : "標記已付款"}</Button>}
                {canManage && active && ["draft", "approved"].includes(active.status) && <Button variant="ghost" onClick={() => void action(active.id, "cancel")} disabled={busy === "cancel"}>取消</Button>}
              </div>
            </div>
            {data.dataQualityWarning && <p className="commission-flash error">{data.dataQualityWarning}</p>}
            {data.rows.length === 0 ? <Empty title="本月未有佣金" /> : <div className="table-scroll"><table className="report-table">
              <thead><tr><th>Invoice</th><th>受益人</th><th>角色</th><th className="numeric">Base</th><th className="numeric">Rate</th><th className="numeric">Commission</th><th className="numeric">Reversal</th><th className="numeric">Net</th></tr></thead>
              <tbody>{data.rows.map((row, index) => <tr key={`${row.invoiceId}-${row.role}-${index}`}>
                <td>{row.invoiceNumber}</td><td>{row.beneficiaryName}</td><td>{ROLE_LABELS[row.role] ?? row.role}</td><td className="numeric">{money(row.baseCents / 100)}</td><td className="numeric">{(row.rate * 100).toFixed(1)}%</td><td className="numeric">{money(row.commissionCents / 100)}</td><td className="numeric">{money(row.reversalCents / 100)}</td><td className="numeric"><strong>{money(row.netCommissionCents / 100)}</strong></td>
              </tr>)}</tbody>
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
