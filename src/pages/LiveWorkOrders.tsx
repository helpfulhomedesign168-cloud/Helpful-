import React, { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, PenLine, Plus, Printer, UserRound } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError } from "../api/client";
import { Badge, Button, CategoryChips, Dialog, Empty, Field, PageHead, Search, Section } from "../components/ui";
import { EXTRA_WORK_LABELS, money } from "../domain/types";

type WorkOrderRow = {
  id: string;
  number: string;
  status: string;
  csOwnerId: string | null;
  csOwnerName: string | null;
  startDate: string | null;
  endDate: string | null;
  releasedAt: string | null;
  completedAt?: string | null;
  closedAt?: string | null;
  invoiceId: string;
  invoiceNumber: string;
  salesName: string | null;
  totalCents: number;
  validPaidCents: number;
  paidPercent: number;
  categories: string[];
  customerName: string;
  phone: string;
  district: string | null;
  address: string | null;
};

type Staff = { id: string; name: string; role: string };
type WorkOrderSummary = { totalCents: number; count: number; engineeringCents: number; engineeringCount: number; groupBuyCents: number; groupBuyCount: number };

function currentHktMonth() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
}
type ServiceOption = { id: string; code: string; name: string; category: string; unit: string; priceCents: number; metadata?: { details?: string; notes?: string } | null };

type Assignment = {
  id: string;
  contractorId: string | null;
  workerName: string;
  trade: string | null;
  lineIds: string[];
  startDate: string | null;
  endDate: string | null;
  time: string | null;
  feeCents: number;
  feeMode: "project60" | "daily" | "fixed" | "custom";
  projectCommissionEnabled: boolean;
  projectCommissionCents: number;
  materialDeductionItem: string | null;
  materialDeductionAmountCents: number;
  notes: string | null;
};

type Photo = {
  id: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
  url: string | null;
};

type ExtraWork = {
  id: string;
  kind: string;
  name: string;
  resourceId: string | null;
  supplierId: string | null;
  category: string | null;
  startDate: string | null;
  endDate: string | null;
  time: string | null;
  notes: string | null;
  priceCents: number;
};

type Deduction = {
  id: string;
  name: string;
  amountCents: number;
  notes: string | null;
};

type WorkOrderDetailData = WorkOrderRow & {
  pendingFinalCents: number;
  closedBy: string | null;
  notes: string | null;
  dateChanges: Array<{ start: string | null; end: string | null; newStart?: string | null; newEnd?: string | null; reason?: string; at: string }>;
  completedAt: string | null;
  invoice: {
    id: string;
    number: string;
    status: string;
    totalCents: number;
    validPaidCents: number;
    categories: string[];
    grantApplicationNumber: string | null;
    grantApprovedAmountCents: number | null;
  };
  customer: {
    name: string;
    phone: string;
    whatsapp: string | null;
    address: string | null;
    district: string | null;
  };
  lines: {
    id: string;
    name: string;
    position: string | null;
    quantity: string;
    unit: string;
    unitPriceCents: number;
    amountCents: number;
    productStyleText?: string | null;
    variationKind?: string | null;
    commissionExcludedForSales?: boolean;
  }[];
};

const STATUS: Record<string, string> = {
  unassigned: "未安排",
  assigned: "已安排",
  in_progress: "施工中",
  completed: "已完成",
};

function workOrderStatusLabel(row: { status: string; closedAt?: string | null }) {
  if (row.status === "completed") return row.closedAt ? "已 closing" : "工程完成・待收尾數";
  return STATUS[row.status] ?? row.status;
}

type WorkOrderClosingSummary = { month: string; collectedCents: number; collectedCount: number; closedCount: number; pendingFinalCents: number; pendingFinalCount: number; outstandingCents: number; outstandingCount: number };

const FINAL_BANK_ACCOUNTS = {
  bank: ["中國銀行 012 866 2028 1718", "匯豐銀行 004 521 363952 838"],
  fps: ["中國銀行 130341225", "匯豐銀行 130739378"],
} as const;
function finalAccountOptions(method: string) {
  if (method === "na") return [];
  return method === "fps" ? FINAL_BANK_ACCOUNTS.fps : FINAL_BANK_ACCOUNTS.bank;
}
function todayHktDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function WorkOrderSummaryStrip({
  summary,
  supervisor,
  monthFilter,
  monthOptions,
  onMonthChange,
}: {
  summary: WorkOrderSummary;
  supervisor: boolean;
  monthFilter: string;
  monthOptions?: string[];
  onMonthChange?: (month: string) => void;
}) {
  const monthLabel = monthFilter === "all" ? "全部月份" : `${Number(monthFilter.slice(5, 7))}月份`;
  return (
    <div className="workorder-summary-strip">
      <div className="workorder-summary-main">
        <div className="workorder-summary-heading">
          <span>{monthLabel}{supervisor ? "工程單總額" : "我的已委派工程單總額"}</span>
          {onMonthChange && <select className="workorder-summary-month-select" aria-label="金額月份" value={monthFilter} onChange={(event) => onMonthChange(event.target.value)}>{monthOptions?.map((month) => <option key={month} value={month}>{month.slice(0, 4)}年{Number(month.slice(5, 7))}月</option>)}</select>}
        </div>
        <strong>{money(summary.totalCents / 100)}</strong>
        <small>共 {summary.count} 張</small>
      </div>
      {supervisor && (
        <div className="workorder-summary-depts">
          <div><span>工程部（{summary.engineeringCount}張）</span><strong>{money(summary.engineeringCents / 100)}</strong></div>
          <div><span>團購部（{summary.groupBuyCount}張）</span><strong>{money(summary.groupBuyCents / 100)}</strong></div>
        </div>
      )}
    </div>
  );
}

function WorkOrderClosingStrip({ summary, monthFilter }: { summary: WorkOrderClosingSummary; monthFilter: string }) {
  const monthLabel = monthFilter === "all" ? "本月" : `${Number(monthFilter.slice(5, 7))}月份`;
  return (
    <div className="workorder-closing-strip">
      <div className="workorder-closing-main">
        <span>{monthLabel}收尾</span>
        <strong>已收回尾數 {money(summary.collectedCents / 100)}</strong>
        <small>已 closing {summary.closedCount} 張</small>
      </div>
      <div className="workorder-closing-depts">
        <div><span>待收尾數（{summary.outstandingCount}張）</span><strong>{money(summary.outstandingCents / 100)}</strong></div>
        <div><span>待核對尾數（{summary.pendingFinalCount}張）</span><strong>{money(summary.pendingFinalCents / 100)}</strong></div>
      </div>
    </div>
  );
}

export function LiveWorkOrders({ mode }: { mode: "handoff" | "orders" }) {
  const { accessToken, user } = useAuth();
  const canAssignCs = ["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "");
  const nav = useNavigate();
  const [rows, setRows] = useState<WorkOrderRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState<WorkOrderRow | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [csOwnerId, setCsOwnerId] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [monthFilter, setMonthFilter] = useState(currentHktMonth);
  const [salesFilter, setSalesFilter] = useState("all");
  const [csFilter, setCsFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [summary, setSummary] = useState<WorkOrderSummary | null>(null);
  const [closingSummary, setClosingSummary] = useState<WorkOrderClosingSummary | null>(null);
  const isSupervisorView = ["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "");

  async function load() {
    setLoading(true);
    try {
      const data = await apiRequest<WorkOrderRow[]>("/work-orders?limit=100", accessToken);
      setRows(data);
      setError("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "無法讀取工程單。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, mode]);

  useEffect(() => {
    if (!accessToken) return;
    const params = new URLSearchParams();
    if (monthFilter !== "all") params.set("month", monthFilter);
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    if (mode === "handoff" && salesFilter !== "all") params.set("salesName", salesFilter);
    if (csFilter !== "all") params.set("cs", csFilter);
    if (mode === "handoff" && search.trim()) params.set("q", search.trim());
    let cancelled = false;
    apiRequest<WorkOrderSummary>(`/work-orders/summary?${params}`, accessToken)
      .then((data) => { if (!cancelled) setSummary(data); })
      .catch(() => { if (!cancelled) setSummary(null); });
    return () => { cancelled = true; };
  }, [accessToken, mode, monthFilter, categoryFilter, salesFilter, csFilter, search]);
  useEffect(() => {
    if (!accessToken) return;
    const params = new URLSearchParams({ month: monthFilter === "all" ? currentHktMonth() : monthFilter });
    if (csFilter !== "all") params.set("cs", csFilter);
    let cancelled = false;
    apiRequest<WorkOrderClosingSummary>(`/work-orders/closing-summary?${params}`, accessToken)
      .then((data) => { if (!cancelled) setClosingSummary(data); })
      .catch(() => { if (!cancelled) setClosingSummary(null); });
    return () => { cancelled = true; };
  }, [accessToken, monthFilter, csFilter]);

  useEffect(() => {
    if (mode !== "orders" || !accessToken) return;
    apiRequest<Staff[]>("/staff?roles=cs,group_buy_cs,cs_supervisor", accessToken)
      .then(setStaff)
      .catch(() => setStaff([]));
  }, [accessToken, mode]);

  async function openAssign(row: WorkOrderRow) {
    setAssigning(row);
    setCsOwnerId(row.csOwnerId ?? "");
    try {
      const data = await apiRequest<Staff[]>("/staff?roles=cs,group_buy_cs,cs_supervisor", accessToken);
      setStaff(data);
      if (!row.csOwnerId && data[0]) setCsOwnerId(data[0].id);
    } catch {
      setStaff([]);
    }
  }

  async function assign(event: React.FormEvent) {
    event.preventDefault();
    if (!assigning || !csOwnerId) return;
    setSaving(true);
    try {
      await apiRequest(`/work-orders/${assigning.id}/assign`, accessToken, {
        method: "POST",
        body: JSON.stringify({ csOwnerId }),
      });
      setAssigning(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能安排工程。");
    } finally {
      setSaving(false);
    }
  }

  if ((mode as string) === "orders") {
    const orderMonths = Array.from(new Set([currentHktMonth(), ...rows.map((row) => row.releasedAt?.slice(0, 7)).filter((value): value is string => Boolean(value))])).sort().reverse();
    const filteredOrders = rows
      .filter((row) => monthFilter === "all" || row.releasedAt?.startsWith(monthFilter))
      .filter((row) => csFilter === "all" || (csFilter === "unassigned" ? !row.csOwnerId : row.csOwnerName === csFilter))
      .filter((row) => categoryFilter === "all" || row.categories.includes(categoryFilter))
      .filter((row) => `${row.number} ${row.invoiceNumber} ${row.customerName} ${row.phone} ${row.address ?? ""} ${row.district ?? ""} ${row.salesName ?? ""} ${row.csOwnerName ?? ""}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (b.releasedAt ?? "").localeCompare(a.releasedAt ?? ""));
    const openOrder = (orderId: string) => {
      const query = new URLSearchParams({ month: monthFilter, ownerId: csFilter, category: categoryFilter });
      nav(`/orders/${orderId}?${query.toString()}`);
    };
    return (
      <>
        <PageHead title="工程管理" />
        {summary && <WorkOrderSummaryStrip summary={summary} supervisor={isSupervisorView} monthFilter={monthFilter} />}
        {closingSummary && <WorkOrderClosingStrip summary={closingSummary} monthFilter={monthFilter} />}
        <div className="orders-filter-bar">
          <h2>工程單</h2>
          <div className="orders-filter-controls">
            <Search value={search} onChange={setSearch} placeholder="搜尋工程單、客戶、電話、地址、Sales或Invoice" />
            {["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "") && <label className="orders-filter-select"><select aria-label="跟進同事" value={csFilter} onChange={(e) => setCsFilter(e.target.value)}><option value="all">全部同事</option><option value="unassigned">未安排</option>{staff.map((member) => <option key={member.id} value={member.name}>{member.name}</option>)}</select><ChevronDown size={18} /></label>}
            <label className="orders-filter-select"><select aria-label="工程單月份" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}><option value="all">全部月份</option>{orderMonths.map((month) => <option key={month} value={month}>{month}</option>)}</select><ChevronDown size={18} /></label>
            <label className="orders-filter-select"><select aria-label="工程類別" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="all">全部類別</option><option value="self-pay">自費</option><option value="group-buy">團購</option><option value="grant-80k">8萬資助</option></select><ChevronDown size={18} /></label>
          </div>
        </div>
        <div className="orders-workspace">
          <aside className="order-rail"><div className="order-rail-head"><h2>工程單</h2></div><div className="order-rail-list">
            {filteredOrders.length === 0 ? <p className="section-empty">此月份沒有工程單。</p> : filteredOrders.map((order) => <div key={order.id} role="link" tabIndex={0} className="order-rail-row" onClick={() => openOrder(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") openOrder(order.id); }}><span className="order-rail-row-top"><strong>{order.number}</strong><span className="order-rail-dots">{order.categories.map((category) => <i key={category} className={`order-rail-dot ${category}`} title={category === "grant-80k" ? "8萬" : category === "group-buy" ? "團購" : "自費"} />)}</span></span><small className="order-rail-address">{order.address || order.district || "—"}</small><small className="order-rail-meta"><span>{order.customerName}{order.phone ? `　電：${order.phone}` : ""}</span><span>{order.csOwnerName || "未安排"}</span></small></div>)}
          </div></aside>
          <div className="workorder-main"><div className="list-panel"><Empty title="請選擇工程單" description="從左邊列表選擇工程。" /></div></div>
        </div>
      </>
    );
  }

  const months = Array.from(new Set([currentHktMonth(), ...rows.map((row) => row.releasedAt?.slice(0, 7)).filter((value): value is string => Boolean(value))])).sort().reverse();
  const salesNames = Array.from(new Set(rows.map((row) => row.salesName).filter((value): value is string => Boolean(value)))).sort();
  const csNames = Array.from(new Set(rows.map((row) => row.csOwnerName).filter((value): value is string => Boolean(value)))).sort();
  const shown = rows
    .filter((row) => monthFilter === "all" || row.releasedAt?.startsWith(monthFilter))
    .filter((row) => salesFilter === "all" || row.salesName === salesFilter)
    .filter((row) => csFilter === "all" || (csFilter === "unassigned" ? !row.csOwnerId : row.csOwnerName === csFilter))
    .filter((row) => categoryFilter === "all" || row.categories.includes(categoryFilter))
    .filter((row) => `${row.number} ${row.invoiceNumber} ${row.customerName} ${row.phone} ${row.address ?? ""} ${row.district ?? ""} ${row.salesName ?? ""} ${row.csOwnerName ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const byDate = (b.releasedAt ?? "").localeCompare(a.releasedAt ?? "");
      return sortOrder === "newest" ? byDate : -byDate;
    });

  return (
    <>
      <PageHead title={mode === "handoff" ? "工程單" : "工程管理"} />
      {summary && <WorkOrderSummaryStrip summary={summary} supervisor={isSupervisorView} monthFilter={monthFilter} monthOptions={months} onMonthChange={setMonthFilter} />}
      {closingSummary && <WorkOrderClosingStrip summary={closingSummary} monthFilter={monthFilter} />}
      <div className="list-panel">
        <div className="submission-toolbar">
          <Search value={search} onChange={setSearch} placeholder="搜尋工程單、客戶、電話、地址、Sales或Invoice" />
          <div className="submission-filters">
            <select aria-label="Sales" value={salesFilter} onChange={(e) => setSalesFilter(e.target.value)}><option value="all">全部 Sales</option>{salesNames.map((name) => <option key={name} value={name}>{name}</option>)}</select>
            <select aria-label="跟進同事" value={csFilter} onChange={(e) => setCsFilter(e.target.value)}><option value="all">全部跟進同事</option><option value="unassigned">未安排</option>{csNames.map((name) => <option key={name} value={name}>{name}</option>)}</select>
            <select aria-label="工程類別" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="all">全部類別</option><option value="self-pay">自費</option><option value="group-buy">團購</option><option value="grant-80k">8萬資助</option></select>
            <select aria-label="排序" value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}><option value="newest">最新至最舊</option><option value="oldest">最舊至最新</option></select>
          </div>
        </div>
        {loading ? <p className="muted">正在讀取工程單…</p> : error ? (
          <Empty title="未能讀取工程單" description={error} />
        ) : shown.length === 0 ? (
          <Empty title={mode === "handoff" ? "暫無待分配工程" : "暫無工程"} description="公司命脈出工程單後，會出現在這裏。" />
        ) : (
          <div className="table-scroll">
            <table className="invoice-list-table live-work-table">
              <thead>
                <tr><th>工程單號</th><th>Invoice</th><th>客戶</th><th>地址</th><th>Sales</th><th>類別</th><th>跟進同事</th><th>狀態</th><th /></tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr
                    key={row.id}
                    className="invoice-clickable-row"
                    tabIndex={0}
                    onMouseEnter={() => {
                      void apiRequest(`/work-orders/${row.id}`, accessToken).catch(() => {});
                    }}
                    onFocus={() => {
                      void apiRequest(`/work-orders/${row.id}`, accessToken).catch(() => {});
                    }}
                    onClick={() => nav(`/orders/${row.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        nav(`/orders/${row.id}`);
                      }
                    }}
                  >
                    <td><strong>{row.number}</strong><small>{row.releasedAt?.slice(0, 10)}</small></td>
                    <td>{row.invoiceNumber}</td>
                    <td><strong>{row.customerName}</strong><small>{row.district}</small></td>
                    <td>{row.address || row.district || "—"}</td>
                    <td>{row.salesName || "—"}</td>
                    <td><CategoryChips categories={row.categories as never} /></td>
                    <td>{row.csOwnerName || <span className="unassigned-tag">未安排</span>}</td>
                    <td><span className={row.status === "unassigned" ? "unassigned-status" : ""}><Badge strong={row.status === "completed"}>{workOrderStatusLabel(row)}</Badge></span></td>
                    <td>
                      <div className="table-actions">
                        {mode === "handoff" && <Button variant="ghost" onClick={(event) => { event.stopPropagation(); nav(`/orders/${row.id}`); }}>
                          查看工程單
                        </Button>}
                        <Button variant="ghost" onClick={(event) => { event.stopPropagation(); nav(`/invoices/${row.invoiceId}`); }}>
                          預覽 Invoice
                        </Button>
                        {mode === "handoff" && canAssignCs && (
                          <Button variant="primary" onClick={(event) => { event.stopPropagation(); void openAssign(row); }}>
                            {row.csOwnerName ? "更改安排" : "安排工程"}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {assigning && (
        <Dialog title="安排CS跟進" onClose={() => setAssigning(null)}>
          <form onSubmit={assign}>
            <p className="dialog-intro">選擇負責跟進 {assigning.number} 的 CS 同事。</p>
            <Field label="跟進同事" required>
              <select value={csOwnerId} onChange={(event) => setCsOwnerId(event.target.value)} required>
                <option value="">請選擇 CS 同事</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </select>
            </Field>
            <div className="dialog-actions">
              <Button type="button" onClick={() => setAssigning(null)}>取消</Button>
              <Button type="submit" variant="primary" disabled={saving || !csOwnerId}>{saving ? "儲存中…" : "確認安排"}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function LiveOrderDetailPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<WorkOrderRow[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [monthFilter, setMonthFilter] = useState(searchParams.get("month") ?? "all");
  const [csFilter, setCsFilter] = useState(searchParams.get("ownerId") ?? "all");
  const [categoryFilter, setCategoryFilter] = useState(searchParams.get("category") ?? "all");
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (!accessToken) return;
    apiRequest<WorkOrderRow[]>("/work-orders?limit=100", accessToken).then(setRows).catch(() => setRows([]));
    if (["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "")) {
      apiRequest<Staff[]>("/staff?roles=cs,group_buy_cs,cs_supervisor", accessToken).then(setStaff).catch(() => setStaff([]));
    }
  }, [accessToken, user?.role]);
  const filtered = rows
    .filter((row) => monthFilter === "all" || row.releasedAt?.startsWith(monthFilter))
    .filter((row) => csFilter === "all" || (csFilter === "unassigned" ? !row.csOwnerId : row.csOwnerName === csFilter))
    .filter((row) => categoryFilter === "all" || row.categories.includes(categoryFilter))
    .filter((row) => `${row.number} ${row.invoiceNumber} ${row.customerName} ${row.phone} ${row.address ?? ""} ${row.district ?? ""} ${row.salesName ?? ""} ${row.csOwnerName ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (b.releasedAt ?? "").localeCompare(a.releasedAt ?? ""));
  const months = Array.from(new Set(rows.map((row) => row.releasedAt?.slice(0, 7)).filter((value): value is string => Boolean(value)))).sort().reverse();
  const openOrder = (orderId: string) => {
    const query = new URLSearchParams({ month: monthFilter, ownerId: csFilter, category: categoryFilter });
    nav(`/orders/${orderId}?${query.toString()}`);
  };
  return (
    <>
      <PageHead title="工程管理" />
      <div className="orders-filter-bar"><h2>工程單</h2><div className="orders-filter-controls">
        <Search value={search} onChange={setSearch} placeholder="搜尋工程單、客戶、電話、地址、Sales或Invoice" />
        {["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "") && <label className="orders-filter-select"><select aria-label="跟進同事" value={csFilter} onChange={(e) => setCsFilter(e.target.value)}><option value="all">全部同事</option><option value="unassigned">未安排</option>{staff.map((member) => <option key={member.id} value={member.name}>{member.name}</option>)}</select></label>}
        <label className="orders-filter-select"><select aria-label="工程單月份" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}><option value="all">全部月份</option>{months.map((month) => <option key={month} value={month}>{month}</option>)}</select></label>
        <label className="orders-filter-select"><select aria-label="工程類別" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="all">全部類別</option><option value="self-pay">自費</option><option value="group-buy">團購</option><option value="grant-80k">8萬資助</option></select></label>
      </div></div>
      <div className="orders-workspace">
        <aside className="order-rail"><div className="order-rail-head"><h2>工程單</h2></div><div className="order-rail-list">{filtered.map((order) => <div key={order.id} role="link" tabIndex={0} className={`order-rail-row ${order.id === id ? "selected" : ""}`} onClick={() => openOrder(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") openOrder(order.id); }}><span className="order-rail-row-top"><strong>{order.number}</strong><span className="order-rail-dots">{order.categories.map((category) => <i key={category} className={`order-rail-dot ${category}`} />)}</span></span><small className="order-rail-address">{order.address || order.district || "—"}</small><small className="order-rail-meta"><span>{order.customerName}{order.phone ? `　電：${order.phone}` : ""}</span><span>{order.csOwnerName || "未安排"}</span></small></div>)}</div></aside>
        <div className="workorder-main"><LiveWorkOrderDetail /></div>
      </div>
    </>
  );
}

const CALENDAR_EVENT_COLORS = [
  { bg: "#88BAFF", text: "#0D1B40" },
  { bg: "#FFD29A", text: "#5A2800" },
  { bg: "#C9B8FF", text: "#2F1B5E" },
  { bg: "#A8E6C3", text: "#12452C" },
  { bg: "#FFC4D6", text: "#5C1F36" },
  { bg: "#FFE59A", text: "#4D3A00" },
];
function calendarEventColor(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return CALENDAR_EVENT_COLORS[hash % CALENDAR_EVENT_COLORS.length];
}

function formatMonthLabel(month: string) {
  const [year, value] = month.split("-");
  return `${year}年${Number(value)}月`;
}

function LiveWorkOrderCalendar({ order, assignments, extraWorks, resources }: { order: WorkOrderDetailData; assignments: Assignment[]; extraWorks: ExtraWork[]; resources: Array<{ id: string; name: string }> }) {
  const initial = (order.startDate || new Date().toISOString().slice(0, 7)).slice(0, 7);
  const [month, setMonth] = useState(initial);
  useEffect(() => { setMonth(initial); }, [order.id, initial]);
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7)) - 1;
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(days).padStart(2, "0")}`;
  const events = [
    ...assignments.map((assignment) => ({ id: assignment.id, start: assignment.startDate || "", end: assignment.endDate || assignment.startDate || "", label: `${order.lines.find((line) => assignment.lineIds.includes(line.id))?.name ?? "施工"} · ${resources.find((r) => r.id === assignment.contractorId)?.name ?? assignment.workerName}${assignment.time ? ` · ${assignment.time}` : ""}` })),
    ...extraWorks.map((extra) => ({ id: extra.id, start: extra.startDate || "", end: extra.endDate || extra.startDate || "", label: `${EXTRA_WORK_LABELS[extra.kind as keyof typeof EXTRA_WORK_LABELS] || extra.kind} · ${resources.find((r) => r.id === extra.resourceId)?.name ?? extra.name}` })),
  ].filter((event) => event.start && event.end);
  const cells: Array<string | null> = [...Array.from({ length: offset }, () => null), ...Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  const calendarStart = new Date(Date.UTC(year, monthIndex, 1 - offset));
  const dateKey = (date: Date) => date.toISOString().slice(0, 10);
  const addDays = (date: Date, amount: number) => { const next = new Date(date); next.setUTCDate(next.getUTCDate() + amount); return next; };
  const diffDays = (start: string, end: string) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);
  const weekBars = weeks.map((_, weekIndex) => {
    const weekStart = dateKey(addDays(calendarStart, weekIndex * 7));
    const weekEnd = dateKey(addDays(calendarStart, weekIndex * 7 + 6));
    const bars = events.map((event) => {
      const start = [event.start, weekStart, monthStart].sort().at(-1)!;
      const end = [event.end, weekEnd, monthEnd].sort()[0]!;
      if (start > end) return null;
      const startCol = diffDays(weekStart, start);
      const endCol = diffDays(weekStart, end);
      if (startCol < 0 || endCol > 6) return null;
      return { event, startCol, endCol };
    }).filter((bar): bar is { event: (typeof events)[number]; startCol: number; endCol: number } => Boolean(bar)).sort((a, b) => a.startCol - b.startCol || b.endCol - a.endCol);
    const laneEnds: number[] = [];
    return bars.map((bar) => { let lane = laneEnds.findIndex((last) => last < bar.startCol); if (lane < 0) lane = laneEnds.length; laneEnds[lane] = bar.endCol; return { ...bar, lane }; });
  });
  const moveMonth = (delta: number) => { const next = new Date(year, monthIndex + delta, 1); setMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`); };
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="calendar-card" aria-label="工程日曆">
      <header className="calendar-head"><div><span>工程日曆</span><strong>{formatMonthLabel(month)}</strong></div><div className="calendar-nav"><button type="button" onClick={() => moveMonth(-1)} aria-label="上一個月"><ChevronLeft size={20} /></button><button type="button" onClick={() => moveMonth(1)} aria-label="下一個月"><ChevronRight size={20} /></button></div></header>
      <div className="calendar-weekdays">{["一","二","三","四","五","六","日"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid">{weeks.map((week, weekIndex) => <div className="calendar-week" key={`week-${weekIndex}`} style={{ minHeight: `${Math.max(64, 30 + weekBars[weekIndex].length * 22 + 8)}px` }}><div className="calendar-week-days">{week.map((date, index) => date ? <div key={date} className={`calendar-cell ${order.startDate && order.endDate && date >= order.startDate && date <= order.endDate ? "in-period" : ""} ${date === today ? "today" : ""}`}><span>{Number(date.slice(-2))}</span></div> : <div className="calendar-empty" key={`empty-${weekIndex}-${index}`} />)}</div>{weekBars[weekIndex].length > 0 && <div className="calendar-week-events">{weekBars[weekIndex].map((bar) => <div className="calendar-event-slot" key={`${bar.event.id}-${weekIndex}`} style={{ gridColumn: `${bar.startCol + 1} / span ${bar.endCol - bar.startCol + 1}`, gridRow: bar.lane + 1 }}><div className="calendar-event-bar" title={bar.event.label} style={{ background: calendarEventColor(bar.event.id).bg, color: calendarEventColor(bar.event.id).text }}>{bar.event.label}</div></div>)}</div>}</div>)}</div>
    </section>
  );
}

export function LiveWorkOrderDetail() {
  const { id = "" } = useParams();
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [order, setOrder] = useState<WorkOrderDetailData | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [workerName, setWorkerName] = useState("");
  const [assignmentContractorId, setAssignmentContractorId] = useState("");
  const [resourceOptions, setResourceOptions] = useState<Array<{ id: string; name: string; specialty: string | null; feeMode: string | null; feeAmount: number }>>([]);
  const [trade, setTrade] = useState("");
  const [assignmentStart, setAssignmentStart] = useState("");
  const [assignmentEnd, setAssignmentEnd] = useState("");
  const [assignmentTime, setAssignmentTime] = useState("");
  const [assignmentLineIds, setAssignmentLineIds] = useState<string[]>([]);
  const [materialItem, setMaterialItem] = useState("");
  const [materialCustom, setMaterialCustom] = useState("");
  const [materialAmount, setMaterialAmount] = useState("");
  const [assignmentNotes, setAssignmentNotes] = useState("");
  const [fee, setFee] = useState("");
  const [assignmentFeeMode, setAssignmentFeeMode] = useState<"project60" | "daily" | "fixed" | "custom">("project60");
  const [projectCommissionEnabled, setProjectCommissionEnabled] = useState(false);
  const [projectCommissionAmount, setProjectCommissionAmount] = useState("");
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [deductions, setDeductions] = useState<Deduction[]>([]);
  const [deductionName, setDeductionName] = useState("");
  const [deductionAmount, setDeductionAmount] = useState("");
  const [deductionNotes, setDeductionNotes] = useState("");
  const [deductionSaving, setDeductionSaving] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selectedPhotoId, setSelectedPhotoId] = useState("");
  const [photoSaving, setPhotoSaving] = useState(false);
  const [extraWorks, setExtraWorks] = useState<ExtraWork[]>([]);
  const [extraKind, setExtraKind] = useState("measure");
  const [extraName, setExtraName] = useState("");
  const [extraStart, setExtraStart] = useState("");
  const [extraEnd, setExtraEnd] = useState("");
  const [extraPrice, setExtraPrice] = useState("");
  const [extraNotes, setExtraNotes] = useState("");
  const [extraSaving, setExtraSaving] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [editingAssignmentId, setEditingAssignmentId] = useState("");
  const [extraOpen, setExtraOpen] = useState(false);
  const [editingExtraId, setEditingExtraId] = useState("");
  const [extraResourceId, setExtraResourceId] = useState("");
  const [extraSupplierId, setExtraSupplierId] = useState("");
  const [extraCategory, setExtraCategory] = useState("");
  const [supplierOptions, setSupplierOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [addLineOpen, setAddLineOpen] = useState(false);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceCategory, setServiceCategory] = useState("全部");
  const [freeForm, setFreeForm] = useState({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
  const [addLineSaving, setAddLineSaving] = useState(false);
  const [deductOpen, setDeductOpen] = useState(false);
  const [deductLineId, setDeductLineId] = useState("");
  const [deductAmount, setDeductAmount] = useState("");
  const [deductReason, setDeductReason] = useState("");
  const [deductSaving, setDeductSaving] = useState(false);
  const [deductError, setDeductError] = useState("");
  const [finalOpen, setFinalOpen] = useState(false);
  const [finalAmount, setFinalAmount] = useState("");
  const [finalDate, setFinalDate] = useState(todayHktDate);
  const [finalMethod, setFinalMethod] = useState("fps");
  const [finalAccount, setFinalAccount] = useState<string>(FINAL_BANK_ACCOUNTS.fps[0]);
  const [finalCustody, setFinalCustody] = useState<"company" | "sales">("company");
  const [finalSource, setFinalSource] = useState<"customer" | "contractor" | "other">("customer");
  const [finalReference, setFinalReference] = useState("");
  const [finalNotes, setFinalNotes] = useState("");
  const [finalProofFileId, setFinalProofFileId] = useState("");
  const [finalProofName, setFinalProofName] = useState("");
  const [finalProofUploading, setFinalProofUploading] = useState(false);
  const [finalSaving, setFinalSaving] = useState(false);
  const [finalNotice, setFinalNotice] = useState("");
  const [finalError, setFinalError] = useState("");


  useEffect(() => {
    if (!accessToken) return;
    Promise.all([
      apiRequest<Array<{ id: string; name: string; specialty: string | null; feeMode: string | null; feeAmount: number }>>("/contractors", accessToken).catch(() => []),
      apiRequest<Array<{ id: string; name: string }>>("/suppliers", accessToken).catch(() => []),
    ]).then(([resources, suppliers]) => {
      setResourceOptions(resources.filter((item) => item.name));
      setSupplierOptions(suppliers);
    });
  }, [accessToken]);

  async function loadExtraWorks() {
    if (!accessToken) return;
    try {
      setExtraWorks(
        await apiRequest<ExtraWork[]>(`/work-orders/${id}/extra-works`, accessToken),
      );
    } catch {
      setExtraWorks([]);
    }
  }

  async function loadPhotos() {
    if (!accessToken) return;
    try {
      setPhotos(await apiRequest<Photo[]>(`/work-orders/${id}/photos`, accessToken));
    } catch {
      setPhotos([]);
    }
  }

  async function loadDeductions() {
    if (!accessToken) return;
    try {
      setDeductions(
        await apiRequest<Deduction[]>(`/work-orders/${id}/deductions`, accessToken),
      );
    } catch {
      setDeductions([]);
    }
  }

  async function loadAssignments() {
    if (!accessToken) return;
    try {
      setAssignments(
        await apiRequest<Assignment[]>(`/work-orders/${id}/assignments`, accessToken),
      );
    } catch {
      setAssignments([]);
    }
  }

  useEffect(() => {
    if (!photos.some((photo) => photo.id === selectedPhotoId)) {
      setSelectedPhotoId(photos[0]?.id ?? "");
    }
  }, [photos, selectedPhotoId]);

  async function load() {
    try {
      const data = await apiRequest<WorkOrderDetailData>(`/work-orders/${id}`, accessToken);
      setOrder(data);
      setStartDate(data.startDate ?? "");
      setEndDate(data.endDate ?? "");
      setNotes(data.notes ?? "");
      await loadAssignments();
      await loadDeductions();
      await loadPhotos();
      await loadExtraWorks();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能讀取工程單。");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, id]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const updated = await apiRequest<WorkOrderDetailData>(`/work-orders/${id}`, accessToken, {
        method: "PATCH",
        body: JSON.stringify({
          startDate: startDate || null,
          endDate: endDate || null,
          notes: notes || null,
          status: order?.status === "assigned" ? "in_progress" : undefined,
        }),
      });
      setOrder(updated);
      setDateOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能儲存工程。");
    } finally {
      setSaving(false);
    }
  }

  async function addAssignment(event: React.FormEvent) {
    event.preventDefault();
    if (!workerName.trim()) {
      setAssignmentError("請選擇執行師傅。");
      return;
    }
    setAssignmentError("");
    setAssignmentSaving(true);
    try {
      if (editingAssignmentId) {
        await apiRequest(`/work-orders/${id}/assignments/${editingAssignmentId}`, accessToken, { method: "DELETE" });
      }
      await apiRequest(`/work-orders/${id}/assignments`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          contractorId: assignmentContractorId && assignmentContractorId !== "__free__" ? assignmentContractorId : undefined,
          workerName: workerName.trim(),
          trade: trade.trim() || undefined,
          startDate: assignmentStart || undefined,
          endDate: assignmentEnd || undefined,
          time: assignmentTime || undefined,
          lineIds: assignmentLineIds,
          feeCents: Math.round((Number(fee) || 0) * 100),
          feeMode: assignmentFeeMode,
          projectCommissionEnabled,
          projectCommissionCents: projectCommissionEnabled ? Math.round((Number(projectCommissionAmount) || 0) * 100) : 0,
          materialDeductionItem: materialItem === "新增項目" ? (materialCustom.trim() || "新增項目") : (materialItem || undefined),
          materialDeductionAmountCents: Math.round((Number(materialAmount) || 0) * 100),
          notes: assignmentNotes.trim() || undefined,
        }),
      });
      setWorkerName("");
      setTrade("");
      setAssignmentContractorId("");
      setAssignmentFeeMode("project60");
      setProjectCommissionEnabled(false);
      setProjectCommissionAmount("");
      setAssignmentStart("");
      setAssignmentEnd("");
      setFee("");
      setAssignmentLineIds([]);
      setAssignmentOpen(false);
      setEditingAssignmentId("");
      await loadAssignments();
      await loadDeductions();
      await loadPhotos();
      await loadExtraWorks();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能新增施工安排。");
    } finally {
      setAssignmentSaving(false);
    }
  }

  async function removeAssignment(assignmentId: string) {
    try {
      await apiRequest(`/work-orders/${id}/assignments/${assignmentId}`, accessToken, {
        method: "DELETE",
      });
      await loadAssignments();
      await loadDeductions();
      await loadPhotos();
      await loadExtraWorks();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能移除施工安排。");
    }
  }

  async function addDeduction(event: React.FormEvent) {
    event.preventDefault();
    if (!deductionName.trim()) return;
    setDeductionSaving(true);
    try {
      await apiRequest(`/work-orders/${id}/deductions`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          name: deductionName.trim(),
          amountCents: Math.round((Number(deductionAmount) || 0) * 100),
          notes: deductionNotes.trim() || undefined,
        }),
      });
      setDeductionName("");
      setDeductionAmount("");
      setDeductionNotes("");
      await loadDeductions();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能新增材料扣減。");
    } finally {
      setDeductionSaving(false);
    }
  }

  async function removeDeduction(deductionId: string) {
    try {
      await apiRequest(`/work-orders/${id}/deductions/${deductionId}`, accessToken, {
        method: "DELETE",
      });
      await loadDeductions();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能移除材料扣減。");
    }
  }

  async function uploadPhoto(file: File) {
    if (!accessToken) return;
    setPhotoSaving(true);
    try {
      const data = new FormData();
      data.append("photo", file);
      await apiUpload(`/work-orders/${id}/photos`, accessToken, data);
      await loadPhotos();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "相片上載失敗。");
    } finally {
      setPhotoSaving(false);
    }
  }

  async function removePhoto(photoId: string) {
    try {
      await apiRequest(`/work-orders/${id}/photos/${photoId}`, accessToken, {
        method: "DELETE",
      });
      await loadPhotos();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能移除相片。");
    }
  }

  async function addExtraWork(event: React.FormEvent) {
    event.preventDefault();
    if (!extraName.trim()) return;
    setExtraSaving(true);
    try {
      if (editingExtraId) {
        await apiRequest(`/work-orders/${id}/extra-works/${editingExtraId}`, accessToken, { method: "DELETE" });
      }
      await apiRequest(`/work-orders/${id}/extra-works`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          kind: extraKind,
          name: extraName.trim(),
          resourceId: extraResourceId || undefined,
          supplierId: extraSupplierId || undefined,
          category: extraCategory.trim() || undefined,
          startDate: extraStart || undefined,
          endDate: extraEnd || undefined,
          priceCents: Math.round((Number(extraPrice) || 0) * 100),
          notes: extraNotes.trim() || undefined,
        }),
      });
      setExtraName("");
      setExtraStart("");
      setExtraEnd("");
      setExtraPrice("");
      setExtraResourceId("");
      setExtraSupplierId("");
      setExtraCategory("");
      setExtraNotes("");
      await loadExtraWorks();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能新增額外工程。");
    } finally {
      setExtraSaving(false);
    }
  }

  async function removeExtraWork(extraWorkId: string) {
    try {
      await apiRequest(`/work-orders/${id}/extra-works/${extraWorkId}`, accessToken, {
        method: "DELETE",
      });
      await loadExtraWorks();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能移除額外工程。");
    }
  }

  async function complete() {
    if (!confirm("確認標記此工程為完成？")) return;
    setSaving(true);
    try {
      const completed = await apiRequest<WorkOrderDetailData>(
        `/work-orders/${id}/complete`,
        accessToken,
        { method: "POST" },
      );
      setOrder(completed);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能完成工程。");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!assignmentOpen || assignmentFeeMode !== "project60" || !order) return;
    const selected = assignmentLineIds.length
      ? order.lines.filter((line) => assignmentLineIds.includes(line.id))
      : [];
    const baseCents = selected.reduce((sum, line) => sum + line.amountCents, 0);
    setFee(String(Math.round(baseCents * 0.6) / 100));
  }, [assignmentOpen, assignmentFeeMode, assignmentLineIds, order]);

  function openFinalPayment() {
    if (!order) return;
    const outstanding = Math.max(0, order.invoice.totalCents - order.invoice.validPaidCents);
    if (outstanding <= 0) return;
    setFinalAmount(String(outstanding / 100));
    setFinalDate(todayHktDate());
    setFinalMethod("fps");
    setFinalAccount(FINAL_BANK_ACCOUNTS.fps[0]);
    setFinalCustody("company");
    setFinalSource("customer");
    setFinalReference("");
    setFinalNotes("");
    setFinalProofFileId("");
    setFinalProofName("");
    setFinalError("");
    setFinalNotice("");
    setFinalOpen(true);
  }

  async function uploadFinalProof(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !accessToken || !order) return;
    setFinalProofUploading(true);
    setFinalError("");
    try {
      const data = new FormData();
      data.append("file", file);
      const uploaded = await apiUpload<{ id: string; filename: string }>(`/invoices/${order.invoice.id}/proofs`, accessToken, data);
      setFinalProofFileId(uploaded.id);
      setFinalProofName(uploaded.filename);
    } catch (e) {
      setFinalError(e instanceof ApiError ? e.message : "上載入數單失敗。");
    } finally {
      setFinalProofUploading(false);
      event.target.value = "";
    }
  }

  async function submitFinalPayment(event: React.FormEvent) {
    event.preventDefault();
    if (!order) return;
    const amountCents = Math.round((Number(finalAmount) || 0) * 100);
    if (amountCents <= 0 || amountCents > outstandingCents) {
      setFinalError("收款金額不可超過尚欠尾數。");
      return;
    }
    setFinalSaving(true);
    setFinalError("");
    try {
      await apiRequest(`/work-orders/${id}/final-payment`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          amountCents,
          method: finalMethod,
          paymentAccount: finalAccount || undefined,
          custody: finalCustody,
          paidAt: finalDate,
          reference: finalReference.trim() || undefined,
          notes: finalNotes.trim() || undefined,
          proofFileId: finalProofFileId || undefined,
          collectionSource: finalSource,
        }),
      });
      setFinalOpen(false);
      setFinalNotice("已登記尾數收款，待財務核對後會自動 closing。");
      await load();
    } catch (e) {
      setFinalError(e instanceof ApiError ? e.message : "未能登記尾數收款。");
    } finally {
      setFinalSaving(false);
    }
  }

  if (!order) return <p className="muted">正在讀取工程單…</p>;
  const canAddInvoiceLine = ["admin", "invoice_clerk", "cs", "group_buy_cs", "cs_supervisor"].includes(user?.role ?? "");
  const canEdit = ["cs", "group_buy_cs", "cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "");
  const canCollectFinal = ["cs", "group_buy_cs", "cs_supervisor", "admin"].includes(user?.role ?? "");
  const outstandingCents = Math.max(0, order.invoice.totalCents - order.invoice.validPaidCents);

  async function openAddLine() {
    setAddLineOpen(true);
    setServiceSearch("");
    setServiceCategory("全部");
    setFreeForm({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
    if (!services.length && accessToken) {
      try { setServices(await apiRequest<ServiceOption[]>("/services", accessToken)); } catch { setServices([]); }
    }
  }

  async function submitInvoiceLine(line: {
    serviceId?: string;
    name: string;
    quantity: number;
    unit: string;
    unitPriceCents: number;
    amountCents: number;
    notes?: string;
  }) {
    if (!order || !accessToken) return;
    if (!line.name.trim() || !Number.isFinite(line.quantity) || line.quantity <= 0 || line.unitPriceCents < 0) {
      setError("請填寫有效工程名稱、數量及單價。");
      return;
    }
    setAddLineSaving(true);
    setError("");
    try {
      const fresh = await apiRequest<WorkOrderDetailData>(`/work-orders/${id}`, accessToken);
      const current = await apiRequest<import("../api/client").InvoiceDetailData>(`/invoices/${fresh.invoice.id}`, accessToken);
      const existingLines = current.lines.map((existing) => ({
        serviceId: existing.serviceId ?? undefined,
        name: existing.name,
        position: existing.position ?? undefined,
        quantity: Number(existing.quantity),
        unit: existing.unit,
        unitPriceCents: existing.unitPriceCents,
        amountCents: existing.amountCents,
        measure: existing.measure ?? undefined,
        length: existing.length ?? undefined,
        width: existing.width ?? undefined,
        dimensionUnit: existing.dimensionUnit ?? undefined,
        ...(existing.priceAdjustmentCents ? { manualAmountCents: existing.amountCents } : {}),
        ...(existing.priceAdjustmentReason ? { manualAmountReason: existing.priceAdjustmentReason } : {}),
        showReasonOnInvoice: existing.showReasonOnInvoice,
        notes: existing.notes ?? undefined,
        autoCreateService: existing.autoCreateService,
        commissionExcludedForSales: existing.commissionExcludedForSales,
        ...(existing.variationKind ? { variationKind: existing.variationKind } : {}),
      }));
      const plan = current.paymentStatus?.installments.map((stage) => ({ label: stage.label, percentage: stage.percentage }));
      await apiRequest(`/invoices/${fresh.invoice.id}/amendments`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          date: current.createdAt.slice(0, 10),
          salesName: current.salesName ?? undefined,
          supervisorName: current.supervisorName ?? undefined,
          team: current.team ?? null,
          isAdditional: current.isAdditional ?? false,
          parentInvoiceId: current.parentInvoiceId ?? null,
          categories: current.categories,
          discountCents: current.discountCents ?? 0,
          paymentPlan: plan,
          expectedVersion: current.currentVersion,
          discountRate: Number(current.discountRate ?? 1),
          grant: current.categories.includes("grant-80k")
            ? { applicationNumber: current.grantApplicationNumber ?? undefined, approvedAmountCents: current.grantApprovedAmountCents ?? undefined }
            : undefined,
          customer: {
            name: current.customer.name,
            phone: current.customer.phone,
            whatsapp: current.customer.whatsapp ?? undefined,
            contactName: current.customer.contactName ?? undefined,
            contactPhone: current.customer.contactPhone ?? undefined,
            address: current.customer.address ?? undefined,
            district: current.customer.district ?? undefined,
          },
          lines: [
            ...existingLines,
            {
              serviceId: line.serviceId,
              name: line.name.trim(),
              quantity: line.quantity,
              unit: line.unit.trim() || "項",
              unitPriceCents: line.unitPriceCents,
              amountCents: line.amountCents,
              notes: line.notes,
              autoCreateService: !line.serviceId,
              commissionExcludedForSales: true,
            },
          ],
          reason: `工程部新增工程：${line.name.trim()}`,
        }),
      });
      setAddLineOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能新增工程項目。");
    } finally {
      setAddLineSaving(false);
    }
  }

  function openDeduct() {
    const first = order?.lines.find((line) => line.amountCents > 0 && line.variationKind !== "deduction");
    setDeductLineId(first?.id ?? "");
    setDeductAmount(first ? String(first.amountCents / 100) : "");
    setDeductReason("");
    setDeductError("");
    setDeductOpen(true);
  }

  async function submitDeduction(event: React.FormEvent) {
    event.preventDefault();
    if (!order || !accessToken) return;
    const amountCents = Math.round((Number(deductAmount) || 0) * 100);
    if (!deductLineId || amountCents <= 0 || !deductReason.trim()) {
      setDeductError("請選擇項目、輸入扣減金額及原因。");
      return;
    }
    setDeductSaving(true);
    setDeductError("");
    try {
      const fresh = await apiRequest<WorkOrderDetailData>(`/work-orders/${id}`, accessToken);
      const current = await apiRequest<import("../api/client").InvoiceDetailData>(`/invoices/${fresh.invoice.id}`, accessToken);
      const source = current.lines.find((line) => line.id === deductLineId && line.amountCents > 0 && (line.variationKind ?? null) !== "deduction");
      if (!source) {
        setDeductError("找不到可扣減的項目，請重新載入工程單。");
        return;
      }
      if (amountCents > source.amountCents) {
        setDeductError("扣減金額不可大於該項目金額。");
        return;
      }
      const existingLines = current.lines.map((existing) => ({
        serviceId: existing.serviceId ?? undefined,
        name: existing.name,
        position: existing.position ?? undefined,
        quantity: Number(existing.quantity),
        unit: existing.unit,
        unitPriceCents: existing.unitPriceCents,
        amountCents: existing.amountCents,
        measure: existing.measure ?? undefined,
        length: existing.length ?? undefined,
        width: existing.width ?? undefined,
        dimensionUnit: existing.dimensionUnit ?? undefined,
        ...(existing.priceAdjustmentCents ? { manualAmountCents: existing.amountCents } : {}),
        ...(existing.priceAdjustmentReason ? { manualAmountReason: existing.priceAdjustmentReason } : {}),
        showReasonOnInvoice: existing.showReasonOnInvoice,
        notes: existing.notes ?? undefined,
        autoCreateService: existing.autoCreateService,
        commissionExcludedForSales: existing.commissionExcludedForSales,
        ...(existing.variationKind ? { variationKind: existing.variationKind } : {}),
      }));
      const plan = current.paymentStatus?.installments.map((stage) => ({ label: stage.label, percentage: stage.percentage }));
      await apiRequest(`/invoices/${fresh.invoice.id}/amendments`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          date: current.createdAt.slice(0, 10),
          salesName: current.salesName ?? undefined,
          supervisorName: current.supervisorName ?? undefined,
          team: current.team ?? null,
          isAdditional: current.isAdditional ?? false,
          parentInvoiceId: current.parentInvoiceId ?? null,
          categories: current.categories,
          discountCents: current.discountCents ?? 0,
          paymentPlan: plan,
          expectedVersion: current.currentVersion,
          discountRate: Number(current.discountRate ?? 1),
          grant: current.categories.includes("grant-80k")
            ? { applicationNumber: current.grantApplicationNumber ?? undefined, approvedAmountCents: current.grantApprovedAmountCents ?? undefined }
            : undefined,
          customer: {
            name: current.customer.name,
            phone: current.customer.phone,
            whatsapp: current.customer.whatsapp ?? undefined,
            contactName: current.customer.contactName ?? undefined,
            contactPhone: current.customer.contactPhone ?? undefined,
            address: current.customer.address ?? undefined,
            district: current.customer.district ?? undefined,
          },
          lines: [
            ...existingLines,
            {
              name: `工程後減：${source.name}`,
              quantity: 1,
              unit: source.unit || "項",
              unitPriceCents: -amountCents,
              notes: deductReason.trim(),
              variationKind: "deduction",
              commissionExcludedForSales: Boolean(source.commissionExcludedForSales),
            },
          ],
          reason: `工程部後減工程：${source.name}`,
        }),
      });
      setDeductOpen(false);
      await load();
    } catch (e) {
      setDeductError(e instanceof ApiError ? e.message : "未能扣減工程項目。");
    } finally {
      setDeductSaving(false);
    }
  }

  async function addServiceToInvoice(service: ServiceOption) {
    await submitInvoiceLine({
      serviceId: service.id,
      name: service.name,
      quantity: 1,
      unit: service.unit,
      unitPriceCents: service.priceCents,
      amountCents: service.priceCents,
    });
  }

  async function addCustomToInvoice() {
    const quantity = Number(freeForm.quantity) || 0;
    const amountCents = Math.round((Number(freeForm.price) || 0) * 100);
    if (!freeForm.name.trim() || quantity <= 0 || amountCents <= 0) return;
    await submitInvoiceLine({
      name: freeForm.name,
      quantity,
      unit: freeForm.unit.trim() || "項",
      unitPriceCents: Math.round(amountCents / quantity),
      amountCents,
      notes: freeForm.notes.trim() || undefined,
    });
  }

  const serviceCategories = ["全部", ...new Set(services.map((service) => service.category))];
  const filteredServices = services.filter((service) =>
    (serviceCategory === "全部" || service.category === serviceCategory)
    && `${service.name}${service.code}`.includes(serviceSearch),
  );

  const assignedByLine = new Map(assignments.flatMap((assignment) => (assignment.lineIds ?? []).map((lineId) => [lineId, assignment] as const)));
  const totalCostCents = assignments.reduce((sum, assignment) => sum + assignment.feeCents - assignment.materialDeductionAmountCents + (assignment.projectCommissionEnabled ? assignment.projectCommissionCents : 0), 0) + extraWorks.reduce((sum, work) => sum + work.priceCents, 0);
  const unassignedCount = order.lines.filter((line) => line.variationKind !== "deduction" && !assignedByLine.has(line.id)).length;

  function openAssignment(lineId = "", assignment?: Assignment) {
    setAssignmentError("");
    setEditingAssignmentId(assignment?.id ?? "");
    setAssignmentContractorId(assignment?.contractorId ?? (assignment ? "__free__" : ""));
    setWorkerName(assignment?.workerName ?? "");
    setTrade(assignment?.trade ?? "");
    setAssignmentStart(assignment?.startDate ?? startDate ?? "");
    setAssignmentEnd(assignment?.endDate ?? endDate ?? "");
    setAssignmentTime(assignment?.time ?? "");
    setAssignmentLineIds(assignment?.lineIds ?? (lineId ? [lineId] : []));
    setMaterialItem(assignment?.materialDeductionItem ?? "");
    setMaterialCustom("");
    setMaterialAmount(assignment?.materialDeductionAmountCents ? String(assignment.materialDeductionAmountCents / 100) : "");
    setAssignmentNotes(assignment?.notes ?? "");
    setFee(assignment ? String(assignment.feeCents / 100) : "");
    setAssignmentFeeMode(assignment?.feeMode ?? "project60");
    setProjectCommissionEnabled(assignment?.projectCommissionEnabled ?? false);
    setProjectCommissionAmount(assignment?.projectCommissionCents ? String(assignment.projectCommissionCents / 100) : "");
    setAssignmentOpen(true);
  }
  function openExtra(kind = "measure", extra?: ExtraWork) {
    setEditingExtraId(extra?.id ?? "");
    setExtraKind(kind);
    setExtraName(extra?.name ?? "");
    setExtraResourceId(extra?.resourceId ?? "");
    setExtraSupplierId(extra?.supplierId ?? "");
    setExtraCategory(extra?.category ?? "");
    setExtraStart(extra?.startDate ?? startDate ?? "");
    setExtraEnd(extra?.endDate ?? endDate ?? "");
    setExtraPrice(extra ? String(extra.priceCents / 100) : "");
    setExtraNotes(extra?.notes ?? "");
    setExtraOpen(true);
  }

  if (error) return <Empty title="未能讀取工程單" description={error} />;
  return (
    <>
      <div className="wo-detail-head">
        <div className="wo-title">
          <div className="wo-number-line">
            <h1>{order.number}</h1>
            <CategoryChips categories={order.invoice.categories as never} />
            {order.status === "completed" && <Badge strong>{workOrderStatusLabel(order)}</Badge>}
          </div>
          <button type="button" className="wo-invoice-print" onClick={() => nav(`/documents/invoice/${order.invoice.id}`)}>
            <span>INV-{order.invoice.number}</span>
            <Printer size={18} />
          </button>
        </div>
        <div className="wo-date-summary">
          <span>工程時間</span>
          <strong>由 {startDate || "—"} 至 {endDate || "—"}</strong>
          {canEdit && order.status !== "completed" && <button type="button" className="wo-edit-date" aria-label="修改工程日期" onClick={() => setDateOpen(true)}><PenLine size={18} /></button>}
        </div>
      </div>
      {order.invoice.categories.includes("grant-80k") && (
        <div className="wo-grant-card">
          <div className="wo-grant-badge">8萬</div>
          <div className="wo-grant-info"><span>8萬資助批核</span><strong>{order.invoice.grantApplicationNumber ? `申請編號：${order.invoice.grantApplicationNumber}` : "待政府批核"}</strong></div>
          <div className="wo-grant-amount"><span>政府批核金額</span><strong>{order.invoice.grantApprovedAmountCents ? money(order.invoice.grantApprovedAmountCents / 100) : "—"}</strong></div>
        </div>
      )}
      <div className="wo-customer-row">
        <div><span>聯絡人</span><strong>{order.customer.name}</strong></div>
        <div><span>聯絡電話</span><strong>{order.customer.phone || "—"}</strong></div>
        <div className="wo-customer-address"><span>工程地址</span><strong>{order.customer.address || order.customer.district || "—"}</strong></div>
      </div>
      <LiveWorkOrderCalendar order={order} assignments={assignments} extraWorks={extraWorks} resources={resourceOptions} />
      <Section title="工程內容" action={order.status !== "completed" ? <div className="section-actions">{canAddInvoiceLine && <Button onClick={() => void openAddLine()}><Plus size={18} /> 新增工程</Button>}{canAddInvoiceLine && <Button onClick={openDeduct}>扣減工程</Button>}{canEdit && <Button variant="primary" onClick={() => openExtra()}><Plus size={18} /> 額外工程</Button>}</div> : undefined}>
        <div className="table-scroll engineering-table-wrap">
          <table className="engineering-table">
            <thead><tr><th>工程項目</th><th>規格</th><th>執行師傅</th><th>師傅收費</th><th>工程時間</th><th>項目價錢</th><th>操作</th></tr></thead>
            <tbody>
              {order.lines.map((line) => {
                const assignment = assignedByLine.get(line.id);
                const cost = assignment ? assignment.feeCents - assignment.materialDeductionAmountCents : 0;
                return (
                  <tr key={line.id}>
                    <td><strong>{line.name}</strong><small>{line.position || "—"}{line.productStyleText ? ` · ${line.productStyleText}` : ""}</small></td>
                    <td>{line.quantity} {line.unit}</td>
                    <td>{assignment ? <>{resourceOptions.find((item) => item.id === assignment.contractorId)?.name ?? assignment.workerName}<small>{assignment.trade || "—"}</small></> : "—"}</td>
                    <td>{assignment ? <><strong className="resource-fee-mode">{money(cost / 100)}</strong><small>{assignment.materialDeductionItem ? `扣減 ${assignment.materialDeductionItem} −${money(assignment.materialDeductionAmountCents / 100)}` : "施工成本"}</small></> : "—"}</td>
                    <td>{assignment ? <div className="engineering-date-stack"><span>{assignment.startDate || "—"}</span><small>至</small><span>{assignment.endDate || "—"}</span>{assignment.time && <small>{assignment.time}</small>}</div> : "—"}</td>
                    <td><strong className="resource-fee-mode">{money(line.amountCents / 100)}</strong></td>
                    <td><div className="engineering-row-actions">{canEdit && order.status !== "completed" && line.variationKind !== "deduction" && <Button variant={assignment ? "secondary" : "primary"} onClick={() => openAssignment(line.id, assignment)}>{assignment ? "更改" : "安排"}</Button>}</div></td>
                  </tr>
                );
              })}
              {extraWorks.map((work) => <tr key={work.id} className="extra-work-row"><td><strong>{EXTRA_WORK_LABELS[work.kind as keyof typeof EXTRA_WORK_LABELS] || work.kind}</strong><small>額外工程</small></td><td>—</td><td>{resourceOptions.find((item) => item.id === work.resourceId)?.name || supplierOptions.find((item) => item.id === work.supplierId)?.name || "—"}{work.category && <small>{work.category}</small>}</td><td><strong className="resource-fee-mode">{work.priceCents ? money(work.priceCents / 100) : "免費"}</strong><small>自訂收費</small></td><td>{work.startDate || "—"} 至 {work.endDate || "—"}</td><td>—</td><td><div className="engineering-row-actions">{canEdit && order.status !== "completed" && <Button variant="ghost" onClick={() => openExtra(work.kind, work)}>更改</Button>}</div></td></tr>)}
            </tbody>
          </table>
        </div>
      </Section>
      <section className="cost-summary" aria-label="成本總和">
        <div className="cost-summary-head"><div><h2>成本總和</h2><p>只計已安排工程及額外工程；未安排工程未計入成本。</p></div><span>未安排 {unassignedCount} 項</span></div>
        <div className="cost-summary-grid">
          <div><span>發票總額</span><strong>{money(order.invoice.totalCents / 100)}</strong></div>
          <div><span>成本支出總和</span><strong>{money(totalCostCents / 100)}</strong></div>
          <div><span>成本比率</span><strong>{order.invoice.totalCents ? ((totalCostCents / order.invoice.totalCents) * 100).toFixed(1) : "0.0"}%</strong></div>
          <div><span>淨賺</span><strong className={order.invoice.totalCents - totalCostCents < 0 ? "negative" : ""}>{money((order.invoice.totalCents - totalCostCents) / 100)}</strong></div>
        </div>
      </section>
      <Section title="現場環境" action={canEdit && order.status !== "completed" ? <label className="site-photo-upload"><Plus size={20} />{photoSaving ? "上載中…" : "上載現場圖片"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoSaving} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.target.value = ""; }} /></label> : undefined}>
        {photos.length === 0 ? <p className="section-empty">尚未上載現場環境圖片。</p> : (
          <>
            {(() => { const selected = photos.find((photo) => photo.id === selectedPhotoId) ?? photos[0]; return selected?.url ? <button type="button" className="site-photo-large" onClick={() => window.open(selected.url!, "_blank")}><img src={selected.url} alt={selected.filename} className="site-photo-image" /></button> : null; })()}
            <div className="site-photo-grid">{photos.map((photo) => <button type="button" key={photo.id} className={`site-photo-thumb ${photo.id === (selectedPhotoId || photos[0]?.id) ? "selected" : ""}`} onClick={() => setSelectedPhotoId(photo.id)} aria-label={`預覽 ${photo.filename}`}>{photo.url ? <img src={photo.url} alt={photo.filename} /> : null}</button>)}</div>
          </>
        )}
      </Section>
      <Section title="收尾數">
        <div className="closing-summary-grid">
          <div><span>Invoice 總額</span><strong>{money(order.invoice.totalCents / 100)}</strong></div>
          <div><span>已核有效收款</span><strong>{money(order.invoice.validPaidCents / 100)}</strong></div>
          <div><span>尚欠尾數</span><strong>{money(outstandingCents / 100)}</strong></div>
          <div><span>收尾狀態</span><strong>{order.closedAt ? "已 closing" : order.status === "completed" ? "工程完成・待收尾數" : "工程未完成"}</strong></div>
        </div>
        <div className="closing-lifecycle">
          <span>發出工程單：{order.releasedAt?.slice(0, 10) || "—"}</span>
          <span>工程完成：{order.completedAt?.slice(0, 10) || "—"}</span>
          <span>收尾 closing：{order.closedAt?.slice(0, 10) || "—"}</span>
        </div>
        {finalNotice && <p className="muted">{finalNotice}</p>}
        {!order.closedAt && order.status === "completed" && order.pendingFinalCents > 0 && <p className="muted">已登記尾數收款 {money(order.pendingFinalCents / 100)}，待財務核對。</p>}
        {!order.closedAt && order.status === "completed" && outstandingCents > 0 && order.pendingFinalCents <= 0 && canCollectFinal && (
          <Button variant="primary" onClick={openFinalPayment}>登記尾數收款</Button>
        )}
        {!order.closedAt && order.status !== "completed" && <p className="muted">工程完成後才可登記尾數收款。</p>}
      </Section>
      <Button className="full-width completion-button" variant="primary" onClick={() => void complete()} disabled={saving || order.status === "completed"}><Check size={18} /> {order.status === "completed" ? "工程已完成" : "工程完成"}</Button>

      {finalOpen && <Dialog wide title="登記尾數收款" onClose={() => setFinalOpen(false)}>
        <form onSubmit={submitFinalPayment}>
          {finalError && <p className="form-error">{finalError}</p>}
          <div className="form-grid two">
            <Field label="付款金額" required><input type="number" min="0.01" step="0.01" max={outstandingCents / 100} value={finalAmount} onChange={(e) => setFinalAmount(e.target.value)} required /></Field>
            <Field label="付款日期" required><input type="date" value={finalDate} onChange={(e) => setFinalDate(e.target.value)} required /></Field>
            <Field label="入數方式" required><select value={finalMethod} onChange={(e) => { const next = e.target.value; setFinalMethod(next); setFinalAccount(finalAccountOptions(next)[0] ?? ""); }}><option value="fps">FPS</option><option value="transfer">銀行轉賬</option><option value="cash">現金</option><option value="cheque">支票</option><option value="na">N/A</option></select></Field>
            <Field label="入數戶口" required><select value={finalAccount} onChange={(e) => setFinalAccount(e.target.value)} disabled={finalAccountOptions(finalMethod).length === 0}>{finalAccountOptions(finalMethod).length === 0 ? <option value="">N/A</option> : finalAccountOptions(finalMethod).map((account) => <option key={account} value={account}>{account}</option>)}</select></Field>
            <Field label="收款位置"><select value={finalCustody} onChange={(e) => setFinalCustody(e.target.value as "company" | "sales")}><option value="company">公司戶口／公司</option><option value="sales">Sales 保管</option></select></Field>
            <Field label="收款來源" required><select value={finalSource} onChange={(e) => setFinalSource(e.target.value as "customer" | "contractor" | "other")}><option value="customer">客人</option><option value="contractor">師傅帶回公司</option><option value="other">其他</option></select></Field>
            <Field label="參考資料"><input value={finalReference} onChange={(e) => setFinalReference(e.target.value)} /></Field>
            <Field label="備註"><input value={finalNotes} onChange={(e) => setFinalNotes(e.target.value)} /></Field>
            <Field label="上載入數單"><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={finalProofUploading} onChange={uploadFinalProof} />{finalProofUploading ? <small>上載中…</small> : finalProofName ? <small>已上載：{finalProofName}</small> : null}</Field>
          </div>
          <div className="dialog-actions"><Button type="button" onClick={() => setFinalOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={finalSaving || finalProofUploading || Math.round((Number(finalAmount) || 0) * 100) <= 0 || Math.round((Number(finalAmount) || 0) * 100) > outstandingCents}>{finalSaving ? "儲存中…" : "登記尾數收款"}</Button></div>
        </form>
      </Dialog>}

      {deductOpen && <Dialog title="扣減工程項目" onClose={() => setDeductOpen(false)}>
        <form onSubmit={submitDeduction}>
          {deductError && <p className="form-error">{deductError}</p>}
          <Field label="工程項目" required>
            <select required value={deductLineId} onChange={(event) => {
              const next = event.target.value;
              setDeductLineId(next);
              const source = order.lines.find((line) => line.id === next);
              if (source) setDeductAmount(String(source.amountCents / 100));
            }}>
              <option value="">請選擇工程項目</option>
              {order.lines.filter((line) => line.amountCents > 0 && line.variationKind !== "deduction").map((line) => <option key={line.id} value={line.id}>{line.name}（{money(line.amountCents / 100)}）</option>)}
            </select>
          </Field>
          <div className="form-grid two">
            <Field label="扣減金額（HKD）" required><input type="number" required min="0.01" step="0.01" value={deductAmount} onChange={(event) => setDeductAmount(event.target.value)} /></Field>
            <Field label="扣減原因" required><input required value={deductReason} onChange={(event) => setDeductReason(event.target.value)} placeholder="例如：現場確認不需要此項目" /></Field>
          </div>
          <div className="dialog-actions">
            <Button type="button" onClick={() => setDeductOpen(false)}>取消</Button>
            <Button type="submit" variant="primary" disabled={deductSaving || !deductLineId || !deductReason.trim() || (Number(deductAmount) || 0) <= 0}>{deductSaving ? "處理中…" : "確認扣減"}</Button>
          </div>
        </form>
      </Dialog>}

      {addLineOpen && <Dialog wide title="新增工程項目" onClose={() => setAddLineOpen(false)}>
        <div className="service-free-inline">
          <div className="service-free-inline-head"><strong>天書搵唔到？直接輸入</strong><small>工程描述及成交價，天書只作參考。</small></div>
          <div className="service-free-form-grid">
            <Field label="工程描述" required><input value={freeForm.name} onChange={(event) => setFreeForm({ ...freeForm, name: event.target.value })} placeholder="例如：廚房加造吊櫃連石英石" /></Field>
            <Field label="數量" required><input type="number" min="0.01" step="0.01" value={freeForm.quantity} onChange={(event) => setFreeForm({ ...freeForm, quantity: event.target.value })} /></Field>
            <Field label="單位" required><input value={freeForm.unit} onChange={(event) => setFreeForm({ ...freeForm, unit: event.target.value })} placeholder="項 / 呎" /></Field>
            <Field label="成交價（整項總額）" required><input type="number" min="0.01" step="0.01" value={freeForm.price} onChange={(event) => setFreeForm({ ...freeForm, price: event.target.value })} placeholder="0.00" /></Field>
            <div className="free-note-field"><Field label="備註（選填）"><input value={freeForm.notes} onChange={(event) => setFreeForm({ ...freeForm, notes: event.target.value })} placeholder="例如：包送貨、清泥頭" /></Field></div>
          </div>
          <div className="service-free-inline-action"><Button type="button" variant="primary" disabled={addLineSaving || !freeForm.name.trim() || Number(freeForm.price) <= 0 || Number(freeForm.quantity) <= 0} onClick={() => void addCustomToInvoice()}>加入自訂項目</Button></div>
        </div>
        <input aria-label="搜尋工程名稱" value={serviceSearch} onChange={(event) => setServiceSearch(event.target.value)} placeholder="搜尋工程名稱" />
        <div className="category-chips service-picker-chips">
          {serviceCategories.map((category) => <button type="button" key={category} className={serviceCategory === category ? "selected" : ""} onClick={() => setServiceCategory(category)}>{category}</button>)}
        </div>
        <div className="service-options">
          {filteredServices.map((service) => <button type="button" key={service.id} className="service-option" disabled={addLineSaving} onClick={() => void addServiceToInvoice(service)}>
            <span className="service-option-main"><strong>{service.name}</strong><small>{service.category} · {service.metadata?.details || service.metadata?.notes || ""}</small></span>
            <span className="numeric">{money(service.priceCents / 100)}<small>／{service.unit}</small></span>
          </button>)}
          {filteredServices.length === 0 && <p className="muted">找不到工程項目。</p>}
        </div>
      </Dialog>}

      {dateOpen && <Dialog title="修改預計工程日期" onClose={() => setDateOpen(false)}>
        <form onSubmit={save}>
          <div className="form-grid two"><Field label="預計開工" required><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></Field><Field label="預計完工" required><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required /></Field></div>
          <div className="dialog-actions"><Button type="button" onClick={() => setDateOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={saving}>儲存日期</Button></div>
        </form>
      </Dialog>}

      {assignmentOpen && <Dialog className="assignment-dialog" title={editingAssignmentId ? "更改安排" : "安排施工"} onClose={() => setAssignmentOpen(false)}>
        <form onSubmit={addAssignment}>
          <p className="dialog-intro">正在安排：{assignmentLineIds.length ? order.lines.find((line) => line.id === assignmentLineIds[0])?.name : "整個工程"}</p>
          <div className="form-grid two">
            <Field label="執行師傅" required>
              <select required aria-required="true" value={assignmentContractorId} onChange={(event) => {
                const value = event.target.value;
                const selected = resourceOptions.find((item) => item.id === value);
                setAssignmentContractorId(value);
                if (selected) setWorkerName(selected.name);
                if (value === "__free__") setWorkerName("");
              }}>
                <option value="">選擇判頭或公司師傅</option>
                <option value="__free__">自由輸入</option>
                {resourceOptions.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}（{resource.specialty || "師傅"}）</option>)}
              </select>
            </Field>
            <Field label="開工日期" required><input type="date" required value={assignmentStart} onChange={(event) => setAssignmentStart(event.target.value)} /></Field>
          </div>
          {assignmentContractorId === "__free__" && <Field label="師傅名稱" required><input value={workerName} onChange={(event) => setWorkerName(event.target.value)} placeholder="輸入師傅名稱" required /></Field>}
          <div className="form-grid two">
            <Field label="完工日期" required><input type="date" required min={assignmentStart} value={assignmentEnd} onChange={(event) => setAssignmentEnd(event.target.value)} /></Field>
            <Field label="時段"><select value={assignmentTime} onChange={(event) => setAssignmentTime(event.target.value)}><option value="">未定</option><option>上午</option><option>下午</option><option>全天</option></select></Field>
          </div>
          <div className="form-grid two">
            <Field label="師傅收費模式"><select value={assignmentFeeMode} onChange={(event) => setAssignmentFeeMode(event.target.value as typeof assignmentFeeMode)}><option value="project60">項目6成</option><option value="daily">日薪</option><option value="fixed">固定價</option><option value="custom">自訂</option></select></Field>
            <Field label="師傅收費（可修改）" required><input type="number" min="0" value={fee} readOnly={assignmentFeeMode === "project60"} onChange={(event) => setFee(event.target.value)} placeholder={assignmentFeeMode === "project60" ? "項目6成自動計算" : "輸入師傅收費"} /></Field>
          </div>
          <div className="form-grid two">
            <Field label="項目佣金"><label className="checkbox-label"><input type="checkbox" checked={projectCommissionEnabled} onChange={(event) => setProjectCommissionEnabled(event.target.checked)} /> 啟用項目佣金</label></Field>
          </div>
          {projectCommissionEnabled && <Field label="項目佣金金額（HKD）"><input type="number" min="0" value={projectCommissionAmount} onChange={(event) => setProjectCommissionAmount(event.target.value)} /></Field>}
          <div className="form-grid two">
            <Field label="扣減材料"><select value={materialItem} onChange={(event) => setMaterialItem(event.target.value)}><option value="">沒有</option>{["瓷磚", "浴屏", "馬桶", "龍頭", "吸咀", "隔器", "制面", "新增項目"].map((item) => <option key={item} value={item}>{item}</option>)}</select></Field>
            <Field label="扣減材料金額"><input type="number" min="0" value={materialAmount} onChange={(event) => setMaterialAmount(event.target.value)} placeholder="0" /></Field>
          </div>
          {materialItem === "新增項目" && <Field label="新增材料名稱" required><input value={materialCustom} onChange={(event) => setMaterialCustom(event.target.value)} placeholder="例如：特色玻璃" /></Field>}
          <Field label={`施工項目（已選 ${assignmentLineIds.length} 項）`}>
            <div className="assignment-line-picker">
              {order.lines.map((line) => {
                const checked = assignmentLineIds.includes(line.id);
                return (
                  <label key={line.id} className={checked ? "assignment-line-option selected" : "assignment-line-option"}>
                    <input type="checkbox" checked={checked} onChange={() => setAssignmentLineIds((current) => checked ? current.filter((id) => id !== line.id) : [...current, line.id])} />
                    <span><strong>{line.name}</strong>{line.position ? <small>{line.position}</small> : null}</span>
                  </label>
                );
              })}
            </div>
          </Field>
          <Field label="安排備註"><input value={assignmentNotes} onChange={(event) => setAssignmentNotes(event.target.value)} placeholder="檔期或現場注意事項" /></Field>
          {assignmentError && <p className="form-error">{assignmentError}</p>}
          <div className="dialog-actions"><Button type="button" onClick={() => setAssignmentOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={assignmentSaving}>{assignmentSaving ? "儲存中…" : "儲存安排"}</Button></div>
        </form>
      </Dialog>}

      {extraOpen && <Dialog title={editingExtraId ? "更改額外工程" : "安排額外工程"} onClose={() => setExtraOpen(false)}>
        <form onSubmit={addExtraWork}>
          <div className="form-grid two"><Field label="類型"><select value={extraKind} onChange={(e) => setExtraKind(e.target.value)}>{Object.entries(EXTRA_WORK_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field><Field label="項目名稱" required><input value={extraName} onChange={(e) => setExtraName(e.target.value)} required /></Field><Field label="師傅／資源"><select value={extraResourceId} onChange={(e) => setExtraResourceId(e.target.value)}><option value="">未指定</option>{resourceOptions.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}</option>)}</select></Field><Field label="供應商"><select value={extraSupplierId} onChange={(e) => setExtraSupplierId(e.target.value)}><option value="">未指定</option>{supplierOptions.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></Field><Field label="造貨分類"><input value={extraCategory} onChange={(e) => setExtraCategory(e.target.value)} /></Field><Field label="金額"><input type="number" min="0" value={extraPrice} onChange={(e) => setExtraPrice(e.target.value)} /></Field><Field label="開始日"><input type="date" value={extraStart} onChange={(e) => setExtraStart(e.target.value)} /></Field><Field label="完成日"><input type="date" value={extraEnd} onChange={(e) => setExtraEnd(e.target.value)} /></Field><Field label="備註"><input value={extraNotes} onChange={(e) => setExtraNotes(e.target.value)} /></Field></div>
          <div className="dialog-actions"><Button type="button" onClick={() => setExtraOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={extraSaving}>{extraSaving ? "儲存中…" : "儲存安排"}</Button></div>
        </form>
      </Dialog>}
    </>
  );
}
