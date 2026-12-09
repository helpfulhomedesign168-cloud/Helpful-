import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Empty, PageHead } from "../components/ui";
import { money } from "../domain/types";

type Payout = { id: string; period: string; basis: "invoice" | "collected"; status: string; totalCommissionCents: number; totalReversalCents: number; totalNetCents: number; entryCount?: number; createdByName?: string | null; approvedByName?: string | null; approvedAt?: string | null; paidAt?: string | null; entries?: Array<{ id: string; invoiceId: string; invoiceNumber?: string; beneficiaryName: string; role: string; rate: string; baseCents: number; commissionCents: number; reversalCents: number; netCommissionCents: number; status: string }> };
const STATUS: Record<string, string> = { draft: "草稿", approved: "已批核", paid: "已付款", cancelled: "已取消" };
const ROLE: Record<string, string> = { sales: "Sales", supervisor: "Supervisor", head: "Head" };
const ENTRY_STATUS: Record<string, string> = { accrued: "應計", payable: "待付款", paid: "已付款", reversed: "已沖回" };
function monthNow() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()).slice(0, 7); }

export function LiveCommissionPayouts() {
  const { accessToken, user } = useAuth();
  const [rows, setRows] = useState<Payout[]>([]);
  const [selected, setSelected] = useState<Payout | null>(null);
  const [month, setMonth] = useState(monthNow);
  const [basis, setBasis] = useState<"invoice" | "collected">("invoice");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const canManage = ["admin", "finance_supervisor"].includes(user?.role ?? "");
  const hasActiveBatch = rows.some((row) => row.period === month && row.basis === basis && ["draft", "approved", "paid"].includes(row.status));

  async function load() {
    try { setRows(await apiRequest<Payout[]>("/commission-payouts", accessToken)); }
    catch (e) { setError(e instanceof ApiError ? e.message : "未能讀取佣金批次。"); }
  }
  useEffect(() => { void load(); }, [accessToken]);
  async function open(id: string) {
    try { setSelected(await apiRequest<Payout>(`/commission-payouts/${id}`, accessToken)); }
    catch (e) { setError(e instanceof ApiError ? e.message : "未能讀取批次詳情。"); }
  }
  async function create() {
    setBusy("create"); setError(""); setNotice("");
    try {
      const created = await apiRequest<Payout>("/commission-payouts", accessToken, { method: "POST", body: JSON.stringify({ period: month, basis }) });
      setSelected(created); setNotice("佣金批次已建立，狀態為草稿。"); await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能建立佣金批次。"); }
    finally { setBusy(""); }
  }
  async function action(id: string, action: "approve" | "paid" | "cancel") {
    if (action === "paid" && !confirm("確認已支付此佣金批次？")) return;
    if (action === "cancel" && !confirm("取消此佣金批次？")) return;
    setBusy(action); setError(""); setNotice("");
    try {
      await apiRequest(`/commission-payouts/${id}/${action}`, accessToken, { method: "POST" });
      setNotice(action === "approve" ? "批次已批核。" : action === "paid" ? "批次已標記為已付款。" : "批次已取消。");
      await load(); await open(id);
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能更新批次。"); }
    finally { setBusy(""); }
  }
  return (
    <>
      <PageHead eyebrow="會計 · 佣金" title="佣金批次" description="批次建立後不可改動；批核及付款會寫入 audit。若有退款更新，需重新建立批次。" />
      <div className="list-panel business-order-panel commission-payout-panel">
        <div className="business-order-toolbar commission-payout-toolbar">
          <label className="business-order-field">月份<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
          <label className="business-order-field">基準<select value={basis} onChange={(e) => setBasis(e.target.value as "invoice" | "collected")}><option value="invoice">Invoice（Accrual）</option><option value="collected">Collected（Cash）</option></select></label>
          {canManage && <div className="commission-payout-action">
            <Button variant="primary" onClick={() => void create()} disabled={busy === "create" || hasActiveBatch}>{busy === "create" ? "建立中…" : hasActiveBatch ? "已有批次" : "建立批次"}</Button>
            {hasActiveBatch && <small>此月份／基準已有 active 批次</small>}
          </div>}
        </div>
        {error && <p className="commission-flash error">{error}</p>}
        {notice && <p className="commission-flash success">{notice}</p>}
        {rows.length === 0 ? <Empty title="未有佣金批次" /> : <div className="table-scroll"><table className="report-table">
          <thead><tr><th>月份</th><th>基準</th><th>狀態</th><th className="numeric">Commission</th><th className="numeric">Reversal</th><th className="numeric">Net</th><th className="numeric">項目</th><th /></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className="invoice-clickable-row" onClick={() => void open(row.id)}>
            <td><strong>{row.period}</strong></td><td>{row.basis === "invoice" ? "Invoice" : "Collected"}</td><td><Badge strong={row.status === "paid"}>{STATUS[row.status] ?? row.status}</Badge></td><td className="numeric">{money(row.totalCommissionCents / 100)}</td><td className="numeric">{money(row.totalReversalCents / 100)}</td><td className="numeric"><strong>{money(row.totalNetCents / 100)}</strong></td><td className="numeric">{row.entryCount ?? 0}</td>
            <td>{canManage && row.status === "draft" && <Button variant="ghost" onClick={(e) => { e.stopPropagation(); void action(row.id, "approve"); }}>批核</Button>}{canManage && row.status === "approved" && <Button variant="ghost" onClick={(e) => { e.stopPropagation(); void action(row.id, "paid"); }}>標記已付款</Button>}{canManage && ["draft", "approved"].includes(row.status) && <Button variant="ghost" onClick={(e) => { e.stopPropagation(); void action(row.id, "cancel"); }}>取消</Button>}</td>
          </tr>)}</tbody>
        </table></div>}
      </div>
      {selected && <div className="list-panel commission-detail-panel">
        <div className="accounting-section-head"><div><h2>{selected.period} · {selected.basis === "invoice" ? "Invoice" : "Collected"}</h2><p>{STATUS[selected.status] ?? selected.status} · 建立人 {selected.createdByName ?? "—"}{selected.approvedByName ? ` · 批核人 ${selected.approvedByName}` : ""}</p></div><Button variant="secondary" onClick={() => setSelected(null)}>關閉</Button></div>
        <div className="business-order-summary"><div><span>Commission</span><strong>{money(selected.totalCommissionCents / 100)}</strong></div><div><span>Reversal</span><strong>{money(selected.totalReversalCents / 100)}</strong></div><div><span>Net</span><strong>{money(selected.totalNetCents / 100)}</strong></div><div><span>狀態</span><strong>{STATUS[selected.status] ?? selected.status}</strong></div></div>
        <div className="table-scroll"><table className="report-table"><thead><tr><th>Invoice</th><th>受益人</th><th>角色</th><th className="numeric">Base</th><th className="numeric">Rate</th><th className="numeric">Commission</th><th className="numeric">Reversal</th><th className="numeric">Net</th><th>狀態</th></tr></thead><tbody>{(selected.entries ?? []).map((entry) => <tr key={entry.id}><td>{entry.invoiceNumber ?? entry.invoiceId.slice(0, 8)}</td><td>{entry.beneficiaryName}</td><td>{ROLE[entry.role] ?? entry.role}</td><td className="numeric">{money(entry.baseCents / 100)}</td><td className="numeric">{(Number(entry.rate) * 100).toFixed(1)}%</td><td className="numeric">{money(entry.commissionCents / 100)}</td><td className="numeric">{money(entry.reversalCents / 100)}</td><td className="numeric"><strong>{money(entry.netCommissionCents / 100)}</strong></td><td>{ENTRY_STATUS[entry.status] ?? entry.status}</td></tr>)}</tbody></table></div>
      </div>}
    </>
  );
}
