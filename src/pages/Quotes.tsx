import React, { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Plus,
  ArrowRight,
  ArrowUpRight,
  Trash2,
  Check,
  Printer,
  Download,
  PenLine,
  FileCheck2,
  Send,
  Wallet,
  Archive,
  Search as SearchIcon,
} from "lucide-react";
import { getAttachmentBlob, useApp } from "../context";
import { useAuth } from "../auth";
import { apiRequest, ApiError, type InvoiceDetailData } from "../api/client";
import { exportDirectInvoiceExcel } from "../exportDirectInvoiceExcel";
import { InvoiceExcelPreview } from "../components/InvoiceExcelPreview";
import type { InvoiceDocumentData } from "../invoiceLayout";
import {
  Customer,
  Invoice,
  Quote,
  QuoteLine,
  ServiceItem,
  EMPTY_CUSTOMER,
  DEMO_TODAY,
  currentVersion,
  money,
  PaymentInput,
  METHOD_NAMES,
  Pricing,
  DiscountMode,
  discountLabel,
  composeCustomerAddress,
  SUPPLIER_CATEGORIES,
  ProductStyleSeries,
  ProductStyleSnapshot,
  ProductStyleSupplier,
  InvoiceCategory,
  INVOICE_CATEGORY_NAMES,
} from "../domain/types";
import { canSelectService } from "../domain/serviceAvailability";
import { distributeCustomPlan } from "../paymentPlan";
import { liabilityInsuranceCents } from "../insurance";
import { invoiceNumberPreview } from "../../shared/invoiceNumber";

const INSURANCE_ITEM_ID = "insurance-liability";
const INSURANCE_REASON = "保險 3%";
const INSURANCE_SERVICE: ServiceItem = {
  id: INSURANCE_ITEM_ID,
  code: "INS",
  name: "勞工及第三者責任保險",
  category: "保險",
  details: "按成交金額 3% 計算",
  unit: "項",
  price: 0,
  measure: "fixed",
  minQty: 0,
  minAmount: 0,
  increment: 0,
  minScope: "line",
  execution: "contractor",
  costMode: "ratio",
  options: [],
  allowPending: false,
  notes: "",
  published: false,
};
function isInsuranceLine(line: QuoteLine) {
  return line.itemId === INSURANCE_ITEM_ID || line.itemSnapshot.id === INSURANCE_ITEM_ID;
}
function createInsuranceLine(): QuoteLine {
  return {
    id: crypto.randomUUID(),
    itemId: INSURANCE_ITEM_ID,
    itemSnapshot: structuredClone(INSURANCE_SERVICE),
    position: "",
    length: 0,
    width: 0,
    height: 0,
    dimensionUnit: "寸",
    quantity: 1,
    style: "",
    notes: "",
    manual: true,
    insuranceAuto: true,
    manualAmountCents: 0,
    manualReason: INSURANCE_REASON,
  } as QuoteLine;
}

type LiveStaff = { id: string; name: string; role: string; team?: string | null };
import {
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  PageHead,
  Progress,
  Search,
  Section,
  UploadField,
  Pagination,
  usePagination,
} from "../components/ui";
const MANUAL_PRICE_REASONS = ["Sale報唔啱價", "環境影響加價", "其他", "免費"] as const;

type PaymentPlanChoice = "auto" | "group-buy" | "grant-80k" | "self-pay" | "custom";
type DirectDraftData = {
  customer: Customer;
  lines: QuoteLine[];
  discountMode: DiscountMode;
  discountValue: number;
  invoiceDate: string;
  liveSalesName: string;
  liveSupervisorName: string;
  invoiceTeam: "" | "A" | "B" | "C";
  isAdditional: boolean;
  saleCommissionEligible: boolean;
  parentInvoiceId: string;
  directCategories: InvoiceCategory[];
  grantApplicationNumber: string;
  grantApprovedAmount: string;
  invoiceDiscount: string;
  invoiceNote: string;
  handwrittenNumber: string;
  planChoice: PaymentPlanChoice;
  customPlan: Array<{ label: string; amount: string }>;
  insuranceDeleted: boolean;
};
const PAYMENT_PLAN_TEMPLATES: Record<Exclude<PaymentPlanChoice, "auto" | "custom">, Array<{ label: string; percentage: number }>> = {
  "group-buy": [{ label: "第一期訂金", percentage: 50 }, { label: "尾數", percentage: 50 }],
  "grant-80k": [{ label: "第一期訂金", percentage: 30 }, { label: "第二期訂金", percentage: 20 }, { label: "尾數", percentage: 50 }],
  "self-pay": [{ label: "第一期訂金", percentage: 30 }, { label: "第二期訂金", percentage: 20 }, { label: "工程中期款", percentage: 30 }, { label: "尾數", percentage: 20 }],
};
const PAYMENT_PLAN_NAMES: Record<PaymentPlanChoice, string> = {
  auto: "自動（按單種）",
  "group-buy": "團購 50 / 50",
  "grant-80k": "8萬 30 / 20 / 50",
  "self-pay": "自費 30 / 20 / 30 / 20",
  custom: "自訂付款",
};

function feetNumber(value: number, unit: "呎" | "寸") {
  return unit === "寸" ? value / 12 : value;
}

function roundDimension(value: number) {
  return Math.round(value * 100) / 100;
}

function QuoteStylePicture({
  attachment,
  alt,
}: {
  attachment: ProductStyleSnapshot["attachment"];
  alt: string;
}) {
  const [url, setUrl] = useState<string>(attachment.url ?? "");
  useEffect(() => {
    if (attachment.url) { setUrl(attachment.url); return; }
    let cancelled = false;
    let objectUrl: string | undefined;
    getAttachmentBlob(attachment).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id, attachment.url]);
  return url ? (
    <img src={url} alt={alt} />
  ) : (
    <span className="quote-style-thumb-empty" />
  );
}

function QuoteStyleThumb({ snapshot }: { snapshot: ProductStyleSnapshot }) {
  const [url, setUrl] = useState<string>(snapshot.attachment.url ?? "");
  useEffect(() => {
    if (snapshot.attachment.url) { setUrl(snapshot.attachment.url); return; }
    let cancelled = false;
    let objectUrl: string | undefined;
    getAttachmentBlob(snapshot.attachment).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [snapshot.attachment.id, snapshot.attachment.url]);
  return url ? (
    <img className="quote-style-thumb" src={url} alt={snapshot.productCode} />
  ) : (
    <span className="quote-style-thumb quote-style-thumb-empty" />
  );
}

const salesRoles = ["sales", "supervisor", "head"];
export function quoteListPath(role: string) {
  if (role === "finance") return "/finance";
  if (role === "clerk" || role === "finance_supervisor")
    return "/submissions";
  if (role === "cs" || role === "group_buy_cs") return "/handoff";
  return "/quotes";
}
export function Quotes() {
  const { actor, engine } = useApp();
  const nav = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState("");
  const requestedTab = new URLSearchParams(location.search).get("tab");
  const [tab, setTab] = useState(
    requestedTab === "pending"
      ? "draft"
      : requestedTab || "submitted",
  );
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [salesFilter, setSalesFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const qs = engine.listQuotes(actor);
  let invoices: ReturnType<typeof engine.listInvoices> = [];
  try {
    invoices = engine.listInvoices(actor);
  } catch {}
  const canFilterOwner = ["admin", "admin_staff", "head"].includes(
    actor.role,
  );
  const ownerOptions = engine
    .listActors()
    .filter((candidate) =>
      ["sales", "supervisor", "head"].includes(candidate.role),
    );
  const quoteMonths = [...new Set(
    qs.map((quote) => currentVersion(quote).createdAt.slice(0, 7)),
  )]
    .sort()
    .reverse();
  function bucket(q: Quote) {
    if (q.archived) return "archived";
    if (q.submission || q.invoiceId) return "submitted";
    return "draft";
  }
  function quotePath(q: Quote) {
    if (!q.submission && !q.invoiceId) {
      if (q.draftStep === 1 || q.draftStep === 2) {
        return `/quotes/${q.id}/edit?step=${q.draftStep}`;
      }
      if (q.draftStep === 3) {
        return `/quotes/${q.id}/handoff`;
      }
      if (q.draftStep === 4) {
        return `/quotes/${q.id}/handoff?step=4`;
      }
      const e = engine.eligibility(actor, q.id);
      if (e.stage === "draft") {
        return `/quotes/${q.id}/edit?step=1`;
      }
    }
    return `/quotes/${q.id}`;
  }
  function openQuote(q: Quote) {
    nav(quotePath(q));
  }
  function quoteCategories(q: Quote): string[] {
    return q.orderCategories?.length
      ? q.orderCategories
      : q.officeCategory
        ? [q.officeCategory]
        : [];
  }
  const shown = qs
    .filter((q) => bucket(q) === tab)
    .filter(
      (q) =>
        (categoryFilter === "all" ||
          quoteCategories(q).includes(categoryFilter as never)) &&
        (monthFilter === "all" ||
          currentVersion(q).createdAt.startsWith(monthFilter)) &&
        (teamFilter === "all" || q.team === teamFilter) &&
        (salesFilter === "all" || q.ownerId === salesFilter) &&
        `${q.number} ${currentVersion(q).customer.name} ${currentVersion(q).customer.district} ${currentVersion(q).customer.phone}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) => {
      const first = currentVersion(a).createdAt;
      const second = currentVersion(b).createdAt;
      return sortOrder === "newest"
        ? second.localeCompare(first)
        : first.localeCompare(second);
    });
  const pager = usePagination(
    shown,
    `${tab}|${search}|${categoryFilter}|${monthFilter}|${teamFilter}|${salesFilter}|${sortOrder}`,
  );
  return (
    <>
      <PageHead
        eyebrow={
          actor.role === "head"
            ? "全部 Team"
            : actor.role === "supervisor"
              ? `Team ${actor.team}`
              : "日常接單"
        }
        title="報價管理"
        actions={
          salesRoles.includes(actor.role) && (
            <Button variant="primary" onClick={() => nav("/quotes/new")}>
              <Plus size={22} />
              建立報價
            </Button>
          )
        }
      />
      <div className="list-panel">
        <div className="list-toolbar quote-list-toolbar">
          <Search
            value={search}
            onChange={setSearch}
            placeholder="搜尋報價編號、客戶或電話"
          />
          <div className="quote-filter-selects">
            <select
              aria-label="報價類別"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="all">全部分類</option>
              <option value="self-pay">自費</option>
              <option value="grant-80k">8萬資助</option>
              <option value="group-buy">團購</option>
            </select>
            <select
              aria-label="報價月份"
              value={monthFilter}
              onChange={(event) => setMonthFilter(event.target.value)}
            >
              <option value="all">全部月份</option>
              {quoteMonths.map((month) => (
                <option key={month} value={month}>
                  {month.replace("-", "年")}月
                </option>
              ))}
            </select>
            <select
              aria-label="報價排序"
              value={sortOrder}
              onChange={(event) =>
                setSortOrder(event.target.value as "newest" | "oldest")
              }
            >
              <option value="newest">最前至最後</option>
              <option value="oldest">最後至最前</option>
            </select>
            {canFilterOwner && (
              <>
                <select
                  aria-label="報價Team"
                  value={teamFilter}
                  onChange={(event) => setTeamFilter(event.target.value)}
                >
                  <option value="all">全部 Team</option>
                  <option value="A">Team A</option>
                  <option value="B">Team B</option>
                  <option value="C">Team C</option>
                </select>
                <select
                  aria-label="報價Sales"
                  value={salesFilter}
                  onChange={(event) => setSalesFilter(event.target.value)}
                >
                  <option value="all">全部 Sales</option>
                  {ownerOptions.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        </div>
        <div className="tabs">
          {[
            ["submitted", "已提交"],
            ["draft", "草稿"],
            ["archived", "封存"],
          ].map(([key, label]) => (
            <button
              className={tab === key ? "selected" : ""}
              key={key}
              onClick={() => {
                setTab(key);
                nav(`/quotes?tab=${key}`, { replace: true });
              }}
            >
              {label}
              <span>{qs.filter((q) => bucket(q) === key).length}</span>
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <Empty
            title="這裏暫時沒有報價"
            description="建立新報價，或切換其他狀態查看。"
            action={
              salesRoles.includes(actor.role) && (
                <Button onClick={() => nav("/quotes/new")}>
                  <Plus size={20} />
                  建立報價
                </Button>
              )
            }
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tab === "submitted" ? "報價單／發票" : "報價／版本"}</th>
                  <th>日期</th>
                  <th>客戶／工程地區</th>
                  {canFilterOwner && <th>Sales</th>}
                  <th className="numeric">成交金額</th>
                  {tab === "submitted" && (
                    <th className="numeric">訂金比率</th>
                  )}
                  <th>類別</th>
                  <th>目前進度</th>
                </tr>
              </thead>
              <tbody>
                {pager.items.map((q) => {
                  const v = currentVersion(q),
                    p = engine.pricing(actor, q.id),
                    e = engine.eligibility(actor, q.id);
                  const invoice = invoices.find(
                    (item) => item.quoteId === q.id,
                  );
                  const paid = e.validPaid + e.pendingPaid;
                  const plannedDeposit =
                    invoice?.paymentPlan?.[0]?.percentage ??
                    (e.firstDue > 0 && p.total > 0
                      ? Math.round((e.firstDue / p.total) * 100)
                      : 0);
                  const actualDeposit =
                    p.total > 0
                      ? Math.min(100, Math.round((paid / p.total) * 100))
                      : 0;
                  const depositRatio = actualDeposit || plannedDeposit;
                  const hasGrant = quoteCategories(q).includes("grant-80k");
                  const awaitingGrant =
                    hasGrant &&
                    (!q.grantApplicationNumber?.trim() ||
                      !(q.grantApprovedAmount && q.grantApprovedAmount > 0));
                  const approvedGrant = hasGrant && !awaitingGrant;
                  const submittedProgress = awaitingGrant
                    ? "待政府批核"
                    : depositRatio === 0 && !approvedGrant
                      ? "已交Office，待收首期"
                      : depositRatio < 50
                        ? "工程未進行，待收足指定訂金"
                        : depositRatio >= 100
                          ? "工程進行中，待完工"
                          : "工程進行中，待收第二期訂金";
                  return (
                    <tr
                      key={q.id}
                      className="quote-clickable-row"
                      tabIndex={0}
                      onClick={() => openQuote(q)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openQuote(q);
                        }
                      }}
                    >
                      <td>
                        <Link
                          className="source-link"
                          to={quotePath(q)}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {q.number}
                        </Link>
                        {tab === "submitted" &&
                          invoice &&
                          depositRatio >= 50 && (
                            <small className="quote-invoice-number">
                              {invoice.number}
                            </small>
                          )}
                      </td>
                      <td>{v.createdAt.slice(0, 10)}</td>
                      <td>
                        <strong>{v.customer.name || "未填客戶"}</strong>
                        <small>
                          {v.customer.district || "待填工程地址"}
                          {v.customer.estate ? " · " + v.customer.estate : ""}
                        </small>
                      </td>
                      {canFilterOwner && (
                        <td>
                          {engine
                            .listActors()
                            .find((owner) => owner.id === q.ownerId)?.name ??
                            "—"}
                        </td>
                      )}
                      <td className="numeric money">{money(p.total)}</td>
                      {tab === "submitted" && (
                        <td className="numeric deposit-ratio">
                          {depositRatio}%
                        </td>
                      )}
                      <td>
                        {(() => {
                          const categories = quoteCategories(q);
                          if (!categories.length)
                            return <span className="category-empty">—</span>;
                          const color: Record<string, string> = {
                            "self-pay": "green",
                            "grant-80k": "orange",
                            "group-buy": "blue",
                          };
                          return (
                            <span className="category-chips">
                              {categories.map((category) => (
                                <span
                                  key={category}
                                  className={`category-chip ${color[category] ?? "neutral"}`}
                                >
                                  {INVOICE_CATEGORY_NAMES[
                                    category as keyof typeof INVOICE_CATEGORY_NAMES
                                  ] ?? category}
                                </span>
                              ))}
                            </span>
                          );
                        })()}
                      </td>
                      <td>
                        <Badge strong={e.stage === "issued"}>
                          {tab === "submitted" ? submittedProgress : e.label}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pager.total > 0 && (
          <Pagination
            page={pager.page}
            pages={pager.pages}
            total={pager.total}
            onChange={pager.setPage}
          />
        )}
      </div>
      <div className="list-footnote">
        <span className="small-dot" />
        已提交代表已交Office；會計核足首期後才開Invoice及安排工程。
      </div>
    </>
  );
}
export function CustomerForm({
  value,
  onChange,
  hideNotes = false,
}: {
  value: Customer;
  onChange: (v: Customer) => void;
  hideNotes?: boolean;
}) {
  const structuredAddress = composeCustomerAddress(value);
  const address = structuredAddress || value.address || "";
  const set = (key: keyof Customer, val: string) => {
    const next = { ...value, [key]: val };
    onChange({ ...next, address: composeCustomerAddress(next) });
  };
  function name(val: string) {
    onChange({ ...value, name: val });
  }
  const text = (key: keyof Customer, label: string, required = true) => (
    <Field label={label} required={required}>
      <input
        value={String(value[key] || "")}
        onChange={(e) => set(key, e.target.value)}
      />
    </Field>
  );
  const phoneField = (
    key: "phone" | "contactPhone",
    label: string,
    required: boolean,
  ) => (
    <Field label={label} required={required}>
      <span className="customer-phone-group">
        <select
          aria-label="區號"
          defaultValue="+852"
          tabIndex={-1}
        >
          <option value="+852">+852</option>
        </select>
        <input
          type="tel"
          aria-label={label}
          value={String(value[key] || "")}
          onChange={(e) => set(key, e.target.value)}
          autoComplete="tel"
        />
      </span>
    </Field>
  );
  return (
    <>
      <div className="customer-detail-grid">
        <Field label="客戶姓名 1" required>
          <input
            value={value.name}
            onChange={(e) => name(e.target.value)}
            autoComplete="name"
          />
        </Field>
        {phoneField("phone", "聯絡電話 1", true)}
        <Field label="客戶姓名 2">
          <input
            value={value.contactName ?? ""}
            onChange={(e) => set("contactName", e.target.value)}
            placeholder="第二位聯絡人（選填）"
          />
        </Field>
        {phoneField("contactPhone", "聯絡電話 2", false)}
      </div>
      <div className="customer-address-grid">
        <div className="customer-pair">
          <Field label="工程地區" required>
            <select
              value={value.district}
              onChange={(e) => set("district", e.target.value)}
            >
              <option value="">選擇地區</option>
              {[
                "青衣",
                "將軍澳",
                "沙田",
                "大埔",
                "黃大仙",
                "馬鞍山",
                "葵涌",
                "鑽石山",
                "屯門",
                "觀塘",
                "上水",
                "粉嶺",
                "荃灣",
                "元朗",
                "旺角",
                "尖沙咀",
                "深水埗",
                "土瓜灣",
                "藍田",
              ].map((district) => (
                <option key={district}>{district}</option>
              ))}
            </select>
          </Field>
          {text("street", "街道", false)}
        </div>
        {text("estate", "屋苑／大廈")}
        {text("block", "座數／樓宇名", false)}
        <div className="customer-pair">
          {text("floor", "樓層")}
          {text("unit", "單位")}
        </div>
      </div>
      <Field
        label="完整地址"
        required
        hint="由上方地區、街道、屋苑／大廈、座數、樓層及單位自動組合"
      >
        <output className="readonly-input" aria-live="polite">
          {address || "請先填寫上方地址資料"}
        </output>
      </Field>
      {!hideNotes && (
      <div className="form-grid two">
        <Field label="Sales備註">
          <textarea
            value={value.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
        </Field>
        <Field label="客戶附件">
          <UploadField
            attachment={value.attachment}
            label="上載客戶文件"
            onSave={(attachment) =>
              onChange({ ...value, attachment, address })
            }
            onClear={() =>
              onChange({ ...value, attachment: undefined, address })
            }
          />
        </Field>
      </div>
      )}
    </>
  );
}
const QUOTE_WIZARD_STEPS = [
  ["1", "客戶資料"],
  ["2", "工程項目"],
  ["3", "列印簽署"],
  ["4", "遞交office"],
];

export function QuoteWizardProgress({
  step,
  directInvoice = false,
  editInvoice = false,
}: {
  step: number;
  directInvoice?: boolean;
  editInvoice?: boolean;
}) {
  const steps = directInvoice
    ? editInvoice
      ? [
          ["1", "發票資料"],
          ["2", "工程項目"],
        ]
      : [
          ["1", "發票資料"],
          ["2", "工程項目"],
          ["3", "確認發票"],
          ["4", "出工程單"],
        ]
    : QUOTE_WIZARD_STEPS;
  return (
    <div
      className={`quote-wizard-progress ${directInvoice ? "direct" : ""} ${editInvoice ? "editing" : ""}`}
    >
      {steps.map(([number, label], index) => {
        const done = step > index + 1;
        const active = step === index + 1;
        return (
          <div
            key={number}
            className={`quote-wizard-step ${done ? "done" : ""} ${active ? "active" : ""}`}
          >
            <span>{done ? <Check size={26} /> : number}</span>
            <strong>{label}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function QuoteEditor() {
  const { actor, engine, run, setQuoteDraftGuard } = useApp();
  const { live, accessToken } = useAuth();
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const nav = useNavigate();
  const resumeStep = searchParams.get("step");
  const invoiceEdit = searchParams.get("invoice") === "1";
  const orderEdit = searchParams.get("order") === "1";
  const directInvoice = searchParams.get("direct") === "1" || invoiceEdit;
  const wizard =
    !id ||
    orderEdit ||
    invoiceEdit ||
    directInvoice ||
    resumeStep === "1" ||
    resumeStep === "2";
  let existing: Quote | undefined;
  try {
    if (id) existing = engine.getQuote(actor, id);
  } catch {}
  let existingInvoice: Invoice | undefined;
  try {
    if (invoiceEdit && existing?.invoiceId)
      existingInvoice = engine.getInvoice(actor, existing.invoiceId);
  } catch {}
  const editingInvoice = Boolean(existingInvoice);
  const base = existing ? currentVersion(existing) : undefined;
  let masterCustomer = base?.customer;
  try {
    if (base?.customer.id)
      masterCustomer = engine.getCustomer(actor, base.customer.id);
  } catch {
    // A removed master profile must not prevent the Sales from seeing this historical draft.
  }
  const [customer, setCustomer] = useState<Customer>(
    existingInvoice
      ? structuredClone(existingInvoice.customer)
      : masterCustomer
        ? structuredClone(masterCustomer)
        : structuredClone(EMPTY_CUSTOMER),
  );
  const [lines, setLines] = useState<QuoteLine[]>(
    existingInvoice
      ? structuredClone(existingInvoice.lines)
      : base
        ? structuredClone(base.lines)
        : [],
  );
  const [discountMode, setDiscountMode] = useState<DiscountMode>(
    existingInvoice?.discountMode ??
      base?.discountMode ??
      (base?.discount && base.discount < 1 ? "rate" : "none"),
  );
  const [discountValue, setDiscountValue] = useState(
    existingInvoice?.discountValue ??
      base?.discountValue ??
      (base?.discount && base.discount < 1 ? base.discount * 100 : 0),
  );
  const [ratePreset, setRatePreset] = useState<"95" | "custom">(
    base?.discountMode === "rate" &&
      (base.discountValue ?? base.discount * 100) === 95
      ? "95"
      : "custom",
  );
  const [reason, setReason] = useState("");
  const [reservation, setReservation] = useState<{ id: string; number: string; invoiceDate: string; salesName: string | null; supervisorName: string | null } | null>(null);
  const reservationKeyRef = useRef(crypto.randomUUID());
  const [reserving, setReserving] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(
    editingInvoice || orderEdit || resumeStep === "2" ? 2 : 1,
  );
  const today = new Date();
  const todayValue = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(today);
  const hktDateValue = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const [invoiceDate, setInvoiceDate] = useState(
    (existingInvoice as { invoiceDate?: string } | undefined)?.invoiceDate ??
      existingInvoice?.createdAt.slice(0, 10) ??
      todayValue,
  );
  const allActors = engine.listActors();
  const salesOptions = allActors.filter((candidate) => candidate.role === "sales");
  const supervisorOptions = allActors.filter((candidate) =>
    ["supervisor", "head"].includes(candidate.role),
  );
  const [salesId, setSalesId] = useState(
    existing?.ownerId ?? salesOptions[0]?.id ?? "",
  );
  const [supervisorId, setSupervisorId] = useState(
    supervisorOptions.find(
      (candidate) => candidate.id === existingInvoice?.supervisorId,
    )?.id ??
      supervisorOptions[0]?.id ??
      "",
  );
  const [liveSalesName, setLiveSalesName] = useState("");
  const [liveSupervisorName, setLiveSupervisorName] = useState("");
  const [liveStaff, setLiveStaff] = useState<LiveStaff[]>([]);
  const [invoiceTeam, setInvoiceTeam] = useState<"" | "A" | "B" | "C">("");
  const [isAdditional, setIsAdditional] = useState(false);
  const [saleCommissionEligible, setSaleCommissionEligible] = useState(true);
  const [parentInvoiceId, setParentInvoiceId] = useState("");
  const [draftId, setDraftId] = useState(searchParams.get("draft") ?? "");
  const loadedDraftRef = useRef(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [parentInvoices, setParentInvoices] = useState<Array<{ id: string; number: string; customerName: string }>>([]);
  const [exporting, setExporting] = useState(false);
  const [liveSaving, setLiveSaving] = useState(false);
  const [manualLineIndex, setManualLineIndex] = useState<number | null>(null);
  const [insuranceDeleted, setInsuranceDeleted] = useState(false);
  const [manualLineValue, setManualLineValue] = useState("");
  const [manualLineReasonType, setManualLineReasonType] = useState("");
  const [manualLineReasonOther, setManualLineReasonOther] = useState("");
  const [manualShowReason, setManualShowReason] = useState(false);
  const [directCategories, setDirectCategories] = useState<InvoiceCategory[]>(
    existingInvoice?.categories?.length
      ? existingInvoice.categories
      : existingInvoice?.category
        ? [existingInvoice.category]
        : ["self-pay"],
  );
  const [invoiceDiscount, setInvoiceDiscount] = useState("");
  const [invoiceNote, setInvoiceNote] = useState("");
  const [handwrittenNumber, setHandwrittenNumber] = useState(
    (existingInvoice as { handwrittenNumber?: string | null } | undefined)?.handwrittenNumber ?? "",
  );
  const [planChoice, setPlanChoice] = useState<PaymentPlanChoice>("custom");
  const [customPlan, setCustomPlan] = useState<Array<{ label: string; amount: string }>>([
    { label: "第一期訂金", amount: "" },
    { label: "尾數", amount: "" },
  ]);
  const [grantApplicationNumber, setGrantApplicationNumber] = useState(
    existing?.grantApplicationNumber ?? "",
  );
  const [grantApprovedAmount, setGrantApprovedAmount] = useState(
    existing?.grantApprovedAmount
      ? String(existing.grantApprovedAmount)
      : "",
  );
  const [exitConfirm, setExitConfirm] = useState(false);
  const [picker, setPicker] = useState(false);
  const [freeForm, setFreeForm] = useState({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
  const [renameIndex, setRenameIndex] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameDetails, setRenameDetails] = useState("");
  const [customers, setCustomers] = useState(false);
  const [itemSearch, setItemSearch] = useState("");
  const [customWork, setCustomWork] = useState("");
  const [cat, setCat] = useState("全部");
  const [linkedPrompt, setLinkedPrompt] = useState<string | null>(null);
  const [styleLineIndex, setStyleLineIndex] = useState<number | null>(null);
  const [styleCategory, setStyleCategory] = useState("all");
  const [styleFactoryId, setStyleFactoryId] = useState("");
  const [liveServices, setLiveServices] = useState<ServiceItem[]>([]);
  const [liveCustomers, setLiveCustomers] = useState<Array<{ id: string; name: string; phone: string; whatsapp: string | null; contactName?: string | null; contactPhone?: string | null; address: string | null; district: string | null }>>([]);
  const [liveStyleSuppliers, setLiveStyleSuppliers] = useState<ProductStyleSupplier[]>([]);
  const [liveStyleSeries, setLiveStyleSeries] = useState<ProductStyleSeries[]>([]);
  useEffect(() => {
    if (!live || !accessToken) return;
    apiRequest<
      {
        id: string;
        code: string;
        name: string;
        category: string;
        unit: string;
        priceCents: number;
        measure: string;
        published: boolean;
        metadata: Partial<ServiceItem> | null;
      }[]
    >("/services", accessToken)
      .then((rows) =>
        setLiveServices(
          rows.map((row) => ({
            ...(row.metadata ?? {}),
            id: row.id,
            code: row.code,
            name: row.name,
            category: row.category,
            unit: row.unit,
            price: row.priceCents / 100,
            measure: row.measure as ServiceItem["measure"],
            published: row.published,
            requiresAnyServiceIds: (row.metadata?.requiresAnyServiceIds as string[] | undefined) ?? [],
            requiresLabel: (row.metadata?.requiresLabel as string | undefined) ?? "",
            minQty: row.metadata?.minQty ?? 1,
            minAmount: row.metadata?.minAmount ?? 0,
            increment: row.metadata?.increment ?? 0,
            minScope: row.metadata?.minScope ?? "line",
            execution: row.metadata?.execution ?? "contractor",
            costMode: row.metadata?.costMode ?? "ratio",
            options: row.metadata?.options ?? [],
            allowPending: row.metadata?.allowPending ?? false,
            notes: row.metadata?.notes ?? "",
          })),
        ),
      )
      .catch(() => setLiveServices([]));
  }, [live, accessToken]);
  useEffect(() => {
    if (!live || !accessToken || !draftId || editingInvoice || loadedDraftRef.current) return;
    loadedDraftRef.current = true;
    let cancelled = false;
    apiRequest<{ data: Partial<DirectDraftData> }>(`/invoice-drafts/${draftId}`, accessToken)
      .then((draft) => {
        if (cancelled) return;
        const data = draft.data;
        if (data.customer) setCustomer(data.customer);
        if (Array.isArray(data.lines)) setLines(data.lines);
        if (data.discountMode) setDiscountMode(data.discountMode);
        if (typeof data.discountValue === "number") setDiscountValue(data.discountValue);
        if (data.invoiceDate) setInvoiceDate(data.invoiceDate);
        if (data.liveSalesName) setLiveSalesName(data.liveSalesName);
        if (data.liveSupervisorName) setLiveSupervisorName(data.liveSupervisorName);
        if (data.invoiceTeam !== undefined) setInvoiceTeam(data.invoiceTeam);
        if (typeof data.isAdditional === "boolean") setIsAdditional(data.isAdditional);
        if (typeof data.saleCommissionEligible === "boolean") setSaleCommissionEligible(data.saleCommissionEligible);
        if (data.parentInvoiceId) setParentInvoiceId(data.parentInvoiceId);
        if (Array.isArray(data.directCategories)) setDirectCategories(data.directCategories);
        if (data.grantApplicationNumber !== undefined) setGrantApplicationNumber(data.grantApplicationNumber);
        if (data.grantApprovedAmount !== undefined) setGrantApprovedAmount(data.grantApprovedAmount);
        if (data.invoiceDiscount !== undefined) setInvoiceDiscount(data.invoiceDiscount);
        if (data.invoiceNote !== undefined) setInvoiceNote(data.invoiceNote);
        if (data.handwrittenNumber !== undefined) setHandwrittenNumber(data.handwrittenNumber);
        // Payment plan is entered directly; legacy template choices are ignored.
        setPlanChoice("custom");
        if (Array.isArray(data.customPlan)) setCustomPlan(data.customPlan);
        if (typeof data.insuranceDeleted === "boolean") setInsuranceDeleted(data.insuranceDeleted);
        setWizardStep(2);
        setDraftMessage("已載入草稿");
      })
      .catch(() => setDraftMessage("未能載入草稿。"));
    return () => { cancelled = true; };
  }, [live, accessToken, draftId, editingInvoice]);

  useEffect(() => {
    if (!live || !accessToken || !directInvoice) return;
    apiRequest<Array<{ id: string; number: string; customerName: string }>>(
      "/invoices?limit=100",
      accessToken,
    )
      .then(setParentInvoices)
      .catch(() => setParentInvoices([]));
  }, [live, accessToken, directInvoice]);

  useEffect(() => {
    if (!live || !accessToken) return;
    apiRequest<Array<{ id: string; name: string; categories: string[] }>>("/product-styles/suppliers", accessToken)
      .then((rows) => setLiveStyleSuppliers(rows.map((row) => ({ id: row.id, name: row.name, categories: row.categories ?? [] }))))
      .catch(() => setLiveStyleSuppliers([]));
  }, [live, accessToken]);

  useEffect(() => {
    if (!live || !accessToken || !styleFactoryId) { setLiveStyleSeries([]); return; }
    apiRequest<Array<{ id: string; supplierId: string; name: string; images: Array<{ id: string; filename: string; mime: string; sizeBytes: number; url: string | null }> }>>(`/product-styles/suppliers/${styleFactoryId}/series`, accessToken)
      .then((rows) => setLiveStyleSeries(rows.map((row) => ({
        id: row.id, supplierId: row.supplierId, name: row.name, createdAt: "",
        images: row.images.map((image) => ({
          id: image.id,
          productCode: image.filename.replace(/\.[^.]+$/, ""),
          attachment: { id: image.id, name: image.filename, mime: image.mime, size: image.sizeBytes, url: image.url ?? undefined },
          createdAt: "",
        })),
      }))))
      .catch(() => setLiveStyleSeries([]));
  }, [live, accessToken, styleFactoryId]);

  const services = live
    ? liveServices
    : engine.listServices(actor).filter((s) => s.published);
  let styleSuppliers: ProductStyleSupplier[] = live ? liveStyleSuppliers : [];
  if (!live) {
    try {
      styleSuppliers = engine.listProductStyleSuppliers(actor);
    } catch {}
  }
  const styleFactory = styleSuppliers.find(
    (supplier) => supplier.id === styleFactoryId,
  );
  let styleSeries: ProductStyleSeries[] = live ? liveStyleSeries : [];
  if (!live && styleFactory) {
    try {
      styleSeries = engine.listProductStyles(actor, styleFactory.id);
    } catch {}
  }
  const filteredStyleSuppliers = styleSuppliers.filter(
    (supplier) =>
      styleCategory === "all" ||
      supplier.categories.includes(styleCategory),
  );
  const categories = ["全部", ...new Set(services.map((s) => s.category))];
  function sortLinesByEngineeringOrder() {
    const categoryOrder = categories.filter((category) => category !== "全部" && category !== "團購");
    const afterMud = categoryOrder.indexOf("泥水");
    if (afterMud >= 0) categoryOrder.splice(afterMud + 1, 0, "團購");
    else categoryOrder.push("團購");
    const order = new Map(categoryOrder.map((category, index) => [category, index]));
    setLines((current) => [...current].sort((a, b) => (order.get(a.itemSnapshot.category) ?? 999) - (order.get(b.itemSnapshot.category) ?? 999)));
  }
  let baseSubtotal = 0;
  try {
    baseSubtotal = engine.preview(actor, lines, 1).subtotal;
  } catch {}
  const discount =
    discountMode === "none"
      ? 1
      : discountMode === "rate"
        ? Math.max(0, Math.min(100, discountValue || 0)) / 100
        : baseSubtotal > 0
          ? Math.max(0, baseSubtotal - Math.max(0, discountValue || 0)) /
            baseSubtotal
          : 1;
  let pricing: Pricing = {
    subtotal: 0,
    total: 0,
    firstDue: 0,
    lineAmounts: [],
    blocked: false,
    costIncomplete: false,
  };
  try {
    pricing = engine.preview(actor, lines, discount);
  } catch {}
  const directCategory = directCategories.includes("grant-80k")
    ? "grant-80k"
    : directCategories.includes("group-buy")
      ? "group-buy"
      : "self-pay";
  const manualLineReason = manualLineReasonType === "其他"
    ? manualLineReasonOther.trim()
    : manualLineReasonType;
  const serviceDetails = (service: QuoteLine["itemSnapshot"]) => service.category === "套餐" && service.details?.trim() === service.packageItems?.trim() ? "" : service.details;
  const effectiveLineCents = (line: QuoteLine) => {
    if (line.manualAmountCents !== undefined) return line.manualAmountCents;
    const amount = pricing.lineAmounts.find((entry) => entry.id === line.id)?.amount ?? 0;
    return Math.round(amount * discount * 100);
  };
  const lineTotalCents = lines.reduce((sum, line) => sum + effectiveLineCents(line), 0);
  const insuranceLine = lines.find(isInsuranceLine);
  useEffect(() => {
    if (!directInvoice || editingInvoice || existingInvoice || insuranceDeleted) return;
    if (lines.some(isInsuranceLine)) return;
    setLines((current) => current.some(isInsuranceLine) ? current : [...current, createInsuranceLine()]);
  }, [directInvoice, editingInvoice, existingInvoice, insuranceDeleted, lines]);
  useEffect(() => {
    if (!directInvoice) return;
    const index = lines.findIndex(isInsuranceLine);
    if (index < 0 || index === lines.length - 1) return;
    const insurance = lines[index];
    setLines([...lines.filter((_, i) => i !== index), insurance]);
  }, [directInvoice, lines]);
  useEffect(() => {
    if (!directInvoice || editingInvoice || !insuranceLine) return;
    if (insuranceLine.manualReason !== INSURANCE_REASON && insuranceLine.manualReason !== undefined) return;
    const otherTotalCents = lines
      .filter((line) => !isInsuranceLine(line))
      .reduce((sum, line) => sum + effectiveLineCents(line), 0);
    const amountCents = liabilityInsuranceCents(otherTotalCents);
    if (insuranceLine.manualAmountCents !== amountCents) {
      setLines((current) => current.map((line) => isInsuranceLine(line) ? { ...line, manualAmountCents: amountCents, manualReason: INSURANCE_REASON } : line));
    }
  }, [directInvoice, editingInvoice, insuranceLine, lines, pricing, discount]);
  const invoiceDiscountCents = Math.max(0, Math.round((Number(invoiceDiscount) || 0) * 100));
  const effectiveTotalCents = Math.max(0, lineTotalCents - invoiceDiscountCents);
  const discountPercent = lineTotalCents > 0 ? Math.max(0, Math.min(100, (effectiveTotalCents / lineTotalCents) * 100)) : 100;
  const discountPercentLabel = `${discountPercent.toFixed(1).replace(/\.0$/, "")}%`;
  const discountCommissionWarning = lineTotalCents > 0 && invoiceDiscountCents > 0 && invoiceDiscountCents / lineTotalCents >= 0.05;
  useEffect(() => {
    setCustomPlan((current) => {
      if (current.length < 2 || !current[0]?.amount) return current;
      const next = distributeCustomPlan(current, effectiveTotalCents);
      return next.some((row, index) => row.amount !== current[index]?.amount) ? next : current;
    });
  }, [effectiveTotalCents]);
  const customPlanTotalCents = customPlan.reduce((sum, row) => sum + Math.max(0, Math.round((Number(row.amount) || 0) * 100)), 0);
  const selectedPlanRows = planChoice === "custom"
    ? customPlan.map((row) => {
        const amountCents = Math.max(0, Math.round((Number(row.amount) || 0) * 100));
        return {
          label: row.label,
          amountCents,
          percentage: effectiveTotalCents > 0 ? Number(((amountCents / effectiveTotalCents) * 100).toFixed(2)) : 0,
        };
      })
    : PAYMENT_PLAN_TEMPLATES[planChoice === "auto" ? directCategory : planChoice].map((row) => ({ ...row, amountCents: undefined as number | undefined }));
  const planIsValid = invoiceDiscountCents <= lineTotalCents && (
    planChoice === "custom"
      ? customPlan.length > 0 && customPlanTotalCents === effectiveTotalCents && selectedPlanRows.every((row) => (row.amountCents ?? 0) > 0)
      : selectedPlanRows.length > 0
  );
  const directPaymentPlan = directInvoice
    ? selectedPlanRows.map((row, index) => {
        const used = selectedPlanRows.slice(0, index).reduce((sum, item) => sum + Math.round((effectiveTotalCents * item.percentage) / 100), 0);
        const amountCents = row.amountCents ?? (index === selectedPlanRows.length - 1 ? effectiveTotalCents - used : Math.round((effectiveTotalCents * row.percentage) / 100));
        const cumulativeCents = selectedPlanRows.slice(0, index).reduce((sum, item) => sum + (item.amountCents ?? Math.round((effectiveTotalCents * item.percentage) / 100)), 0) + amountCents;
        return {
          installment: index + 1,
          label: row.label,
          percentage: row.percentage,
          amount: amountCents / 100,
          cumulativeAmount: cumulativeCents / 100,
        };
      })
    : [];
  const directSalesName = live ? liveSalesName : (salesOptions.find((item) => item.id === salesId)?.name ?? "");
  const directSupervisorName = live ? liveSupervisorName : (supervisorOptions.find((item) => item.id === supervisorId)?.name ?? "");
  const orderedLines = [...lines].sort((a, b) => Number(isInsuranceLine(a)) - Number(isInsuranceLine(b)));
  const directDocument: InvoiceDocumentData = {
    number: reservation?.number ?? invoiceNumberPreview(directSalesName, directSupervisorName, invoiceDate),
    date: invoiceDate ? invoiceDate.split("-").reverse().join(" / ") : "—",
    isoDate: invoiceDate,
    customer: {
      name: [customer.name || "待填客戶", customer.contactName].filter(Boolean).join(" / "),
      phone: [customer.phone, customer.contactPhone].filter(Boolean).join(" / "),
      address: customer.address || "待填地址",
    },
    categories: directCategories,
    lines: orderedLines.map((line) => {
      const pricingLine = pricing.lineAmounts.find((item) => item.id === line.id);
      const billedQty = Number(pricingLine?.billedQty ?? line.quantity) || 0;
      const amountCents = effectiveLineCents(line);
      const quantity = line.itemSnapshot.measure === "area" && ["清拆", "泥水"].includes(line.itemSnapshot.category)
        ? `${Number(line.quantity)} 平方呎`
        : line.itemSnapshot.measure === "area"
          ? `${line.length} × ${line.width} ${line.dimensionUnit}`
          : line.itemSnapshot.measure === "length"
            ? `${line.length} ${line.dimensionUnit}`
            : line.itemSnapshot.measure === "fixed"
              ? `${billedQty || Number(line.quantity)} ${line.itemSnapshot.unit}`
              : `${Number(line.quantity)} ${line.itemSnapshot.unit}`;
      const description = [
        line.itemSnapshot.name,
        line.position,
        line.style,
        serviceDetails(line.itemSnapshot),
        line.itemSnapshot.category === "套餐" ? line.itemSnapshot.packageItems : null,
        line.notes,
        line.showReasonOnInvoice ? line.manualReason : null,
        line.productStyle ? `${line.productStyle.factoryName} · ${line.productStyle.seriesName} · ${line.productStyle.productCode}` : null,
      ].filter((value): value is string => Boolean(value?.trim())).join("\n");
      return {
        id: line.id,
        description,
        quantity,
        unitPriceCents: billedQty > 0 ? amountCents / billedQty : amountCents,
        amountCents,
        isTotalPrice: line.manualAmountCents !== undefined && !line.insuranceAuto,
      };
    }),
    subtotalCents: lineTotalCents,
    totalCents: effectiveTotalCents,
    adjustmentCents: effectiveTotalCents - lineTotalCents,
    notes: invoiceNote.trim() || null,
    handwrittenNumber: handwrittenNumber.trim() || null,
    plan: directPaymentPlan.map((stage) => ({
      label: `第${stage.installment}期${stage.label ? ` · ${stage.label}` : ""}`,
      percentage: stage.percentage,
      amountCents: Math.round(stage.amount * 100),
    })),
    depositPayment: { date: "—", method: "—" },
  };
  useEffect(() => {
    reservationKeyRef.current = crypto.randomUUID();
    setReservation(null);
  }, [invoiceDate, directSalesName, directSupervisorName]);

  useEffect(() => {
    if (!live || !accessToken) return;
    apiRequest<Array<{ id: string; name: string; phone: string; whatsapp: string | null; contactName?: string | null; contactPhone?: string | null; address: string | null; district: string | null }>>("/customers", accessToken)
      .then(setLiveCustomers)
      .catch(() => setLiveCustomers([]));
  }, [live, accessToken]);

  useEffect(() => {
    if (!live || !accessToken) return;
    apiRequest<LiveStaff[]>("/staff?roles=sales,supervisor,head", accessToken)
      .then(setLiveStaff)
      .catch(() => setLiveStaff([]));
  }, [live, accessToken]);

  const displaySalesName = live
    ? liveSalesName
    : salesOptions.find((item) => item.id === salesId)?.name || "—";
  const displaySupervisorName = live
    ? liveSupervisorName
    : supervisorOptions.find((item) => item.id === supervisorId)?.name || "—";
  const invoiceDateDisplay = invoiceDate
    ? invoiceDate.split("-").reverse().join(" / ")
    : "—";
  const clerkEditor = ["clerk", "finance_supervisor"].includes(actor.role);
  const own =
    salesRoles.includes(actor.role) &&
    (!existing || existing.ownerId === actor.id);
  const canEdit =
    own ||
    clerkEditor ||
    (directInvoice && actor.role === "invoice_clerk") ||
    (orderEdit && actor.role === "invoice_clerk") ||
    (editingInvoice && actor.role === "invoice_clerk") ||
    ["admin", "admin_staff"].includes(actor.role);
  useEffect(() => {
    if (!wizard || directInvoice) {
      setQuoteDraftGuard(null);
      return;
    }
    setQuoteDraftGuard({
      saveDraft: () =>
        Boolean(
          run(
            () =>
              engine.saveDraft(actor, id, {
                customer,
                lines,
                discount,
                discountMode,
                discountValue,
                reason,
                draftStep: wizardStep,
              }),
            "報價草稿已保存。",
          ),
        ),
    });
    return () => setQuoteDraftGuard(null);
    // Re-register against the latest in-progress quote state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    wizard,
    directInvoice,
    wizardStep,
    customer,
    lines,
    discount,
    discountMode,
    discountValue,
    reason,
    id,
  ]);
  if (!canEdit || (id && !existing)) {
    return (
      <Empty
        title="沒有這張報價的編輯權限"
        action={<Button onClick={() => nav("/quotes")}>返回報價管理</Button>}
      />
    );
  }
  const pendingCount = lines.filter((line) => line.pricePending).length;
  const onlyCustom =
    lines.length > 0 && lines.every((line) => line.customWork);
  function saveCustomerToModule() {
    const sales = allActors.find((candidate) => candidate.id === salesId);
    const profile = run(
      () =>
        engine.saveCustomerProfile(
          actor,
          customer,
          sales?.id,
          sales?.team,
        ),
      "客戶已儲存到客戶模組。",
    );
    if (profile)
      setCustomer((current) => ({
        ...current,
        id: profile.customer.id,
      }));
  }
  async function saveCustomerAndContinue() {
    if (!customer.name.trim() || !customer.phone.trim()) {
      window.alert("請先填寫客戶姓名及聯絡電話。");
      return;
    }
    if (customer.name.trim() && customer.phone.trim()) {
      if (live && accessToken) {
        try {
          const body = JSON.stringify({
            name: customer.name,
            phone: customer.phone,
            whatsapp: customer.whatsapp || undefined,
            contactName: customer.contactName || undefined,
            contactPhone: customer.contactPhone || undefined,
            address: customer.address || undefined,
            district: customer.district || undefined,
          });
          const saved = customer.id
            ? await apiRequest<{ id: string }>(`/customers/${customer.id}`, accessToken, { method: "PATCH", body })
            : await apiRequest<{ id: string }>("/customers", accessToken, { method: "POST", body });
          setCustomer((current) => ({ ...current, id: saved.id }));
        } catch (error) {
          window.alert(error instanceof ApiError ? error.message : "客戶資料未能自動儲存，但仍可繼續開單。");
        }
      } else {
        saveCustomerToModule();
      }
    }
    setWizardStep(2);
  }

  function saveInvoiceAmendment() {
    if (!existingInvoice) return;
    const updated = run(
      () =>
        engine.amendDirectInvoice(actor, existingInvoice.id, {
          customer,
          lines,
          date: invoiceDate,
          salesId,
          supervisorId,
          categories: directCategories,
          grantApplicationNumber,
          grantApprovedAmount: Number(grantApprovedAmount) || undefined,
        }),
      `發票${existingInvoice.number}已更新。`,
    );
    if (updated) nav("/invoices");
  }
  async function ensureReservation() {
    if (!live || !directInvoice) return true;
    if (reservation && reservation.invoiceDate === invoiceDate && reservation.salesName === directSalesName && reservation.supervisorName === directSupervisorName) return true;
    if (!directSalesName || !directSupervisorName) {
      window.alert("請先選擇 Sales 及 Sales 主管，才能預留發票號碼。");
      return false;
    }
    setReserving(true);
    try {
      const created = await apiRequest<{ id: string; number: string; invoiceDate: string; salesName: string | null; supervisorName: string | null }>("/invoices/reserve", accessToken, {
        method: "POST",
        headers: { "Idempotency-Key": reservationKeyRef.current },
        body: JSON.stringify({ date: invoiceDate, salesName: directSalesName, supervisorName: directSupervisorName }),
      });
      setReservation(created);
      return true;
    } catch (error) {
      window.alert(error instanceof ApiError ? error.message : "未能預留發票號碼。");
      return false;
    } finally {
      setReserving(false);
    }
  }

  async function createDirectInvoice() {
    if (!live) {
      const invoice = run(
        () =>
          engine.createDirectInvoiceFromLines(actor, {
            customer,
            lines,
            discount,
            category: directCategory,
            categories: directCategories,
            salesId,
            supervisorId,
            date: invoiceDate,
            grantApplicationNumber,
            grantApprovedAmount: Number(grantApprovedAmount) || undefined,
          }),
        undefined,
      );
      if (!invoice) return;
      run(() => invoice, `發票${invoice.number}已建立`);
      nav("/invoices");
      return;
    }
    if (!accessToken) {
      run(() => {
        throw new Error("登入 session 已失效，請重新登入。");
      });
      return;
    }
    if (pricing.blocked) {
      run(() => {
        throw new Error("工程項目有問題，未能建立發票。");
      });
      return;
    }
    setLiveSaving(true);
    try {
      const amounts = lines.map((line) => effectiveLineCents(line));
      if (amounts.some((amount) => amount < 0)) {
        throw new Error("折扣後金額不正確。");
      }
      const salesName = displaySalesName === "—" ? "" : displaySalesName;
      const supervisorName =
        displaySupervisorName === "—" ? "" : displaySupervisorName;
      const hasGrant = directCategories.includes("grant-80k");
      const created = await apiRequest<InvoiceDetailData>("/invoices", accessToken, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          date: invoiceDate,
          salesName,
          supervisorName,
          invoiceNumberReservationId: reservation?.id,
          team: invoiceTeam || null,
          isAdditional,
          saleCommissionEligible: isAdditional && Boolean(customer.id) ? saleCommissionEligible : true,
          parentInvoiceId: isAdditional && parentInvoiceId ? parentInvoiceId : null,
          categories: directCategories,
          discountRate: discount,
          discountCents: invoiceDiscountCents,
          notes: invoiceNote.trim() || undefined,
          handwrittenNumber: handwrittenNumber.trim() || undefined,
          paymentPlan: directPaymentPlan.map((stage) => ({
            label: stage.label,
            amountCents: Math.round(stage.amount * 100),
          })),
          grant: hasGrant
            ? {
                applicationNumber: grantApplicationNumber || undefined,
                approvedAmountCents:
                  Number(grantApprovedAmount) > 0
                    ? Math.round(Number(grantApprovedAmount) * 100)
                    : undefined,
              }
            : undefined,
          customer: {
            name: customer.name,
            phone: customer.phone,
            whatsapp: customer.whatsapp || undefined,
            contactName: customer.contactName || undefined,
            contactPhone: customer.contactPhone || undefined,
            address: customer.address || undefined,
            district: customer.district || undefined,
          },
          lines: orderedLines.map((line, index) => ({
            name: line.itemSnapshot.name,
            position: line.position,
            quantity: pricing.lineAmounts.find((amount) => amount.id === line.id)?.billedQty ?? line.quantity,
            measure: line.itemSnapshot.measure,
            length: line.length,
            width: line.width,
            dimensionUnit: line.dimensionUnit,
            unit: line.itemSnapshot.unit,
            unitPriceCents: Math.round(line.itemSnapshot.price * 100),
            amountCents: amounts[index],
            manualAmountCents: line.manualAmountCents,
            manualAmountReason: line.manualReason,
            autoCreateService: Boolean(line.manual && !line.customWork && !isInsuranceLine(line)),
            showReasonOnInvoice: line.showReasonOnInvoice,
            notes: [serviceDetails(line.itemSnapshot), line.itemSnapshot.category === "套餐" ? line.itemSnapshot.packageItems : null, line.notes].filter(Boolean).join(" · ") || undefined,
            productStyleText: line.productStyle
              ? `${line.productStyle.factoryName} · ${line.productStyle.seriesName} · ${line.productStyle.productCode}`
              : undefined,
          })),
        }),
      });
      if (draftId) await apiRequest(`/invoice-drafts/${draftId}`, accessToken, { method: "DELETE" }).catch(() => {});
      run(() => created, `發票${created.number}已建立`);
      nav(`/invoices/${created.id}/step4`);
    } catch (error) {
      run(() => {
        throw error;
      });
    } finally {
      setLiveSaving(false);
    }
  }
  async function saveDirectDraft() {
    if (!live || !accessToken || !directInvoice || editingInvoice) return;
    setDraftSaving(true);
    setDraftMessage("");
    const data: DirectDraftData = {
      customer,
      lines,
      discountMode,
      discountValue,
      invoiceDate,
      liveSalesName,
      liveSupervisorName,
      invoiceTeam,
      isAdditional,
      saleCommissionEligible,
      parentInvoiceId,
      directCategories,
      grantApplicationNumber,
      grantApprovedAmount,
      invoiceDiscount,
      invoiceNote,
      handwrittenNumber,
      planChoice,
      customPlan,
      insuranceDeleted,
    };
    const title = customer.name.trim() || "未命名草稿";
    try {
      const saved = draftId
        ? await apiRequest<{ id: string }>(`/invoice-drafts/${draftId}`, accessToken, {
            method: "PUT",
            body: JSON.stringify({ title, data }),
          })
        : await apiRequest<{ id: string }>("/invoice-drafts", accessToken, {
            method: "POST",
            body: JSON.stringify({ title, data }),
          });
      setDraftId(saved.id);
      setSearchParams({ direct: "1", draft: saved.id }, { replace: true });
      setDraftMessage("草稿已儲存");
    } catch (error) {
      setDraftMessage(error instanceof ApiError ? error.message : "未能儲存草稿。");
    } finally {
      setDraftSaving(false);
    }
  }

  async function exportExcel() {
    setExporting(true);
    try {
      await exportDirectInvoiceExcel({
        date: invoiceDate,
        customer,
        lines,
        pricing,
        paymentPlan: directPaymentPlan,
        discountCents: invoiceDiscountCents,
        document: directDocument,
      });
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : "Excel 匯出失敗。",
      );
    } finally {
      setExporting(false);
    }
  }
  function save(destination: "draft" | "deal" | "handoff") {
    const q = run(
      () =>
        engine.saveDraft(actor, id, {
          customer,
          lines,
          discount,
          discountMode,
          discountValue,
          reason,
          draftStep: wizard ? wizardStep : undefined,
        }),
      destination === "deal"
        ? "已保存。下一步請準備列印正式報價單。"
        : existing?.versions.some((v) => v.signature || v.printPreparation)
          ? "新版本草稿已保存，請重新準備列印及客戶簽署。"
          : "報價草稿已保存。",
    );
    if (q)
      nav(
        clerkEditor
          ? "/quotes/" + q.id
          : destination === "draft" && wizard
            ? "/quotes?tab=draft"
            : destination === "handoff" && wizard
              ? "/quotes/" + q.id + "/handoff"
              : destination === "deal" || destination === "handoff"
                ? "/quotes/" + q.id
                : "/quotes/" + q.id + "/edit",
      );
  }
  function saveOrder() {
    const q = run(
      () =>
        engine.saveDraft(actor, id, {
          customer,
          lines,
          discount,
          discountMode,
          discountValue,
          reason: "更改訂單",
          changeOrder: true,
        }),
      "訂單已更新；請重新列印及上載已簽文件。",
    );
    if (q) nav(existing?.invoiceId ? "/invoices" : `/quotes/${q.id}`);
  }
  function addCustomWork() {
    const name = customWork.trim();
    if (!name) return;
    const lineId = crypto.randomUUID();
    const pendingService: ServiceItem = {
      id: `custom-${lineId}`,
      code: "CUSTOM",
      name,
      category: "自訂工程",
      details: "等待工程部提供實質價錢",
      unit: "項",
      price: 0,
      measure: "fixed",
      minQty: 0,
      minAmount: 0,
      increment: 0,
      minScope: "line",
      execution: "contractor",
      costMode: "ratio",
      options: [],
      allowPending: false,
      notes: "本項目需要工程部提供實質價錢後，才可以再報給客人。",
      published: true,
    };
    const nextLines = [
      ...lines,
      {
        id: lineId,
        itemId: pendingService.id,
        itemSnapshot: pendingService,
        position: "",
        length: 0,
        width: 0,
        height: 0,
        dimensionUnit: "寸" as const,
        quantity: 1,
        style: "",
        notes: "等待工程部報價",
        pricePending: true,
        customWork: true,
      },
    ];
    const saved = run(
      () => {
        const quote = engine.saveDraft(actor, id, {
          customer,
          lines: nextLines,
          discount,
          discountMode,
          discountValue,
          reason,
        });
        const request = engine.createCustomWorkRequest(
          actor,
          quote.id,
          lineId,
        );
        return { quote, request };
      },
      "已發送工程部報價。",
    );
    if (saved) {
      setLines(
        nextLines.map((line) =>
          line.id === lineId
            ? {
                ...line,
                customRequestId: saved.request.id,
                customRequestStatus: "pending" as const,
              }
            : line,
        ),
      );
      setPicker(false);
      setCustomWork("");
      nav(`/quotes/${saved.quote.id}/edit`, { replace: true });
    }
  }
  function add(s: ServiceItem) {
    if (
      lines.some((l) => l.itemId === s.id) &&
      !window.confirm("已有相同工程項目。是否新增另一位置／尺寸的明細？")
    )
      return;
    if (s.category === "團購") {
      setDirectCategories((current) =>
        current.includes("group-buy")
          ? current
          : current.length === 1 && current[0] === "self-pay"
            ? ["group-buy"]
            : [...current, "group-buy"],
      );
    }
    setLines([
      ...lines,
      {
        id: crypto.randomUUID(),
        itemId: s.id,
        itemSnapshot: structuredClone(s),
        position: s.scope ?? "",
        length: 0,
        width: 0,
        height: 0,
        dimensionUnit: "寸",
        quantity: 1,
        style: s.allowPending ? "待選" : "",
        notes: "",
      },
    ]);
    setPicker(false);
  }
  function addFreeLine() {
    const name = freeForm.name.trim();
    const quantity = Number(freeForm.quantity) || 1;
    const amount = Number(freeForm.price) || 0;
    if (!name || quantity <= 0 || amount <= 0) return;
    const service: ServiceItem = {
      id: `free-${crypto.randomUUID()}`,
      code: "FREE",
      name,
      category: "自由項目",
      details: "",
      unit: freeForm.unit.trim() || "項",
      price: amount / quantity,
      measure: "fixed",
      minQty: 0,
      minAmount: 0,
      increment: 0,
      minScope: "line",
      execution: "contractor",
      costMode: "ratio",
      options: [],
      allowPending: false,
      notes: "",
      published: false,
    };
    setLines((current) => [...current, {
      id: crypto.randomUUID(),
      itemId: service.id,
      itemSnapshot: service,
      position: "",
      length: 0,
      width: 0,
      height: 0,
      dimensionUnit: "寸",
      quantity,
      style: "",
      notes: freeForm.notes.trim(),
      manual: true,
      manualAmountCents: Math.round(amount * 100),
      manualReason: "自由項目",
    }]);
    setFreeForm({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
    setPicker(false);
  }

  function update(index: number, values: Partial<QuoteLine>) {
    setLines(lines.map((l, i) => (i === index ? { ...l, ...values } : l)));
  }
  function changeDimensionUnit(index: number, unit: "呎" | "寸") {
    const line = lines[index];
    if (!line || line.dimensionUnit === unit) return;
    const factor =
      line.dimensionUnit === "呎" && unit === "寸"
        ? 12
        : line.dimensionUnit === "寸" && unit === "呎"
          ? 1 / 12
          : 1;
    update(index, {
      dimensionUnit: unit,
      length: line.length ? roundDimension(line.length * factor) : 0,
      width: line.width ? roundDimension(line.width * factor) : 0,
      height: line.height ? roundDimension(line.height * factor) : 0,
    });
  }
  const linkedSource = linkedPrompt
    ? lines.find((line) => line.id === linkedPrompt)
    : undefined;
  const linkedChoices = (linkedSource?.itemSnapshot.linkedServiceIds ?? [])
    .map((id) => services.find((service) => service.id === id))
    .filter((service): service is ServiceItem => Boolean(service))
    .filter(
      (service) => !lines.some((line) => line.itemId === service.id),
    );
  function addLinkedWorks() {
    if (!linkedChoices.length) {
      setLinkedPrompt(null);
      return;
    }
    setLines([
      ...lines,
      ...linkedChoices.map((service) => ({
        id: crypto.randomUUID(),
        itemId: service.id,
        itemSnapshot: structuredClone(service),
        position: service.scope ?? "",
        length: 0,
        width: 0,
        height: 0,
        dimensionUnit: "寸" as const,
        quantity: 1,
        style: service.allowPending ? "待選" : "",
        notes: "",
      })),
    ]);
    setLinkedPrompt(null);
  }
  const customerCandidates: Customer[] = live
    ? liveCustomers.map((row) => ({
        ...EMPTY_CUSTOMER,
        id: row.id,
        name: row.name,
        phone: row.phone,
        whatsapp: row.whatsapp ?? "",
        contactName: row.contactName ?? "",
        contactPhone: row.contactPhone ?? "",
        address: row.address ?? "",
        district: row.district ?? "",
      }))
    : engine.listCustomers(actor).map((profile) => profile.customer);
  return (
    <>
      <PageHead
        title={
          editingInvoice
            ? "修改單"
            : directInvoice
              ? "建立 Invoice"
              : orderEdit
                ? "修改報價"
                : wizard
                  ? "建立報價"
                  : "修改報價"
        }
        actions={
          <>
            <Button
              onClick={() => {
                if (editingInvoice) {
                  if (wizardStep === 2) {
                    setWizardStep(1);
                    return;
                  }
                  nav("/invoices");
                  return;
                }
                if (directInvoice) {
                  if (wizardStep === 3) {
                    setWizardStep(2);
                    return;
                  }
                  if (wizardStep === 2) {
                    setWizardStep(1);
                    return;
                  }
                  nav("/direct-invoices");
                  return;
                }
                if (orderEdit) {
                  nav(`/quotes/${id}`);
                  return;
                }
                if (wizard && wizardStep === 1) {
                  setExitConfirm(true);
                  return;
                }
                if (wizard) {
                  setWizardStep(1);
                  return;
                }
                nav(existing ? "/quotes/" + existing.id : "/quotes");
              }}
            >
              返回
            </Button>
            {orderEdit ? (
              <Button variant="primary" onClick={saveOrder}>
                儲存修改
              </Button>
            ) : directInvoice ? null : (
              <Button
                variant={clerkEditor ? "primary" : "secondary"}
                onClick={() => save("draft")}
              >
                {clerkEditor ? (
                  <>
                    <Check size={20} />
                    儲存更正
                  </>
                ) : (
                  "儲為草稿"
                )}
              </Button>
            )}
          </>
        }
      />
      {wizard && !orderEdit && (
        <QuoteWizardProgress
          step={wizardStep}
          directInvoice={directInvoice}
          editInvoice={editingInvoice}
        />
      )}
      {clerkEditor && (
        <p className="inline-warning">
          開單員更正模式：儲存後會建立新版本，項目及價錢會更新；原版本保留，
          需要重新準備列印、客戶簽署及提交Office。
        </p>
      )}
      <div
        className={`editor-layout ${wizard ? `quote-wizard-layout wizard-step-${wizardStep}` : ""}`}
      >
        <div className="editor-main">
          {(!wizard || wizardStep === 1) && directInvoice && (
            <Section number="01" title="銷售員資料">
              <Field label="手寫單編號"><input value={handwrittenNumber} onChange={(event) => setHandwrittenNumber(event.target.value)} placeholder="例如：手寫單編號" /></Field>
              <div className="form-grid three">
                <Field label="開單日期" required>
                  <input
                    aria-label="開單日期"
                    type="date"
                    value={invoiceDate}
                    onChange={(event) => setInvoiceDate(event.target.value)}
                  />
                </Field>
                <Field label="Sales主管" required={!live}>
                  {live ? (
                    <select
                      aria-label="Sales主管"
                      value={liveSupervisorName}
                      onChange={(event) => {
                        const name = event.target.value;
                        setLiveSupervisorName(name);
                        const selected = liveStaff.find((staff) => staff.name === name);
                        if (selected?.team === "A" || selected?.team === "B" || selected?.team === "C") setInvoiceTeam(selected.team);
                      }}
                    >
                      <option value="">請選擇 Sales主管</option>
                      {liveSupervisorName && !liveStaff.some((staff) => ["supervisor", "head"].includes(staff.role) && staff.name === liveSupervisorName) && <option value={liveSupervisorName}>{liveSupervisorName}（現有）</option>}
                      {liveStaff.filter((staff) => ["supervisor", "head"].includes(staff.role)).map((staff) => <option key={staff.id} value={staff.name}>{staff.name}</option>)}
                    </select>
                  ) : (
                    <select
                      aria-label="Sales主管"
                      value={supervisorId}
                      onChange={(event) => setSupervisorId(event.target.value)}
                    >
                      {supervisorOptions.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}（{candidate.code}）
                        </option>
                      ))}
                    </select>
                  )}
                </Field>                <Field label="銷售員" required={!live}>
                  {live ? (
                    <select
                      aria-label="銷售員"
                      value={liveSalesName}
                      onChange={(event) => setLiveSalesName(event.target.value)}
                    >
                      <option value="">請選擇 Sales</option>
                      {liveSalesName && !liveStaff.some((staff) => staff.role === "sales" && staff.name === liveSalesName) && <option value={liveSalesName}>{liveSalesName}（現有）</option>}
                      {liveStaff.filter((staff) => staff.role === "sales").map((staff) => <option key={staff.id} value={staff.name}>{staff.name}</option>)}
                    </select>
                  ) : (
                    <select
                      aria-label="銷售員"
                      value={salesId}
                      onChange={(event) => setSalesId(event.target.value)}
                    >
                      {salesOptions.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}（{candidate.code}）
                        </option>
                      ))}
                    </select>
                  )}
                </Field>

                <Field label="Team">
                  <select value={invoiceTeam} onChange={(event) => setInvoiceTeam(event.target.value as "" | "A" | "B" | "C")}>
                    <option value="">未指定</option>
                    <option value="A">Team A</option>
                    <option value="B">Team B</option>
                    <option value="C">Team C</option>
                  </select>
                </Field>
                <Field label="單類">
                  <label className="checkbox-label">
                    <input type="checkbox" checked={isAdditional} onChange={(event) => setIsAdditional(event.target.checked)} /> 後加單
                  </label>
                </Field>
                {!editingInvoice && directInvoice && (
                  <Field label="Sale 佣金">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={saleCommissionEligible}
                        disabled={!isAdditional || !customer.id}
                        onChange={(event) => setSaleCommissionEligible(event.target.checked)}
                      />{" "}
                      本單計入 Sale 佣金
                    </label>
                    <small className="field-help">
                      Default ON。只有新單 + 後加單 + 現有客人可選擇；一經建立不可更改。
                    </small>
                  </Field>
                )}
                {isAdditional && (
                  <Field label="原單">
                    <select value={parentInvoiceId} onChange={(event) => setParentInvoiceId(event.target.value)}>
                      <option value="">未指定</option>
                      {parentInvoices.map((parent) => <option key={parent.id} value={parent.id}>{parent.number} · {parent.customerName}</option>)}
                    </select>
                  </Field>
                )}
              </div>
              {editingInvoice && (
                <Field label="單種">
                  <div className="order-category-chips">
                    {(
                      Object.keys(
                        INVOICE_CATEGORY_NAMES,
                      ) as InvoiceCategory[]
                    ).map((category) => (
                      <button
                        type="button"
                        key={category}
                        className={
                          directCategories.includes(category)
                            ? "selected"
                            : ""
                        }
                        onClick={() =>
                          setDirectCategories((current) =>
                            current.includes(category)
                              ? current.length === 1
                                ? current
                                : current.filter(
                                    (item) => item !== category,
                                  )
                              : [...current, category],
                          )
                        }
                      >
                        {INVOICE_CATEGORY_NAMES[category]}
                      </button>
                    ))}
                  </div>
                </Field>
              )}
              {editingInvoice && directCategories.includes("grant-80k") && (
                <div className="form-grid two municipal-grant-fields">
                  <Field label="8萬申請編號">
                    <input
                      aria-label="8萬申請編號"
                      value={grantApplicationNumber}
                      onChange={(event) =>
                        setGrantApplicationNumber(event.target.value)
                      }
                      placeholder="例如：M24902103"
                    />
                  </Field>
                  <Field label="批核金額">
                    <input
                      aria-label="批核金額"
                      type="number"
                      min="0"
                      step="0.01"
                      value={grantApprovedAmount}
                      onChange={(event) =>
                        setGrantApprovedAmount(event.target.value)
                      }
                    />
                  </Field>
                </div>
              )}
            </Section>
          )}
          {(!wizard || wizardStep === 1) && (
          <Section
            number={directInvoice ? "02" : "01"}
            title="客戶資料"
            action={
              editingInvoice ? undefined : (
                <div className="section-actions">
                  <Button onClick={() => setCustomers(true)}>
                    選擇現有客戶
                  </Button>
                </div>
              )
            }
          >
            <CustomerForm
              value={customer}
              onChange={setCustomer}
              hideNotes={directInvoice}
            />
          </Section>
          )}
          {(!wizard || wizardStep === 2) && (
          <Section
            number="02"
            title="工程項目"
            action={
              <Button onClick={() => setPicker(true)}>
                <Plus size={20} />
                新增工程
              </Button>
            }
          >
            {lines.length === 0 ? (
              <Empty
                title="加入今次需要做的工程"
                description="選工程，再輸入現場尺寸及位置。"
                action={
                  <Button onClick={() => setPicker(true)}>
                    <Plus size={20} />
                    選擇工程
                  </Button>
                }
              />
            ) : (
              <div className="quote-lines">
                {lines.map((l, i) => {
                  const s = l.itemSnapshot,
                    a = pricing.lineAmounts.find((a) => a.id === l.id);
                  const firstInCategory =
                    i === 0 ||
                    lines[i - 1].itemSnapshot.category !== s.category;
                  const lastInCategory =
                    i === lines.length - 1 ||
                    lines[i + 1].itemSnapshot.category !== s.category;
                  const categoryTotal = lines
                    .filter((line) => line.itemSnapshot.category === s.category)
                    .reduce(
                      (total, line) =>
                        total +
                        (pricing.lineAmounts.find(
                          (amount) => amount.id === line.id,
                        )?.preDiscount ?? 0),
                      0,
                    );
                  return (
                    <React.Fragment key={l.id}>
                    {firstInCategory && !directInvoice && (
                      <div className="quote-category-head">{s.category}</div>
                    )}
                    <article
                      className={`line-card ${l.pricePending ? "pending-price" : ""} ${directInvoice ? "direct-line-card" : ""}`}
                    >
                      <div className={`line-head ${directInvoice ? "direct-line-head" : ""}`}>
                        <span className="line-index">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <div className="line-title-row"><h3>{s.name}</h3>{(!l.manual || l.itemId.startsWith("free-")) && !l.customWork && <button type="button" className="line-title-edit" onClick={() => { setRenameIndex(i); setRenameValue(s.name); setRenameDetails(s.details ?? ""); }}>更改</button>}</div>
                          {serviceDetails(s) && (
                            <small className="line-service-details">
                              {serviceDetails(s)}
                            </small>
                          )}
                          {s.category === "套餐" && s.packageItems && (
                            <div className="line-package-items">
                              {s.packageItems.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).map((item, index) => (
                                <div key={`${index}-${item}`}>{item}</div>
                              ))}
                            </div>
                          )}
                          {l.pricePending ? (
                            <span className="quote-pending">待報價</span>
                          ) : (
                            <span className="muted">
                              {money(s.price)}／{s.unit}
                            </span>
                          )}
                        </div>
                        {!directInvoice && (
                          <Button
                            variant="ghost"
                            disabled={Boolean(l.customRequestId)}
                            aria-label={`移除${s.name}`}
                            onClick={() =>
                              setLines(lines.filter((_, n) => n !== i))
                            }
                          >
                            <Trash2 size={20} />
                          </Button>
                        )}
                      </div>
                      <div className={`form-grid line-inputs ${directInvoice ? "direct-line-inputs" : ""}`}>
                        {s.measure === "area" && ["清拆", "泥水"].includes(s.category) ? (
                          <Field label="面積（平方呎）" required><input type="number" min="0" step="0.01" value={l.quantity || ""} onChange={(e) => update(i, { quantity: Number(e.target.value), length: 0, width: 0, height: 0 })} /></Field>
                        ) : s.measure === "area" || s.measure === "length" ? (
                          <>
                            <Field label={s.measure === "area" ? "闊度" : "長度／尺數"} required><input type="number" min="0" step="0.01" value={l.length || ""} onChange={(e) => update(i, { length: Number(e.target.value) })} /></Field>
                            {s.measure === "area" && <Field label="高度" required><input type="number" min="0" step="0.01" value={l.width || ""} onChange={(e) => update(i, { width: Number(e.target.value) })} /></Field>}
                            <Field label="單位">
                              <select value={l.dimensionUnit} onChange={(event) => changeDimensionUnit(i, event.target.value as "呎" | "寸")}>
                                <option value="呎">呎</option>
                                <option value="寸">吋</option>
                              </select>
                            </Field>
                          </>
                        ) : (
                          <Field
                            label={
                              s.measure === "fixed" ? "項目數量" : "數量／套數"
                            }
                            required
                          >
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={l.quantity}
                              disabled={Boolean(l.customRequestId) || isInsuranceLine(l)}
                              onChange={(e) =>
                                update(i, { quantity: Number(e.target.value) })
                              }
                            />
                          </Field>
                        )}
                        {s.options.length > 0 && (
                          <Field label="款式／顏色">
                            <select
                              value={l.style}
                              onChange={(e) =>
                                update(i, { style: e.target.value })
                              }
                            >
                              {s.allowPending && <option>待選</option>}
                              {!s.allowPending && (
                                <option value="">選擇款式</option>
                              )}
                              {s.options.map((o) => (
                                <option key={o}>{o}</option>
                              ))}
                            </select>
                          </Field>
                        )}
                      </div>
                      {directInvoice && (
                        <Button
                          className="direct-line-delete"
                          variant="ghost"
                          disabled={Boolean(l.customRequestId)}
                          aria-label={`移除${s.name}`}
                          onClick={() => {
                            if (isInsuranceLine(l)) setInsuranceDeleted(true);
                            setLines(lines.filter((_, n) => n !== i));
                          }}
                        >
                          <Trash2 size={19} />
                        </Button>
                      )}
                      {s.measure === "area" || s.measure === "length" ? (
                        <div className="measurement-conversion">
                          {l.manualAmountCents !== undefined && !l.insuranceAuto
                            ? `總價 ${money(effectiveLineCents(l) / 100)}`
                            : s.measure === "area" && ["清拆", "泥水"].includes(s.category)
                              ? `輸入 ${l.quantity || 0} 平方呎 × ${money(s.price)}／平方呎`
                              : s.measure === "area"
                                ? `闊度 ${l.length || 0} × 高度 ${l.width || 0} ${l.dimensionUnit} = ${roundDimension(feetNumber(l.length, l.dimensionUnit))} × ${roundDimension(feetNumber(l.width, l.dimensionUnit))} ${s.unit}`
                                : `輸入 ${l.length || 0} ${l.dimensionUnit} = ${roundDimension(feetNumber(l.length, l.dimensionUnit))} ${s.unit}`}
                          {l.manualAmountCents === undefined && a?.billedQty
                            ? ` · 計費 ${a.billedQty} ${s.unit}`
                            : ""}
                        </div>
                      ) : null}
                      {s.category === "產品" && (
                      <div className="quote-product-style">
                        <span className="field-label">產品款式</span>
                        {l.productStyle ? (
                          <div className="quote-product-style-selected">
                            <QuoteStyleThumb snapshot={l.productStyle} />
                            <div>
                              <strong>
                                {l.productStyle.factoryName} ·{" "}
                                {l.productStyle.seriesName}
                              </strong>
                              <small>{l.productStyle.productCode}</small>
                            </div>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setStyleCategory("all");
                                setStyleFactoryId("");
                                setStyleLineIndex(i);
                              }}
                            >
                              更改
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() =>
                                update(i, { productStyle: undefined })
                              }
                            >
                              移除
                            </Button>
                          </div>
                        ) : (
                          <Button
                            onClick={() => {
                              setStyleCategory("all");
                              setStyleFactoryId("");
                              setStyleLineIndex(i);
                            }}
                          >
                            選擇產品款式
                          </Button>
                        )}
                      </div>
                      )}
                      {!directInvoice && (
                        <details className="line-notes">
                          <summary>現場要求及注意事項（選填）</summary>
                          <textarea
                            rows={2}
                            value={l.notes}
                            placeholder="客戶要求、施工難點或需要特別留意的位置"
                            onChange={(e) =>
                              update(i, { notes: e.target.value })
                            }
                          />
                        </details>
                      )}
                      <div className="line-footer">
                        <span>
                          {a?.minApplied
                            ? `按最低 ${a.billedQty} ${s.unit}計費`
                            : directInvoice
                              ? ""
                              : s.details || "按現場實際範圍計價"}
                        </span>
                        {l.pricePending ? (
                          <strong className="quote-pending">待報價</strong>
                        ) : (
                          <strong>{money(effectiveLineCents(l) / 100)}</strong>
                        )}
                        {directInvoice && ["invoice_clerk", "admin"].includes(actor.role) && !l.pricePending && (
                          <Button type="button" variant="ghost" onClick={() => {
                            setManualLineIndex(i);
                            setManualLineValue(String(effectiveLineCents(l) / 100));
                            setManualLineReasonType(l.manualReason && !MANUAL_PRICE_REASONS.includes(l.manualReason as never) ? "其他" : (l.manualReason ?? ""));
                            setManualLineReasonOther(l.manualReason && !MANUAL_PRICE_REASONS.includes(l.manualReason as never) ? l.manualReason : "");
                            setManualShowReason(Boolean(l.showReasonOnInvoice));
                          }}>夾硬改價</Button>
                        )}
                      </div>
                      {(s.linkedServiceIds ?? []).some(
                        (id) => !lines.some((line) => line.itemId === id),
                      ) && (
                        <button
                          type="button"
                          className="linked-quote-button"
                          onClick={() => setLinkedPrompt(l.id)}
                        >
                          <Plus size={17} />
                          需要加連貫工程？
                        </button>
                      )}
                    </article>
                    {lastInCategory && !directInvoice && (
                      <div className="quote-category-subtotal">
                        <span>工程小計</span>
                        <strong>{money(categoryTotal)}</strong>
                      </div>
                    )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
            {wizard && (
              <div className="quote-step2-summary">
                {!directInvoice && (
                <div className="quote-step2-discount">
                  <label>
                    全單折扣
                    <select
                      value={discountMode}
                      onChange={(event) =>
                        setDiscountMode(
                          event.target.value as DiscountMode,
                        )
                      }
                    >
                      <option value="none">原價（不打折）</option>
                      <option value="rate">百分比折扣</option>
                      <option value="amount">自訂扣減</option>
                    </select>
                  </label>
                  {discountMode === "amount" && (
                    <label>
                      扣減金額（HKD）
                      <input
                        type="number"
                        min="0"
                        max={pricing.subtotal}
                        value={discountValue || ""}
                        onChange={(event) =>
                          setDiscountValue(Number(event.target.value))
                        }
                      />
                    </label>
                  )}
                  {discountMode === "rate" && (
                    <label>
                      折扣百分比
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={discountValue || ""}
                        onChange={(event) =>
                          setDiscountValue(Number(event.target.value))
                        }
                      />
                    </label>
                  )}
                </div>
                )}
                <div className="quote-step2-total">
                  <span>成交金額</span>
                  <strong>{money(effectiveTotalCents / 100)}</strong>
                </div>
              </div>
            )}
            <div className="quote-add-bottom">
              <Button
                aria-label="新增工程項目"
                onClick={() => setPicker(true)}
              >
                <Plus size={20} />
                新增工程
              </Button>
              <Button type="button" onClick={sortLinesByEngineeringOrder} disabled={lines.length < 2}>
                工程順序排
              </Button>
            </div>
          </Section>
          )}
          {directInvoice && wizardStep === 3 && (
            <>
              <h2 className="quote-step-title">3. 確認發票</h2>
              <div className="handoff-actions direct-confirm-actions">
                <Button
                  variant="primary"
                  onClick={() => requestAnimationFrame(() => window.print())}
                >
                  <Printer size={18} /> 列印
                </Button>
                <Button onClick={() => setWizardStep(2)}>修改</Button>
                <Button
                  onClick={exportExcel}
                  disabled={exporting}
                >
                  <Download size={18} /> {exporting ? "匯出中…" : "匯出"}
                </Button>
              </div>
              <div className="handoff-print-grid">
                <div className="handoff-print-settings">
                  <h3>發票摘要</h3>
                  <Field label="開單日期" required>
                    <input type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} required />
                  </Field>
                  <Field label="打單日期">
                    <input value={existingInvoice ? hktDateValue(existingInvoice.createdAt) : todayValue} readOnly />
                  </Field>
                  <Field label="銷售員">
                    <input
                      value={displaySalesName}
                      readOnly
                    />
                  </Field>
                  <Field label="Sales主管">
                    <input
                      value={displaySupervisorName}
                      readOnly
                    />
                  </Field>
                  <Field label="單種" required>
                    <div className="order-category-chips">
                      {(
                        Object.keys(
                          INVOICE_CATEGORY_NAMES,
                        ) as InvoiceCategory[]
                      ).map((category) => (
                        <button
                          type="button"
                          key={category}
                          className={
                            directCategories.includes(category)
                              ? "selected"
                              : ""
                          }
                          onClick={() =>
                            setDirectCategories((current) =>
                              current.includes(category)
                                ? current.length === 1
                                  ? current
                                  : current.filter(
                                      (item) => item !== category,
                                    )
                                : [...current, category],
                            )
                          }
                        >
                          {INVOICE_CATEGORY_NAMES[category]}
                        </button>
                      ))}
                    </div>
                  </Field>
                  {directCategories.includes("grant-80k") && (
                    <div className="form-grid two municipal-grant-fields">
                      <Field label="8萬申請編號">
                        <input
                          aria-label="8萬申請編號"
                          value={grantApplicationNumber}
                          onChange={(event) =>
                            setGrantApplicationNumber(event.target.value)
                          }
                          placeholder="例如：M24902103"
                        />
                      </Field>
                      <Field label="批核金額">
                        <input
                          aria-label="批核金額"
                          type="number"
                          min="0"
                          step="0.01"
                          value={grantApprovedAmount}
                          onChange={(event) =>
                            setGrantApprovedAmount(event.target.value)
                          }
                        />
                      </Field>
                    </div>
                  )}
                  {live && (
                    <>
                      <Field label="總價折扣（HKD，選填）"><input aria-label="總價折扣" type="number" min="0" step="0.01" value={invoiceDiscount} onChange={(event) => setInvoiceDiscount(event.target.value)} placeholder="0.00" /></Field>
                      <div className="discount-rate-preview"><span>實收比例</span><strong>{discountPercentLabel}</strong></div>
                      {discountCommissionWarning && <p className="discount-rate-warning">折扣已達 5% 或以上，Sale 佣金會按實收價減少。</p>}
                      <Field label="備註（選填）"><textarea aria-label="發票備註" rows={2} maxLength={1000} value={invoiceNote} onChange={(event) => setInvoiceNote(event.target.value)} placeholder="輸入會顯示在 Invoice 的備註" /></Field>
                    </>
                  )}
                  {live && (
                    <div className="payment-plan-editor">
                      {customPlan.map((row, index) => {
                        const amountCents = Math.max(0, Math.round((Number(row.amount) || 0) * 100));
                        const percent = effectiveTotalCents > 0 ? (amountCents / effectiveTotalCents) * 100 : 0;
                        return <div className="payment-plan-row" key={index}>
                          <div className="payment-plan-row-head">
                            <input aria-label={`第${index + 1}期名稱`} value={row.label} onChange={(event) => setCustomPlan((current) => current.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} placeholder="期數名稱" />
                            <Button type="button" variant="ghost" disabled={customPlan.length <= 1} onClick={() => setCustomPlan((current) => distributeCustomPlan(current.filter((_, i) => i !== index), effectiveTotalCents))}>移除</Button>
                          </div>
                          <div className="payment-plan-row-values">
                            <label className="payment-plan-amount"><span>HK$</span><input aria-label={`第${index + 1}期金額`} type="number" min="0" step="0.01" value={row.amount} readOnly={index > 0} onChange={(event) => {
                              const amount = event.target.value;
                              setCustomPlan((current) => distributeCustomPlan(current.map((item, i) => i === index ? { ...item, amount } : item), effectiveTotalCents));
                            }} placeholder="0.00" /></label>
                            <span className="payment-plan-percent">{percent.toFixed(2)}%</span>
                          </div>
                        </div>;
                      })}
                      <div className="payment-plan-footer">
                        <Button type="button" variant="secondary" onClick={() => setCustomPlan((current) => distributeCustomPlan([...current, { label: `第${current.length + 1}期`, amount: "" }], effectiveTotalCents))}>+ 加一期</Button>
                      </div>
                    </div>
                  )}
                  <div className="handoff-prepared">
                    <span>正式發票號</span>
                    <strong>建立後產生</strong>
                    <span>列印日期</span>
                    <strong>{invoiceDate}</strong>
                    <span>銷售員</span>
                    <strong>
                      {displaySalesName}
                    </strong>
                    <span>Sales主管</span>
                    <strong>
                      {displaySupervisorName}
                    </strong>
                  </div>
                </div>
                <div
                  className={`handoff-quote-preview ${directInvoice ? "direct-preview" : ""}`}
                  id="direct-invoice-preview"
                >
                  <div className="handoff-preview-title">預覽發票</div>
                  <InvoiceExcelPreview data={directDocument} />
                </div>
              </div>
            </>
          )}
          {(base?.signature || clerkEditor) && !orderEdit && (
            <Section title="版本修改原因">
              <Field label="修改原因" required>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="儲存後建立新版本，原簽署版本保留。"
                />
              </Field>
            </Section>
          )}
        </div>
        {!wizard && (
        <aside className="quote-summary">
          <h2>報價摘要</h2>
          <div className="summary-row">
            <span>工程小計</span>
            <strong>{money(pricing.subtotal)}</strong>
          </div>
          <Field label="全單折扣">
            <select
              value={discountMode === "rate" ? ratePreset : discountMode}
              onChange={(e) => {
                const choice = e.target.value;
                if (choice === "95") {
                  setDiscountMode("rate");
                  setDiscountValue(95);
                  setRatePreset("95");
                } else if (choice === "rate") {
                  setDiscountMode("rate");
                  setRatePreset("custom");
                  if (!discountValue) setDiscountValue(95);
                } else {
                  setDiscountMode(choice as DiscountMode);
                  setDiscountValue(0);
                  setRatePreset("custom");
                }
              }}
            >
              <option value="none">原價（不打折）</option>
              <option value="95">95折</option>
              <option value="rate">自訂折扣</option>
              <option value="amount">自訂扣減</option>
            </select>
          </Field>
          {discountMode === "rate" && (
            <Field label="折後百分比" hint="例如95 = 95折">
              <input
                type="number"
                min="0"
                max="100"
                step=".1"
                value={discountValue || ""}
                onChange={(e) => {
                  setRatePreset("custom");
                  setDiscountValue(Number(e.target.value));
                }}
              />
            </Field>
          )}
          {discountMode === "amount" && (
            <Field label="扣減金額（HKD）" hint="由工程小計直接扣減">
              <input
                type="number"
                min="0"
                max={pricing.subtotal}
                step=".01"
                value={discountValue || ""}
                onChange={(e) => setDiscountValue(Number(e.target.value))}
              />
            </Field>
          )}
          {discountMode !== "none" && (
            <div className="summary-row discount-row">
              <span>
                {discountMode === "amount" ? "本次扣減" : "折扣後扣減"}
              </span>
              <strong>−{money(pricing.subtotal - pricing.total)}</strong>
            </div>
          )}
          {discount < 0.95 && (
            <p className="inline-warning">
              低於95折將降低佣金，請先與主管商量。
            </p>
          )}
          {pendingCount > 0 && (
            <p className="inline-warning">
              有 {pendingCount} 項自訂工程待工程部報價，未可提交或列印。
            </p>
          )}
          {pendingCount === 0 && onlyCustom && (
            <p className="inline-warning">
              報價單必須最少有一項工程價目表項目，未可提交或列印。
            </p>
          )}
          <div className="summary-total">
            <span>成交金額</span>
            <strong>{money(pricing.total)}</strong>
          </div>
          {clerkEditor ? (
            <Button
              className="full-width"
              variant="primary"
              onClick={() => save("draft")}
            >
              儲存更正
            </Button>
          ) : !wizard ? (
            <Button
              className="full-width"
              variant="primary"
              disabled={pendingCount > 0 || onlyCustom}
              onClick={() => save("deal")}
            >
              前往預覽及成交 <ArrowRight size={20} />
            </Button>
          ) : null}
        </aside>
        )}
      </div>
      {wizard && !orderEdit && (
        <div className="quote-wizard-footer">
          {directInvoice && !editingInvoice && (
            <Button type="button" onClick={() => void saveDirectDraft()} disabled={draftSaving}>
              {draftSaving ? "儲存中…" : "儲存草稿"}
            </Button>
          )}
          {draftMessage && <span className="muted">{draftMessage}</span>}
          {(wizardStep === 2 || wizardStep === 3) && (
            <Button onClick={() => setWizardStep((wizardStep - 1) as 1 | 2)}>
              上一步
            </Button>
          )}
          {wizardStep === 1 ? (
            <Button variant="primary" onClick={() => void saveCustomerAndContinue()}>
              下一步 <ArrowRight size={18} />
            </Button>
          ) : wizardStep === 2 && directInvoice ? (
            editingInvoice ? (
              <Button
                variant="primary"
                disabled={
                  pendingCount > 0 ||
                  onlyCustom ||
                  !lines.length
                }
                onClick={saveInvoiceAmendment}
              >
                儲存修改 <Check size={18} />
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={pendingCount > 0 || onlyCustom || !lines.length || reserving}
                onClick={async () => {
                  if (await ensureReservation()) setWizardStep(3);
                }}
              >
                {reserving ? "預留號碼中…" : "下一步：預覽發票"} <ArrowRight size={18} />
              </Button>
            )
          ) : wizardStep === 3 && directInvoice ? (
            <Button
              variant="primary"
              onClick={createDirectInvoice}
              disabled={(live && liveSaving) || !planIsValid}
            >
              {live && liveSaving ? "建立中…" : "確定建立發票"}{" "}
              <ArrowRight size={18} />
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={pendingCount > 0 || onlyCustom}
              onClick={() => save("handoff")}
            >
              下一步：列印簽署 <ArrowRight size={18} />
            </Button>
          )}
        </div>
      )}
      {styleLineIndex !== null && (
        <Dialog
          wide
          title="選擇產品款式"
          onClose={() => {
            setStyleLineIndex(null);
            setStyleFactoryId("");
          }}
        >
          {!styleFactory ? (
            <>
              <div className="category-chips">
                <button
                  type="button"
                  className={styleCategory === "all" ? "selected" : ""}
                  onClick={() => setStyleCategory("all")}
                >
                  全部
                </button>
                {SUPPLIER_CATEGORIES.map((category) => (
                  <button
                    type="button"
                    key={category}
                    className={styleCategory === category ? "selected" : ""}
                    onClick={() => setStyleCategory(category)}
                  >
                    {category}
                  </button>
                ))}
              </div>
              {filteredStyleSuppliers.length === 0 ? (
                <p className="section-empty">
                  此分類暫未設定產品款式；請先由Super Admin建立工廠相簿。
                </p>
              ) : (
                <div className="quote-style-factories">
                  {filteredStyleSuppliers.map((supplier) => (
                    <button
                      type="button"
                      className="quote-style-factory"
                      key={supplier.id}
                      onClick={() => setStyleFactoryId(supplier.id)}
                    >
                      {supplier.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="text-button"
                onClick={() => setStyleFactoryId("")}
              >
                ← 返回工廠
              </button>
              <h3 className="quote-style-factory-title">
                {styleFactory.name}
              </h3>
              {styleSeries.length === 0 ? (
                <p className="section-empty">
                  此工廠尚未有產品款式圖片。
                </p>
              ) : (
                <div className="quote-style-series">
                  {styleSeries.map((item) => (
                    <div key={item.id}>
                      <h4>{item.name}</h4>
                      <div className="quote-style-images">
                        {item.images.map((image) => (
                          <button
                            type="button"
                            className="quote-style-image-choice"
                            key={image.id}
                            onClick={() => {
                              if (styleLineIndex === null) return;
                              update(styleLineIndex, {
                                productStyle: {
                                  supplierId: styleFactory.id,
                                  factoryName: styleFactory.name,
                                  seriesId: item.id,
                                  seriesName: item.name,
                                  imageId: image.id,
                                  productCode: image.productCode,
                                  attachment: image.attachment,
                                },
                              });
                              setStyleLineIndex(null);
                              setStyleFactoryId("");
                            }}
                          >
                            <span className="quote-style-image-frame">
                              <QuoteStylePicture
                                attachment={image.attachment}
                                alt={image.productCode}
                              />
                            </span>
                            <small>{image.productCode}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Dialog>
      )}
      {renameIndex !== null && lines[renameIndex] && (
        <Dialog title="更改項目文字" onClose={() => setRenameIndex(null)}>
          <p className="dialog-intro">只更改這張單顯示的文字，不會改動天書項目或價錢。</p>
          <Field label="項目名稱" required><input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus /></Field>
          <Field label="項目詳細（選填）"><textarea rows={2} value={renameDetails} onChange={(e) => setRenameDetails(e.target.value)} /></Field>
          <div className="dialog-actions">
            <Button type="button" onClick={() => setRenameIndex(null)}>取消</Button>
            <Button type="button" variant="primary" disabled={!renameValue.trim()} onClick={() => { const line = lines[renameIndex]; if (line) update(renameIndex, { itemSnapshot: { ...line.itemSnapshot, name: renameValue.trim(), details: renameDetails.trim() } }); setRenameIndex(null); }}>儲存文字</Button>
          </div>
        </Dialog>
      )}
      {linkedPrompt && linkedSource && (
        <Dialog title="連貫工程" onClose={() => setLinkedPrompt(null)}>
          <p className="dialog-intro">
            「{linkedSource.itemSnapshot.name}」有建議連貫工程。是否一併加入報價？
          </p>
          <div className="quote-linked-list">
            {linkedChoices.length === 0 ? (
              <p className="section-empty">所有連貫工程已加入此報價。</p>
            ) : (
              linkedChoices.map((service) => (
                <div className="quote-linked-row" key={service.id}>
                  <strong>{service.name}</strong>
                  {service.details && <small>{service.details}</small>}
                </div>
              ))
            )}
          </div>
          <div className="dialog-actions">
            <Button onClick={() => setLinkedPrompt(null)}>暫不加入</Button>
            <Button
              variant="primary"
              disabled={linkedChoices.length === 0}
              onClick={addLinkedWorks}
            >
              加入連貫工程
            </Button>
          </div>
        </Dialog>
      )}
            {manualLineIndex !== null && lines[manualLineIndex] && (
        <Dialog title="夾硬改價（單項）" onClose={() => { setManualLineIndex(null); if (!manualLineReason) { setManualLineValue(""); setManualLineReasonType(""); setManualLineReasonOther(""); } }}>
          <p className="dialog-intro">{lines[manualLineIndex].itemSnapshot.name}。原價：{money((pricing.lineAmounts.find((entry) => entry.id === lines[manualLineIndex].id)?.amount ?? 0) * discount)}</p>
          <div className="form-grid two">
            <Field label="成交價" required><input aria-label="項目成交價" type="number" min="0" step="0.01" value={manualLineValue} onChange={(e) => { const next = e.target.value; setManualLineValue(next); if (Number(next) !== 0 && manualLineReasonType === "免費") setManualLineReasonType(""); }} /></Field>
            <Field label="調整"><input readOnly value={manualLineValue ? money(Number(manualLineValue) - (pricing.lineAmounts.find((entry) => entry.id === lines[manualLineIndex].id)?.amount ?? 0) * discount) : "—"} /></Field>
          </div>
          <Field label="原因" required>
            <select aria-label="項目改價原因" value={manualLineReasonType} onChange={(e) => setManualLineReasonType(e.target.value)}>
              <option value="">請選擇原因</option>
              {MANUAL_PRICE_REASONS.filter((reason) => reason !== "免費" || Number(manualLineValue) === 0).map((reason) => <option key={reason} value={reason}>{reason}</option>)}
            </select>
          </Field>
          {manualLineReasonType === "其他" && <Field label="其他原因" required><input aria-label="其他項目改價原因" value={manualLineReasonOther} onChange={(e) => setManualLineReasonOther(e.target.value)} placeholder="請輸入原因" /></Field>}
          {manualLineReasonType === "其他" && <label className="switch-row"><span>顯示於單據</span><input type="checkbox" role="switch" checked={manualShowReason} onChange={(e) => setManualShowReason(e.target.checked)} /><span className="switch-track" /></label>}
          <div className="dialog-actions">
            <Button type="button" onClick={() => { update(manualLineIndex, { manualAmountCents: undefined, manualReason: undefined, insuranceAuto: true }); setManualLineIndex(null); setManualLineValue(""); setManualLineReasonType(""); setManualLineReasonOther(""); }}>取消改價</Button>
            <Button type="button" variant="primary" disabled={!manualLineValue || Number(manualLineValue) < 0 || !manualLineReason || (Number(manualLineValue) === 0 ? manualLineReasonType !== "免費" : manualLineReasonType === "免費" || manualLineReason.length < 3)} onClick={() => { update(manualLineIndex, { manualAmountCents: Math.round(Number(manualLineValue) * 100), manualReason: manualLineReason, insuranceAuto: false, showReasonOnInvoice: manualLineReasonType === "其他" ? manualShowReason : false }); setManualLineIndex(null); }}>確認成交價</Button>
          </div>
        </Dialog>
      )}
      {picker && (
        <Dialog
          wide
          title="新增工程項目"
          onClose={() => {
            setPicker(false);
            setCustomWork("");
          }}
        >
          {["sales", "supervisor", "head"].includes(actor.role) && (
            <div className="custom-work-request">
              <div className="custom-work-request-row">
                <input
                  aria-label="自訂工程內容"
                  value={customWork}
                  onChange={(event) =>
                    setCustomWork(event.target.value)
                  }
                  placeholder="輸入自訂工程內容"
                />
                <Button
                  variant="primary"
                  disabled={!customWork.trim()}
                  onClick={addCustomWork}
                >
                  發給工程部報價
                </Button>
              </div>
              <p>
                本項目需要工程部提供實質價錢後，才可以再報給客人
              </p>

            </div>
          )}
          <div className="service-free-inline">
            <div className="service-free-inline-head"><strong>天書搵唔到？直接輸入</strong><small>工程描述及成交價，天書只作參考。</small></div>
            <div className="service-free-form-grid">
              <Field label="工程描述" required><input value={freeForm.name} onChange={(e) => setFreeForm({ ...freeForm, name: e.target.value })} placeholder="例如：廚房加造吊櫃連石英石" /></Field>
              <Field label="數量" required><input type="number" min="0.01" step="0.01" value={freeForm.quantity} onChange={(e) => setFreeForm({ ...freeForm, quantity: e.target.value })} /></Field>
              <Field label="單位" required><input value={freeForm.unit} onChange={(e) => setFreeForm({ ...freeForm, unit: e.target.value })} placeholder="項 / 呎" /></Field>
              <Field label="成交價（整項總額）" required><input type="number" min="0.01" step="0.01" value={freeForm.price} onChange={(e) => setFreeForm({ ...freeForm, price: e.target.value })} placeholder="0.00" /></Field>
              <div className="free-note-field"><Field label="備註（選填）"><input value={freeForm.notes} onChange={(e) => setFreeForm({ ...freeForm, notes: e.target.value })} placeholder="例如：包送貨、清泥頭" /></Field></div>
            </div>
            <div className="service-free-inline-action"><Button type="button" variant="primary" disabled={!freeForm.name.trim() || Number(freeForm.price) <= 0 || Number(freeForm.quantity) <= 0} onClick={addFreeLine}>加入自訂項目</Button></div>
          </div>
          <Search
            value={itemSearch}
            onChange={setItemSearch}
            placeholder="搜尋工程名稱"
          />
          <div className="category-chips service-picker-chips">
            {categories.map((c) => (
              <button
                className={cat === c ? "selected" : ""}
                key={c}
                onClick={() => setCat(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="service-options">
            {services
              .filter(
                (s) =>
                  (cat === "全部" || s.category === cat) &&
                  `${s.name}${s.code}`.includes(itemSearch),
              )
              .map((s) => {
                const selectedIds = new Set(lines.map((line) => line.itemId));
                const locked = !canSelectService(s, selectedIds);
                return (
                  <button
                    key={s.id}
                    className="service-option"
                    disabled={locked}
                    title={locked ? "需要先加入相關項目" : undefined}
                    onClick={() => add(s)}
                  >
                    <span className="service-option-main">
                      <strong>{s.name}</strong>
                      <small>
                        {s.category} · {s.details || s.notes}
                        {locked && s.requiresLabel ? ` · 需要先加：${s.requiresLabel}` : ""}
                      </small>
                    </span>
                    <span className="numeric">
                      {money(s.price)}
                      <small>／{s.unit}</small>
                    </span>
                  </button>
                );
              })}
          </div>
          <p className="muted">初階原型示例價，未當作公司正式天書價目。</p>
        </Dialog>
      )}
      {customers && (
        <Dialog title="選擇現有客戶" onClose={() => setCustomers(false)}>
          {customerCandidates.length === 0 ? (
            <p>暫無可重用的客戶，請在報價填寫新客戶資料。</p>
          ) : (
            customerCandidates.map((c) => (
              <button
                className="customer-option"
                key={c.phone}
                onClick={() => {
                  setCustomer(structuredClone(c));
                  setCustomers(false);
                }}
              >
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {c.phone} · {c.address || [c.district, c.estate].filter(Boolean).join(" · ") || "未有地址"}
                  </small>
                </span>
                <ArrowUpRight size={22} />
              </button>
            ))
          )}
        </Dialog>
      )}
      {exitConfirm && (
        <Dialog title="儲存草稿？" onClose={() => setExitConfirm(false)}>
          <p className="dialog-intro">
            是否先儲存這張報價為草稿，再返回報價管理？
          </p>
          <div className="dialog-actions">
            <Button onClick={() => nav("/quotes")}>不儲存</Button>
            <Button variant="primary" onClick={() => save("draft")}>
              儲存草稿
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
export function PaymentDialog({
  quoteId,
  onClose,
}: {
  quoteId: string;
  onClose: () => void;
}) {
  const { actor, engine, run } = useApp();
  const [input, setInput] = useState<PaymentInput>({
    amount: 1500,
    method: "cash",
    date: DEMO_TODAY,
    custody: "sales",
    reference: "",
    notes: "",
  });
  return (
    <Dialog title="登記客戶付款" onClose={onClose}>
      <div className="form-grid two">
        <Field label="付款金額（HKD）" required>
          <input
            type="number"
            min=".01"
            step=".01"
            value={input.amount || ""}
            onChange={(e) =>
              setInput({ ...input, amount: Number(e.target.value) })
            }
          />
        </Field>
        <Field label="付款方式" required>
          <select
            value={input.method}
            onChange={(e) => {
              const method = e.target.value as PaymentInput["method"];
              setInput({
                ...input,
                method,
                custody: method === "cash" ? "sales" : "company",
              });
            }}
          >
            {Object.entries(METHOD_NAMES).map(([key, val]) => (
              <option value={key} key={key}>
                {val}
              </option>
            ))}
          </select>
        </Field>
        <Field label="實際收款日期" required>
          <input
            type="date"
            value={input.date}
            onChange={(e) => setInput({ ...input, date: e.target.value })}
          />
        </Field>
        <Field label="收款／保管位置">
          <select
            value={input.custody}
            onChange={(e) =>
              setInput({
                ...input,
                custody: e.target.value as "sales" | "company",
              })
            }
          >
            <option value="sales">Sales保管</option>
            <option value="company">公司戶口／公司</option>
          </select>
        </Field>
      </div>
      <Field label="交易／支票參考">
        <input
          value={input.reference || ""}
          onChange={(e) => setInput({ ...input, reference: e.target.value })}
        />
      </Field>
      <Field label="付款證明">
        <UploadField
          label="上載付款證明"
          attachment={input.proof}
          onSave={(proof) => setInput({ ...input, proof })}
          onClear={() => setInput({ ...input, proof: undefined })}
        />
      </Field>
      <Field label="備註">
        <textarea
          value={input.notes || ""}
          onChange={(e) => setInput({ ...input, notes: e.target.value })}
        />
      </Field>
      <p className="muted">這是付款登記，會計核對後才算有效收款。</p>
      <div className="dialog-actions">
        <Button onClick={onClose}>取消</Button>
        <Button
          variant="primary"
          onClick={() => {
            const p = run(
              () => engine.recordPayment(actor, quoteId, input),
              "付款已登記，待會計核對。",
            );
            if (p) onClose();
          }}
        >
          儲存付款記錄
        </Button>
      </div>
    </Dialog>
  );
}
export function QuoteDetail() {
  const { id = "" } = useParams();
  const { actor, engine, run } = useApp();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [prepare, setPrepare] = useState(false);
  const [printDate, setPrintDate] = useState(DEMO_TODAY);
  const [printSupervisor, setPrintSupervisor] = useState("");
  const [payment, setPayment] = useState(false);
  const [archive, setArchive] = useState(false);
  const [archiveReason, setArchiveReason] = useState("customer_rejected");
  const [archiveNote, setArchiveNote] = useState("");
  const [additionalOrder, setAdditionalOrder] = useState(false);
  const [parentQuoteId, setParentQuoteId] = useState("");
  let q: Quote | undefined;
  try {
    q = engine.getQuote(actor, id);
  } catch {}
  if (!q)
    return (
      <Empty
        title="沒有這張報價的查看權限"
        action={
          <Button onClick={() => nav(quoteListPath(actor.role))}>返回</Button>
        }
      />
    );
  const v = currentVersion(q),
    p = engine.pricing(actor, id),
    e = engine.eligibility(actor, id);
  const own = salesRoles.includes(actor.role) && q.ownerId === actor.id;
  const canEditOrderMeta = own && !q.archived && !q.invoiceId;
  const ownPreviousQuotes = engine
    .listQuotes(actor)
    .filter((item) => item.ownerId === actor.id && item.id !== q.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sameCustomerPrevious = ownPreviousQuotes.find((item) => {
    const customer = currentVersion(item).customer;
    return (
      (v.customer.id && customer.id === v.customer.id) ||
      (v.customer.phone &&
        customer.phone.replace(/\s+/g, "") ===
          v.customer.phone.replace(/\s+/g, ""))
    );
  });
  useEffect(() => {
    setAdditionalOrder(Boolean(q.isAdditionalOrder));
    setParentQuoteId(q.parentQuoteId ?? "");
  }, [q.id, q.isAdditionalOrder, q.parentQuoteId]);
  const preparation = v.printPreparation;
  const detailPendingCount = v.lines.filter(
    (line) => line.pricePending,
  ).length;
  const detailOnlyCustom =
    v.lines.length > 0 && v.lines.every((line) => line.customWork);
  let payments = [] as ReturnType<typeof engine.listPayments>;
  try {
    payments = engine.listPayments(actor).filter((x) => x.quoteId === id);
  } catch {}
  const canArchive =
    own &&
    !q.archived &&
    !q.submission &&
    !q.invoiceId &&
    payments.length === 0;
  const supervisors = engine
    .listActors()
    .filter(
      (a) =>
        a.role === "head" ||
        (a.role === "supervisor" && a.team === q!.team),
    );
  const audit = engine.listAudit(actor, id);
  if (!q.submission && !q.invoiceId && q.draftStep) {
    if (q.draftStep === 1 || q.draftStep === 2)
      return (
        <Navigate
          to={`/quotes/${q.id}/edit?step=${q.draftStep}`}
          replace
        />
      );
    if (q.draftStep === 3)
      return <Navigate to={`/quotes/${q.id}/handoff`} replace />;
    if (q.draftStep === 4)
      return <Navigate to={`/quotes/${q.id}/handoff?step=4`} replace />;
  }
  return (
    <>
      <PageHead
        title={v.customer.name ? `${v.customer.name}的報價` : "報價詳情"}
        actions={
          <>
            <Button onClick={() => nav(quoteListPath(actor.role))}>
              返回列表
            </Button>
            <Button
              disabled={detailPendingCount > 0 || detailOnlyCustom}
              onClick={() =>
                own && !preparation
                  ? setPrepare(true)
                  : nav("/documents/quote/" + id)
              }
            >
              <Printer size={20} />
              {own && !preparation ? "準備列印報價單" : "預覽／列印報價單"}
            </Button>
            {own && !q.archived && !q.invoiceId && !q.submission && (
              <Button onClick={() => nav("/quotes/" + id + "/edit")}>
                <PenLine size={20} />
                修改報價
              </Button>
            )}
            {canArchive && (
              <Button variant="danger" onClick={() => setArchive(true)}>
                <Archive size={20} />
                封存報價
              </Button>
            )}
          </>
        }
      />
      <Progress q={q} e={e} />
      {detailPendingCount > 0 && (
        <p className="inline-warning">
          有 {detailPendingCount} 項自訂工程待工程部報價，未可準備列印或提交。
        </p>
      )}
      {detailPendingCount === 0 && detailOnlyCustom && (
        <p className="inline-warning">
          報價單必須最少有一項工程價目表項目，未可準備列印或提交。
        </p>
      )}
      <div className="detail-layout">
        <div>
          <Section title="工程內容">
            <div className="customer-strip">
              <strong>{v.customer.name || "未填客戶"}</strong>
              <span>{v.customer.phone}</span>
              <span>{v.customer.address || "工程地址待填"}</span>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>工程項目／位置</th>
                    <th>尺寸／數量</th>
                    <th className="numeric">折前金額</th>
                  </tr>
                </thead>
                <tbody>
                  {v.lines.map((l) => {
                    const a = p.lineAmounts.find((a) => a.id === l.id);
                    return (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.itemSnapshot.name}</strong>
                          <small>
                            {l.position}
                            {l.style ? " · " + l.style : ""}
                          </small>
                          {l.productStyle && (
                            <div className="quote-detail-style">
                              <QuoteStyleThumb snapshot={l.productStyle} />
                              <small>
                                {l.productStyle.factoryName} ·{" "}
                                {l.productStyle.seriesName} ·{" "}
                                {l.productStyle.productCode}
                              </small>
                            </div>
                          )}
                        </td>
                        <td>
                          {l.itemSnapshot.measure === "area" && ["清拆", "泥水"].includes(l.itemSnapshot.category)
                            ? `${Number(l.quantity)} 平方呎`
                            : l.itemSnapshot.measure === "area"
                            ? `${l.length} × ${l.width} ${l.dimensionUnit}`
                            : l.itemSnapshot.measure === "length"
                              ? `${l.length} ${l.dimensionUnit}`
                              : l.itemSnapshot.measure === "fixed"
                                ? "1項"
                                : `${l.quantity} ${l.itemSnapshot.unit}`}
                          {(l.itemSnapshot.measure === "area" ||
                            l.itemSnapshot.measure === "length") && (
                            <small>
                              換算{" "}
                              {l.itemSnapshot.measure === "area"
                                ? `${roundDimension(feetNumber(l.length, l.dimensionUnit))} × ${roundDimension(feetNumber(l.width, l.dimensionUnit))}`
                                : roundDimension(
                                    feetNumber(l.length, l.dimensionUnit),
                                  )}{" "}
                              {l.itemSnapshot.unit}
                            </small>
                          )}
                          {a?.minApplied && (
                            <small>
                              按最低 {a.billedQty} {l.itemSnapshot.unit}計費
                            </small>
                          )}
                        </td>
                        <td className="numeric money">
                          {l.pricePending ? (
                            <span className="quote-pending">待報價</span>
                          ) : (
                            money(a?.preDiscount || 0)
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
          {own && !q.archived && (
            <Section
              number="01"
              title="客戶簽署"
              action={
                v.signature && (
                  <Badge strong>
                    <Check size={16} />
                    已確認
                  </Badge>
                )
              }
            >
              {v.signature ? (
                <div className="completed-row">
                  <FileCheck2 size={25} />
                  <div>
                    <strong>客戶已簽版本 {v.index}</strong>
                    <p>
                      {v.signature.date} ·{" "}
                      {
                        engine
                          .listActors()
                          .find((a) => a.id === v.signature?.supervisorId)?.name
                      }
                    </p>
                  </div>
                </div>
              ) : !preparation ? (
                <div className="print-readiness">
                  <Printer size={28} />
                  <div>
                    <strong>先準備正式報價單，才可交客人簽署</strong>
                    <p>確認當日主管後會產生報價號，再開啟紙本預覽。</p>
                  </div>
                  <Button
                    variant="primary"
                    disabled={detailPendingCount > 0 || detailOnlyCustom}
                    onClick={() => setPrepare(true)}
                  >
                    準備列印報價單
                  </Button>
                </div>
              ) : (
                <>
                  <div className="prepared-quote">
                    <span>正式報價號</span>
                    <strong>{preparation.quoteNumber}</strong>
                    <span>列印／簽署日期</span>
                    <strong>{preparation.date}</strong>
                    <span>當日主管</span>
                    <strong>
                      {
                        engine
                          .listActors()
                          .find((a) => a.id === preparation.supervisorId)?.name
                      }
                    </strong>
                  </div>
                  <p className="muted">
                    請列印此版本交客人簽署，回來上載同一份已簽紙本。若日期或主管不同，請重新準備列印。
                  </p>
                  <Field label={`已簽報價文件 · 版本 ${v.index}`} required>
                    <UploadField
                      label="上載已簽文件"
                              attachment={v.signedDocument}
                      onSave={(attachment) =>
                        engine.uploadDocument(actor, id, attachment)
                      }
                      onClear={
                        v.signature
                          ? undefined
                          : () => engine.clearSignedDocument(actor, id)
                      }
                    />
                  </Field>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={confirm}
                      onChange={(e) => setConfirm(e.target.checked)}
                    />
                    我確認客戶已簽署上述正式報價版本
                  </label>
                  <Button
                    variant="primary"
                    onClick={() =>
                      run(
                        () =>
                          engine.recordSignature(actor, id, {
                            date: preparation.date,
                            supervisorId: preparation.supervisorId,
                            confirmed: confirm,
                          }),
                        "指定版本的客戶簽署已確認。",
                      )
                    }
                  >
                    <Check size={20} />
                    確認客戶已簽
                  </Button>
                </>
              )}
            </Section>
          )}
          {own && !q.archived && (
            <Section
              number="02"
              title="客戶付款登記"
              action={
                <Button
                  disabled={!v.signature}
                  title={!v.signature ? "請先確認客戶已簽報價" : undefined}
                  onClick={() => setPayment(true)}
                >
                  <Plus size={20} />
                  登記付款
                </Button>
              }
            >
              {payments.length === 0 ? (
                <p className="section-empty">
                  {v.signature
                    ? "還未登記付款。誠意金或已付首期都在這裏記錄。"
                    : "完成客戶簽署確認後，才可登記誠意金或首期付款。"}
                </p>
              ) : (
                <div className="payment-list">
                  {payments.map((pay) => (
                    <div className="payment-row" key={pay.id}>
                      <Wallet size={23} />
                      <div>
                        <strong>{money(pay.amount)}</strong>
                        <small>
                          {METHOD_NAMES[pay.method]} ·{" "}
                          {pay.custody === "sales" ? "Sales保管" : "公司"} ·{" "}
                          {pay.date}
                        </small>
                      </div>
                      <Badge strong={pay.status === "valid"}>
                        {pay.status === "valid"
                          ? "會計已核"
                          : pay.status === "rejected"
                            ? "待補資料"
                            : "待會計核對"}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          )}
          {own && !q.archived && (
            <Section number="03" title="交Office跟進">
              {q.submission ? (
                <div className="completed-row office-submission-card">
                  <Send size={25} />
                  <div>
                    <strong>已提交Office</strong>
                    <p>{e.nextAction}</p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="checklist">
                    <div className={!!v.signature ? "complete" : ""}>
                      <Check size={19} />
                      指定版本已簽署
                    </div>
                    <div className={e.hasDocument ? "complete" : ""}>
                      <Check size={19} />
                      已上載簽署文件
                    </div>
                    <div className={payments.length ? "complete" : ""}>
                      <Check size={19} />
                      至少一筆付款已登記
                    </div>
                  </div>
                  {e.missing.length > 0 && (
                    <div className="missing-note">
                      <strong>尚未完成</strong>
                      <p>{e.missing.join("、")}</p>
                      {e.missing.some((s) =>
                        /客戶|地址|電話|備註|附件|位置|尺|數量/.test(s),
                      ) && (
                        <Button onClick={() => nav("/quotes/" + id + "/edit")}>
                          補齊報價資料
                        </Button>
                      )}
                    </div>
                  )}
                  <Button
                    variant="primary"
                    className="office-submit-button"
                    disabled={e.missing.length > 0}
                    title={
                      e.missing.length > 0
                        ? "請先完成上方提示的成交步驟"
                        : undefined
                    }
                    onClick={() =>
                      run(
                        () => engine.submitOffice(actor, id),
                        "已交Office；開單、會計及CS將按同一來源跟進。",
                      )
                    }
                  >
                    <Send size={20} />
                    提交Office
                  </Button>
                </>
              )}
            </Section>
          )}
          {audit.length > 0 && (
            <Section title="處理紀錄">
              <div className="audit-list">
                {audit
                  .slice()
                  .reverse()
                  .slice(0, 7)
                  .map((a) => (
                    <div key={a.id}>
                      <span className="audit-dot" />
                      <div>
                        <strong>{a.action}</strong>
                        <p>{a.detail}</p>
                        <small>
                          {
                            engine.listActors().find((x) => x.id === a.actorId)
                              ?.name
                          }{" "}
                          · {a.at.slice(0, 16).replace("T", " ")}
                        </small>
                      </div>
                    </div>
                  ))}
              </div>
            </Section>
          )}
        </div>
        <aside className="quote-summary">
          <h2>成交摘要</h2>
          <div className="summary-row">
            <span>工程小計</span>
            <strong>{money(p.subtotal)}</strong>
          </div>
          <div className="summary-row">
            <span>全單折扣</span>
            <strong>
              {discountLabel(v.discount, v.discountMode, v.discountValue)}
            </strong>
          </div>
          <div className="summary-total">
            <span>成交金額</span>
            <strong>{money(p.total)}</strong>
          </div>
          <div className="summary-order-block">
            <span className="summary-order-label">訂單分類</span>
            <div className="order-category-chips">
              {(Object.keys(INVOICE_CATEGORY_NAMES) as InvoiceCategory[]).map(
                (category) => {
                  const active = (q.orderCategories ?? []).includes(category);
                  return (
                    <button
                      type="button"
                      key={category}
                      className={active ? "selected" : ""}
                      disabled={!canEditOrderMeta}
                      onClick={() => {
                        const current = q.orderCategories ?? [];
                        const next = active
                          ? current.filter((item) => item !== category)
                          : [...current, category];
                        run(
                          () =>
                            engine.updateQuoteOrderMeta(actor, q.id, {
                              orderCategories: next,
                            }),
                          "訂單分類已更新。",
                        );
                      }}
                    >
                      {INVOICE_CATEGORY_NAMES[category]}
                    </button>
                  );
                },
              )}
            </div>
          </div>
          <div className="summary-order-block">
            <span className="summary-order-label">是否加單？</span>
            <div className="additional-order-options">
              <button
                type="button"
                className={!additionalOrder ? "selected" : ""}
                disabled={!canEditOrderMeta}
                onClick={() => {
                  setAdditionalOrder(false);
                  setParentQuoteId("");
                  run(
                    () =>
                      engine.updateQuoteOrderMeta(actor, q.id, {
                        isAdditionalOrder: false,
                      }),
                    "已設為非加單。",
                  );
                }}
              >
                不是
              </button>
              <button
                type="button"
                className={additionalOrder ? "selected" : ""}
                disabled={!canEditOrderMeta}
                onClick={() => {
                  setAdditionalOrder(true);
                  if (!sameCustomerPrevious) return;
                  setParentQuoteId(sameCustomerPrevious.id);
                  run(
                    () =>
                      engine.updateQuoteOrderMeta(actor, q.id, {
                        isAdditionalOrder: true,
                        parentQuoteId: sameCustomerPrevious.id,
                      }),
                    `已自動配對同客戶舊報價 ${sameCustomerPrevious.number}。`,
                  );
                }}
              >
                是
              </button>
            </div>
            {additionalOrder && (
              <select
                aria-label="原本報價單"
                value={parentQuoteId}
                disabled={!canEditOrderMeta}
                onChange={(event) => {
                  const value = event.target.value;
                  setParentQuoteId(value);
                  if (!value) return;
                  run(
                    () =>
                      engine.updateQuoteOrderMeta(actor, q.id, {
                        isAdditionalOrder: true,
                        parentQuoteId: value,
                      }),
                    "加單資料已更新。",
                  );
                }}
              >
                <option value="">選擇自己之前的報價單</option>
                {ownPreviousQuotes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.number} · {currentVersion(item).customer.name} ·{" "}
                    {item.createdAt.slice(0, 10)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {q.invoiceId && (
            <Button
              className="full-width"
              onClick={() => nav("/documents/invoice/" + q!.invoiceId)}
            >
              查看Invoice <ArrowRight size={20} />
            </Button>
          )}
        </aside>
      </div>
      {prepare && (
        <Dialog title="準備列印正式報價單" onClose={() => setPrepare(false)}>
          <p>
            這一步會以當日主管及Sales代號生成正式報價號；完成後開啟列印預覽。這不是Invoice，亦未提交Office。
          </p>
          <div className="form-grid two">
            <Field label="列印／簽署日期" required>
              <input
                type="date"
                max={DEMO_TODAY}
                value={printDate}
                onChange={(e) => setPrintDate(e.target.value)}
              />
            </Field>
            <Field label="當日主管" required>
              <select
                value={printSupervisor}
                onChange={(e) => setPrintSupervisor(e.target.value)}
              >
                <option value="">選擇當日主管</option>
                {supervisors.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="dialog-actions">
            <Button onClick={() => setPrepare(false)}>取消</Button>
            <Button
              variant="primary"
              onClick={() => {
                const ready = run(
                  () =>
                    engine.prepareQuoteForPrint(actor, id, {
                      date: printDate,
                      supervisorId: printSupervisor,
                    }),
                  "已鎖定正式報價號，現在可列印交客人簽署。",
                );
                if (ready) {
                  setPrepare(false);
                  nav("/documents/quote/" + id);
                }
              }}
            >
              <Printer size={20} />
              確認並開啟報價單
            </Button>
          </div>
        </Dialog>
      )}
      {archive && (
        <Dialog title="封存這張報價？" onClose={() => setArchive(false)}>
          <p className="dialog-intro">
            封存後會移入「封存」列表，不能再修改、簽署、登記付款、提交Office或開Invoice。
          </p>
          <Field label="封存原因" required>
            <select
              value={archiveReason}
              onChange={(event) => setArchiveReason(event.target.value)}
            >
              <option value="customer_rejected">客戶拒絕報價</option>
              <option value="no_follow_up">客戶暫不跟進</option>
              <option value="duplicate">重複／錯誤草稿</option>
              <option value="other">其他</option>
            </select>
          </Field>
          <Field label="補充說明（選填）">
            <textarea
              value={archiveNote}
              onChange={(event) => setArchiveNote(event.target.value)}
              placeholder="例如客戶決定延後裝修"
            />
          </Field>
          <div className="dialog-actions">
            <Button onClick={() => setArchive(false)}>取消</Button>
            <Button
              variant="danger"
              onClick={() => {
                const archived = run(() => {
                  engine.archiveQuote(actor, id, {
                    reason: archiveReason as
                      | "customer_rejected"
                      | "no_follow_up"
                      | "duplicate"
                      | "other",
                    note: archiveNote,
                  });
                  return true;
                }, "報價已封存，不會再出現在日常待辦。");
                if (archived) {
                  setArchive(false);
                  nav("/quotes?tab=archived");
                }
              }}
            >
              <Archive size={20} />
              確認封存
            </Button>
          </div>
        </Dialog>
      )}
      {payment && (
        <PaymentDialog quoteId={id} onClose={() => setPayment(false)} />
      )}
    </>
  );
}
