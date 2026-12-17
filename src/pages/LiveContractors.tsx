import React, { useEffect, useState } from "react";
import { Check, PenLine, Plus, Trash2 } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError } from "../api/client";
import { Button, Dialog, Empty, Field, PageHead, Pagination, usePagination } from "../components/ui";

type Kind = "foreman" | "worker";

type Contractor = {
  id: string;
  name: string;
  phone: string | null;
  phone2: string | null;
  workerCertificateUrl: string | null;
  workerCertificateFileId: string | null;
  type: "contractor" | "staff";
  kind: Kind | null;
  specialty: string | null;
  mainWork: string | null;
  mainWorks: string[];
  scope: string | null;
  details: string | null;
  trades: string[];
  active: boolean;
};
const COMMON_WORKS = ["打拆","清泥頭","水電","泥水","油漆","潔具","搭棚","煤氣","傢俬安裝","雜工","其他"];
const FOREMAN_WORKS = ["判頭", ...COMMON_WORKS];
const WORKER_WORKS = [...COMMON_WORKS];
const WORK_ALIASES: Record<string, string> = { "水喉": "水電", "電力": "水電" };
const worksFor = (kind: Kind) => kind === "foreman" ? FOREMAN_WORKS : WORKER_WORKS;
const normalizeWorks = (kind: Kind, values: Array<string | null | undefined>) =>
  [...new Set(values.filter((value): value is string => Boolean(value)).map((value) => WORK_ALIASES[value] ?? value).filter((value) => worksFor(kind).includes(value)))];
const specialtyFor = (kind: Kind, work: string) =>
  kind === "foreman"
    ? work === "判頭" ? "工程判頭" : work === "打拆" || work === "清泥頭" ? "打拆判頭" : `${work}判頭`
    : work === "傢俬安裝" ? "傢俬師傅" : work === "雜工" ? "雜工師傅" : work === "水電" ? "水電師傅" : `${work}師傅`;
const tradesFor = (kind: Kind, work: string) =>
  kind === "foreman" && work === "判頭" ? ["打拆","水喉","電力","泥水","油漆"]
  : work === "打拆" || work === "清泥頭" ? ["打拆"]
  : work === "水電" ? ["水喉","電力"]
  : work === "潔具" ? ["其他","裝門"]
  : work === "傢俬安裝" ? ["傢俬"]
  : ["水喉","電力","泥水","油漆"].includes(work) ? [work] : ["其他"];
function newResource(kind: Kind = "foreman"): Contractor {
  const work = kind === "foreman" ? "判頭" : "油漆";
  return { id: "", name: "", phone: "", phone2: "", workerCertificateUrl: null, workerCertificateFileId: null, type: kind === "foreman" ? "contractor" : "staff", kind, specialty: specialtyFor(kind, work), mainWork: work, mainWorks: [work], scope: work, details: "", trades: tradesFor(kind, work), active: true };
}

export function LiveContractors() {
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<Contractor[]>([]);
  const [tab, setTab] = useState<"all" | Kind>("all");
  const [editing, setEditing] = useState<Contractor | null>(null);
  const [deleting, setDeleting] = useState<Contractor | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [certificatePreview, setCertificatePreview] = useState("");
  const canEdit = ["cs_supervisor", "admin", "admin_staff"].includes(user?.role ?? "");

  async function load() {
    try {
      const data = await apiRequest<Contractor[]>("/contractors", accessToken);
      setRows(data.map((row) => {
        const kind = row.kind ?? "foreman";
        const mainWorks = normalizeWorks(kind, row.mainWorks?.length ? row.mainWorks : row.mainWork ? [row.mainWork] : []);
        const firstWork = mainWorks[0] ?? row.mainWork ?? "";
        return { ...row, mainWorks, mainWork: firstWork, specialty: firstWork ? specialtyFor(kind, firstWork) : row.specialty, scope: mainWorks.length ? mainWorks.join("、") : row.scope };
      }));
      setError("");
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能讀取師傅。"); }
  }
  useEffect(() => { void load(); }, [accessToken]);

  const filtered = rows.filter((row) => row.active && row.kind && (tab === "all" || row.kind === tab)).sort((a, b) => (b.id || "").localeCompare(a.id || ""));
  const pager = usePagination(filtered, tab);
  const works = editing?.kind ? worksFor(editing.kind) : FOREMAN_WORKS;
  const set = (values: Partial<Contractor>) => setEditing((current) => current ? { ...current, ...values } : null);
  const setKind = (kind: Kind) => {
    const current = editing?.mainWorks?.length ? editing.mainWorks : editing?.mainWork ? [editing.mainWork] : [];
    const next = normalizeWorks(kind, current);
    const work = next[0] ?? (kind === "foreman" ? "判頭" : "油漆");
    set({ kind, type: kind === "foreman" ? "contractor" : "staff", mainWorks: next.length ? next : [work], mainWork: work, specialty: specialtyFor(kind, work), scope: (next.length ? next : [work]).join("、"), trades: tradesFor(kind, work) });
  };
  function toggleMainWork(work: string) {
    if (!editing?.kind) return;
    const current = normalizeWorks(editing.kind, editing.mainWorks?.length ? editing.mainWorks : (editing.mainWork ? [editing.mainWork] : []));
    const next = current.includes(work) ? current.filter((item) => item !== work) : [...current, work];
    const first = next[0] ?? work;
    set({ mainWorks: next, mainWork: first, specialty: specialtyFor(editing.kind, first), scope: next.join("、"), trades: tradesFor(editing.kind, first) });
  }
  async function save() {
    if (!editing) return;
    setSaving(true); setError("");
    try {
      const body = JSON.stringify({ name: editing.name, phone: editing.phone ?? "", phone2: editing.phone2 ?? "", type: editing.type, kind: editing.kind, specialty: editing.specialty, mainWork: editing.mainWork, mainWorks: editing.mainWorks?.length ? editing.mainWorks : editing.mainWork ? [editing.mainWork] : [], scope: editing.scope, trades: editing.trades });
      let contractorId = editing.id;
      if (editing.id) await apiRequest(`/contractors/${editing.id}`, accessToken, { method: "PATCH", body });
      else {
        const created = await apiRequest<{ id: string }>("/contractors", accessToken, { method: "POST", body });
        contractorId = created.id;
      }
      if (certificateFile && contractorId) {
        const data = new FormData();
        data.append("file", certificateFile);
        await apiUpload(`/contractors/${contractorId}/worker-certificate`, accessToken, data);
      }
      setEditing(null); setCertificateFile(null); setCertificatePreview(""); await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能儲存師傅。"); }
    finally { setSaving(false); }
  }
  async function remove() {
    if (!deleting) return;
    try { await apiRequest(`/contractors/${deleting.id}`, accessToken, { method: "DELETE" }); setDeleting(null); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "未能刪除師傅。"); }
  }

  return (
    <>
      <PageHead title="工程師傅" />
      <div className="list-panel contractor-catalog">
        <div className="contractor-toolbar">
          <div className="service-tabs" role="tablist" aria-label="師傅性質">
            {([["all","全部"],["foreman","工程判頭"],["worker","師傅"]] as const).map(([key,label]) => <button type="button" role="tab" key={key} aria-selected={tab===key} className={tab===key?"active":""} onClick={() => setTab(key)}>{label}</button>)}
          </div>
          {canEdit && <Button variant="primary" onClick={() => { setEditing(newResource()); setCertificateFile(null); setCertificatePreview(""); }}><Plus size={20} /> 新增</Button>}
        </div>
        {error ? <Empty title="未能讀取師傅" description={error} /> : filtered.length === 0 ? <Empty title="此分類未有師傅" description="可按右上角新增師傅。" /> : (
          <div className="table-scroll"><table className="contractor-table"><thead><tr><th>師傅稱呼</th><th>聯絡電話</th><th>主項工程</th>{canEdit && <th>編輯</th>}</tr></thead><tbody>{pager.items.map((resource) => <tr key={resource.id} role="link" tabIndex={0} onClick={() => nav(`/contractors/${resource.id}`)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); nav(`/contractors/${resource.id}`); } }}><td><strong>{resource.name}</strong><small>{resource.specialty}</small></td><td>{resource.phone || "—"}{resource.phone2 ? <small>{resource.phone2}</small> : null}</td><td>{resource.mainWorks?.length ? resource.mainWorks.join("、") : resource.scope || "—"}</td>{canEdit && <td><div className="service-row-actions"><Button variant="ghost" aria-label={`修改${resource.name}`} onClick={(event) => { event.stopPropagation(); setEditing({ ...structuredClone(resource), mainWorks: resource.mainWorks?.length ? resource.mainWorks : resource.mainWork ? [resource.mainWork] : [] }); setCertificateFile(null); setCertificatePreview(resource.workerCertificateUrl ?? ""); }}><PenLine size={20} /></Button><Button variant="ghost" aria-label={`刪除${resource.name}`} onClick={(event) => { event.stopPropagation(); setDeleting(resource); }}><Trash2 size={19} /></Button></div></td>}</tr>)}</tbody></table></div>
        )}
        <Pagination page={pager.page} pages={pager.pages} total={pager.total} onChange={pager.setPage} />
      </div>
      {editing && <Dialog wide title={editing.id ? "修改師傅" : "新增師傅"} onClose={() => setEditing(null)}>
        <div className="contractor-nature"><span className="field-label">師傅性質</span><div className="measure-options"><label className="measure-option"><input type="radio" name="resource-kind" checked={editing.kind==="foreman"} onChange={() => setKind("foreman")} />判頭</label><label className="measure-option"><input type="radio" name="resource-kind" checked={editing.kind==="worker"} onChange={() => setKind("worker")} />師傅</label></div></div>
        <div className="service-form-top"><Field label="師傅名稱" required><input value={editing.name} onChange={(e) => set({name:e.target.value})} /></Field><Field label="聯絡電話 1"><input value={editing.phone ?? ""} onChange={(e) => set({phone:e.target.value})} /></Field><Field label="聯絡電話 2"><input value={editing.phone2 ?? ""} onChange={(e) => set({phone2:e.target.value})} /></Field></div>
        <Field label="主項工程（可多選）"><div className="category-chips contractor-main-work-chips">{works.map((work) => <button type="button" key={work} className={(editing.mainWorks?.length ? editing.mainWorks : editing.mainWork ? [editing.mainWork] : []).includes(work) ? "selected" : ""} onClick={() => toggleMainWork(work)}>{work}</button>)}</div></Field>
        <Field label="工人證圖片（選填）">
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0] ?? null; setCertificateFile(file); if (file) setCertificatePreview(URL.createObjectURL(file)); }} />
          {certificatePreview && <img src={certificatePreview} alt="工人證" style={{ maxWidth: 220, maxHeight: 160, marginTop: 8, borderRadius: 8 }} />}
        </Field>
        {error && <p className="auth-error">{error}</p>}
        <div className="dialog-actions"><Button onClick={() => setEditing(null)}>取消</Button><Button variant="primary" disabled={saving} onClick={() => void save()}><Check size={18} /> {saving ? "儲存中…" : "儲存"}</Button></div>
      </Dialog>}
      {deleting && <Dialog title="刪除師傅" onClose={() => setDeleting(null)}><p>確定刪除 <strong>{deleting.name}</strong>？已使用此師傅的工程紀錄不會被刪除。</p><div className="dialog-actions"><Button onClick={() => setDeleting(null)}>取消</Button><Button variant="danger" onClick={() => void remove()}>刪除</Button></div></Dialog>}
    </>
  );
}


type ContractorIncomeAssignment = {
  id: string;
  workOrderId: string;
  workOrderNumber: string;
  workOrderStatus: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  releasedAt: string | null;
  completedAt: string | null;
  workOrderStartDate: string | null;
  workOrderEndDate: string | null;
  workerName: string;
  lineNames: string[];
  startDate: string | null;
  endDate: string | null;
  time: string | null;
  feeCents: number;
  materialDeductionItem: string | null;
  materialDeductionAmountCents: number;
  projectCommissionEnabled: boolean;
  projectCommissionCents: number;
  incomeCents: number;
  notes: string | null;
  createdAt: string;
};

type ContractorIncomeResponse = {
  contractor: { id: string; name: string; phone: string | null; specialty: string | null; kind: string | null };
  assignments: ContractorIncomeAssignment[];
};

const money = (value: number) => `HK$${value.toLocaleString("zh-HK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const WORK_ORDER_STATUS: Record<string, string> = { unassigned: "未安排", assigned: "已安排", in_progress: "施工中", completed: "已完成" };
const dateOnly = (value: string | null) => value ? value.slice(0, 10) : "—";
const monthKeyOf = (assignment: ContractorIncomeAssignment) => (assignment.startDate ?? assignment.createdAt ?? "").slice(0, 7);

export function LiveContractorDetail() {
  const { accessToken } = useAuth();
  const { id = "" } = useParams();
  const nav = useNavigate();
  const token = accessToken;
  const [data, setData] = useState<ContractorIncomeResponse | null>(null);
  const [error, setError] = useState("");
  const [month, setMonth] = useState("all");

  useEffect(() => {
    if (!token) return;
    apiRequest<ContractorIncomeResponse>(`/contractors/${id}/assignments`, token)
      .then((result) => { setData(result); setError(""); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取師傅進帳。"));
  }, [token, id]);

  if (error) return <Empty title="未能讀取師傅進帳" description={error} />;
  if (!data) return <p className="muted">正在讀取師傅進帳…</p>;
  const { contractor, assignments } = data;
  const months = Array.from(new Set(assignments.map(monthKeyOf).filter(Boolean))).sort().reverse();
  const visible = assignments.filter((assignment) => month === "all" || monthKeyOf(assignment) === month);
  const monthTotals = new Map<string, { incomeCents: number; orderIds: Set<string>; count: number }>();
  for (const assignment of assignments) {
    const key = monthKeyOf(assignment);
    const current = monthTotals.get(key) ?? { incomeCents: 0, orderIds: new Set<string>(), count: 0 };
    current.incomeCents += assignment.incomeCents;
    current.orderIds.add(assignment.workOrderId);
    current.count += 1;
    monthTotals.set(key, current);
  }
  const totalIncome = assignments.reduce((sum, assignment) => sum + assignment.incomeCents, 0);
  const allOrderIds = new Set(assignments.map((assignment) => assignment.workOrderId));
  const orderGroups = Array.from(visible.reduce((groups, assignment) => {
    const group = groups.get(assignment.workOrderId) ?? { order: assignment, assignments: [] as ContractorIncomeAssignment[] };
    group.assignments.push(assignment);
    groups.set(assignment.workOrderId, group);
    return groups;
  }, new Map<string, { order: ContractorIncomeAssignment; assignments: ContractorIncomeAssignment[] }>())).map(([, group]) => group)
    .sort((a, b) => (b.order.startDate ?? b.order.createdAt).localeCompare(a.order.startDate ?? a.order.createdAt));
  const monthLabel = month === "all" ? "全部月份" : `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`;
  const visibleIncome = visible.reduce((sum, assignment) => sum + assignment.incomeCents, 0);
  const visibleOrders = new Set(visible.map((assignment) => assignment.workOrderId)).size;

  return (
    <>
      <PageHead eyebrow="師傅進帳" title={contractor.name} actions={<Button onClick={() => nav("/contractors")}>返回師傅列表</Button>} />
      <div className="contractor-income-summary">
        <div><span>總進帳</span><strong>{money(contractor ? totalIncome / 100 : 0)}</strong><small>師傅收費 − 材料扣減 + 項目佣金</small></div>
        <div><span>接單總數</span><strong>{allOrderIds.size} 張</strong><small>共 {assignments.length} 項施工</small></div>
        <div><span>{monthLabel}</span><strong>{money(visibleIncome / 100)}</strong><small>{visibleOrders} 張工程單 · {visible.length} 項</small></div>
        <label className="contractor-income-month-filter"><span>月份</span><select value={month} onChange={(event) => setMonth(event.target.value)}><option value="all">全部月份</option>{months.map((key) => <option key={key} value={key}>{key.slice(0, 4)}年{Number(key.slice(5, 7))}月</option>)}</select></label>
      </div>
      <div className="contractor-income-months">
        {Array.from(monthTotals.entries()).map(([key, totals]) => (
          <button key={key} type="button" className={`contractor-income-month-card ${month === key ? "selected" : ""}`} onClick={() => setMonth(month === key ? "all" : key)}>
            <span>{key.slice(0, 4)}年{Number(key.slice(5, 7))}月</span>
            <strong>{money(totals.incomeCents / 100)}</strong>
            <small>{totals.orderIds.size} 張工程單 · {totals.count} 項</small>
          </button>
        ))}
      </div>
      <div className="contractor-income-list-head"><h2>工程單及進帳明細</h2><span>{monthLabel} · 按施工開始日期所屬月份</span></div>
      {orderGroups.length === 0 ? <Empty title="此月份未有施工記錄" description="師傅在此月份沒有被安排施工。" /> : orderGroups.map(({ order, assignments: groupAssignments }) => {
        const groupIncome = groupAssignments.reduce((sum, assignment) => sum + assignment.incomeCents, 0);
        return (
          <article className="contractor-income-order" key={order.workOrderId}>
            <div className="contractor-income-order-head">
              <div><strong>{order.workOrderNumber}</strong><span className="contractor-income-order-customer">{order.customerName}</span><span className="contractor-income-order-invoice">INV-{order.invoiceNumber}</span></div>
              <div className="contractor-income-order-actions"><span className="muted">{WORK_ORDER_STATUS[order.workOrderStatus] ?? order.workOrderStatus}</span><Button variant="ghost" onClick={() => nav(`/orders/${order.workOrderId}`)}>查看工程單</Button></div>
            </div>
            <div className="contractor-income-order-meta">工程日期：{dateOnly(order.workOrderStartDate)} 至 {dateOnly(order.workOrderEndDate)}{order.customerPhone ? ` · ${order.customerPhone}` : ""}</div>
            <div className="contractor-income-assignments">
              {groupAssignments.map((assignment) => (
                <div className="contractor-income-assignment" key={assignment.id}>
                  <div className="contractor-income-assignment-what"><strong>{assignment.lineNames.length ? assignment.lineNames.join("、") : "施工項目"}</strong><small>{dateOnly(assignment.startDate)} 至 {dateOnly(assignment.endDate)}{assignment.time ? ` · ${assignment.time}` : ""}</small></div>
                  <div className="contractor-income-assignment-amounts">
                    {assignment.materialDeductionAmountCents > 0 && <small>扣減 {assignment.materialDeductionItem || "材料"} −{money(assignment.materialDeductionAmountCents / 100)}</small>}
                    {assignment.projectCommissionCents > 0 && assignment.projectCommissionEnabled && <small>項目佣金 +{money(assignment.projectCommissionCents / 100)}</small>}
                    <strong>進帳 {money(assignment.incomeCents / 100)}</strong>
                  </div>
                </div>
              ))}
            </div>
            <div className="contractor-income-order-total">此工程單個人進帳 <strong>{money(groupIncome / 100)}</strong></div>
          </article>
        );
      })}
    </>
  );
}
