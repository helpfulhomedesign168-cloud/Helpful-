export type Role =
  | "sales"
  | "supervisor"
  | "head"
  | "finance"
  | "clerk"
  | "invoice_clerk"
  | "cs"
  | "group_buy_cs"
  | "cs_supervisor"
  | "finance_supervisor"
  | "admin"
  | "admin_staff";
export type Team = "A" | "B";
export interface Actor {
  id: string;
  name: string;
  code: string;
  role: Role;
  team?: Team;
  grants: string[];
  /** 停用後不可登入／不可再被指派，但保留歷史單據引用。 */
  active?: boolean;
  surname?: string;
  salutation?: string;
  phone?: string;
  companyPhone?: string;
  email?: string;
  address?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  bio?: string;
  avatar?: Attachment;
  username?: string;
  password?: string;
}
export interface Attachment {
  id: string;
  name: string;
  mime?: string;
  size?: number;
  createdAt?: string;
  /** Remote signed URL for live product-style images. */
  url?: string;
}
export interface Customer {
  id?: string;
  name: string;
  phone: string;
  whatsapp: string;
  contactName?: string;
  contactPhone?: string;
  email: string;
  idName: string;
  idNumber: string;
  source: string;
  isElderly: "" | "yes" | "no";
  notes: string;
  emergencyName: string;
  emergencyPhone: string;
  district: string;
  street: string;
  estate: string;
  block: string;
  floor: string;
  unit: string;
  address: string;
  ownerName: string;
  managementPhone: string;
  parking: string;
  precautions: string;
  attachment?: Attachment;
}
/** 將樓層／單位加上「樓」「室」，避免完整地址只顯示 22 08。 */
export function composeCustomerAddress(
  customer: Pick<
    Customer,
    "district" | "street" | "estate" | "block" | "floor" | "unit"
  >,
): string {
  const part = (value?: string) => (value ?? "").trim();
  const blockValue = part(customer.block);
  const block =
    blockValue && !/[座]$/.test(blockValue) ? `${blockValue}座` : blockValue;
  const floorValue = part(customer.floor);
  const unitValue = part(customer.unit);
  const floor =
    floorValue &&
    !/[樓層]$/.test(floorValue) &&
    !/^(地下|G\/F|GF)$/i.test(floorValue)
      ? `${floorValue}樓`
      : floorValue;
  const unit =
    unitValue && !/室$/.test(unitValue) ? `${unitValue}室` : unitValue;
  return [
    part(customer.district),
    part(customer.street),
    part(customer.estate),
    block,
    floor,
    unit,
  ]
    .filter(Boolean)
    .join(" ");
}
export interface CustomerProfile {
  id: string;
  ownerId: string;
  team: Team;
  customer: Customer;
  createdAt: string;
  updatedAt: string;
}
export interface ServiceItem {
  id: string;
  code: string;
  name: string;
  category: string;
  /** 工程範圍，例如廚房／全屋；可留空。 */
  scope?: string;
  /** 顯示於工程名稱下方的工程詳細。 */
  details?: string;
  /** 套餐項目（套餐分類專用，手動輸入）。 */
  packageItems?: string;
  /** 可選的連貫工程（引用同一個價目表的項目）。 */
  linkedServiceIds?: string[];
  /** 必須先加入其中任一項目，才可以選此項；用於「需要連廚櫃一齊做」等條件。 */
  requiresAnyServiceIds?: string[];
  /** 顯示給用戶的 prerequisite 名稱。 */
  requiresLabel?: string;
  unit: string;
  price: number;
  measure: "area" | "length" | "quantity" | "fixed";
  minQty: number;
  minAmount: number;
  increment: number;
  minScope: "line" | "service";
  execution: "contractor" | "self" | "service";
  costMode: "ratio" | "fixed" | "self";
  fixedCost?: number;
  materialCost?: number;
  labourCost?: number;
  costBasis?: "unit" | "line";
  /** 這項工程是否需要 Sales 選擇產品款式。預設 true（舊資料兼容）。 */
  needsProductStyle?: boolean;
  options: string[];
  allowPending: boolean;
  notes: string;
  published: boolean;
  /** 舊 demo 目錄保留作歷史引用，但不再顯示於新價目／新報價。 */
  archived?: boolean;
}
export interface ProductStyleSnapshot {
  supplierId: string;
  factoryName: string;
  seriesId: string;
  seriesName: string;
  imageId: string;
  productCode: string;
  attachment: Attachment;
}

export interface QuoteLine {
  id: string;
  itemId: string;
  itemSnapshot: ServiceItem;
  position: string;
  length: number;
  width: number;
  height?: number;
  dimensionUnit: "呎" | "寸";
  quantity: number;
  style: string;
  notes: string;
  attachment?: Attachment;
  /** 客人已選的產品款式snapshot；價錢不由此欄計算。 */
  productStyle?: ProductStyleSnapshot;
  /** 直接開單或手動加入，不是價目表項目。 */
  manual?: boolean;
  /** 自訂工程尚待工程部報價；未可計入正式成交或列印。 */
  pricePending?: boolean;
  /** 由 Sales 加入的自訂工程，不是價目表項目。 */
  customWork?: boolean;
  customRequestId?: string;
  customRequestStatus?: "pending" | "answered";
  /** 逐項手動成交價（cents）；只限 invoice_clerk/admin。 */
  manualAmountCents?: number;
  manualReason?: string;
  insuranceAuto?: boolean;
  showReasonOnInvoice?: boolean;
  autoCreateService?: boolean;
}
export interface Signature {
  date: string;
  supervisorId: string;
  actorId: string;
  createdAt: string;
}
export type DiscountMode = "none" | "rate" | "amount";
export interface QuotePrintPreparation {
  date: string;
  supervisorId: string;
  actorId: string;
  quoteNumber: string;
  createdAt: string;
  legacy?: boolean;
}
export interface QuoteVersion {
  id: string;
  index: number;
  customer: Customer;
  lines: QuoteLine[];
  discount: number;
  discountMode?: DiscountMode;
  discountValue?: number;
  createdAt: string;
  reason?: string;
  signedDocument?: Attachment;
  signature?: Signature;
  printPreparation?: QuotePrintPreparation;
  signedDocumentQuoteNumber?: string;
  calculation?: FrozenCalculation;
}
export interface Submission {
  id: string;
  versionId: string;
  actorId: string;
  createdAt: string;
}
export type ArchiveReason =
  | "customer_rejected"
  | "no_follow_up"
  | "duplicate"
  | "other";
export interface QuoteArchive {
  reason: ArchiveReason;
  note: string;
  actorId: string;
  archivedAt: string;
}
export interface Quote {
  id: string;
  number: string;
  ownerId: string;
  team: Team;
  versions: QuoteVersion[];
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  archive?: QuoteArchive;
  submission?: Submission;
  /** 開單員在正式開Invoice前確認；Invoice建立後以Invoice快照為準。 */
  officeCategory?: InvoiceCategory;
  /** Sales的多選訂單分類；不影響開單員的單一收款分類。 */
  orderCategories?: InvoiceCategory[];
  /** Sales標記此報價是否加單，並可指向自己之前的報價。 */
  isAdditionalOrder?: boolean;
  parentQuoteId?: string;
  /** 8萬資助批核結果；未填代表仍待政府批核。 */
  grantApplicationNumber?: string;
  grantApprovedAmount?: number;
  grantApprovedAt?: string;
  /** 更改訂單後，目前版本需要重新列印及簽署。 */
  orderRevision?: boolean;
  /** 由直接開單員建立，沒有報價／Office submission。 */
  directInvoice?: boolean;
  /** 首次簽署的佣金歸屬；改單／重簽都不可覆寫。 */
  commissionAttribution?: {
    signedDate: string;
    supervisorId: string;
    salesId: string;
    versionId: string;
    quoteNumber: string;
    total: number;
    discount: number;
  };
  orderChangedByClerk?: boolean;
  resignNotifiedAt?: string;
  /** 草稿最後停留的 wizard step；1-3 在草稿列表，4 在待提交列表。 */
  draftStep?: 1 | 2 | 3 | 4;
  /** 開單員完整更正次數；顯示為 (V1)、(V2)… */
  clerkCorrectionCount?: number;
  invoiceId?: string;
}
export interface Payment {
  id: string;
  quoteId: string;
  versionId: string;
  /** 開Invoice後的期款必須指向唯一Invoice；Sales交Office前付款可暫未綁定。 */
  invoiceId?: string;
  amount: number;
  method: "cash" | "fps" | "transfer" | "cheque" | "na";
  date: string;
  custody: "sales" | "company";
  reference: string;
  notes: string;
  proof?: Attachment;
  status: "pending" | "valid" | "rejected";
  validatedBy?: string;
  validDate?: string;
  cleared?: boolean;
  /** 第一期可由Sales於Invoice前登記；後續期款由開單員按此期數登記。 */
  installment?: number;
  createdAt: string;
  actorId: string;
}
export type InvoiceCategory = "group-buy" | "grant-80k" | "self-pay";
export const INVOICE_CATEGORY_NAMES: Record<InvoiceCategory, string> = {
  "group-buy": "團購",
  "grant-80k": "8萬資助",
  "self-pay": "自費",
};
export interface InvoiceInstallment {
  installment: number;
  label: string;
  percentage: number;
  amount: number;
  cumulativeAmount: number;
}
export interface Invoice {
  id: string;
  number: string;
  quoteId: string;
  versionId: string;
  customer: Customer;
  lines: QuoteLine[];
  discount: number;
  discountMode?: DiscountMode;
  discountValue?: number;
  netTotal: number;
  createdAt: string;
  invoiceDate?: string;
  handwrittenNumber?: string | null;
  actorId: string;
  supervisorId: string;
  category?: InvoiceCategory;
  /** 直接開單可同時選多個單種；category 仍為付款計劃的 effective 分類。 */
  categories?: InvoiceCategory[];
  /** 分類當刻的期數與金額快照，不會因日後付款政策改寫。 */
  paymentPlan?: InvoiceInstallment[];
  calculation?: FrozenCalculation;
  /** 已退單的 Invoice 保留歷史，但不計入Dashboard營業額。 */
  voided?: boolean;
  voidedAt?: string;
  voidReason?: string;
}
export interface Receipt {
  id: string;
  number: string;
  invoiceId: string;
  quoteId: string;
  installment: number;
  paymentId?: string;
  installmentLabel?: string;
  percentage?: number;
  amount: number;
  paymentIds: string[];
  issuedAt: string;
  actorId: string;
}
export const SUPPLIER_CATEGORIES = [
  "生態板傢俬",
  "木門",
  "PD門",
  "鋁窗",
  "鋁材",
  "戶外板",
  "太陽能",
  "浴屏",
  "座廁",
  "潔具",
  "玻璃",
  "石英石",
  "雲石",
] as const;

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  contact: string;
  contact2?: string;
  phone2?: string;
  address?: string;
  catalogueName?: string;
  /** 公司Logo，顯示於供應商列表名稱前。 */
  logo?: Attachment;
  categories: string[];
  /** 列表顯示的「主理供應」；新供應商由categories派生。 */
  supply?: string;
  /** 產品款式module下一步會用此flag建立供應商款式。 */
  hasProductStyles: boolean;
  active: boolean;
  createdAt: string;
}

export interface ProductStyleSupplier {
  id: string;
  name: string;
  categories: string[];
}

export interface MunicipalOrderLine {
  id: string;
  sourceLineId?: string;
  name: string;
  description: string;
  position?: string;
  measure?: "area" | "length" | "quantity" | "fixed";
  length?: number;
  width?: number;
  dimensionUnit?: "呎" | "寸";
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
  productStyleText?: string;
}
export interface MunicipalOrder {
  id: string;
  number: string;
  quoteId: string;
  invoiceId: string;
  principalOrderId: string;
  principalOrderNumber: string;
  customer: Customer;
  lines: MunicipalOrderLine[];
  createdAt: string;
  updatedAt?: string;
  actorId: string;
}

export interface ProductStyleImage {
  id: string;
  attachment: Attachment;
  productCode: string;
  createdAt: string;
}
export interface ProductStyleSeries {
  id: string;
  supplierId: string;
  name: string;
  images: ProductStyleImage[];
  createdAt: string;
  updatedAt?: string;
}

export type ResourceKind = "foreman" | "worker";
export type ResourceFeeMode = "project60" | "daily" | "fixed";
export interface Resource {
  id: string;
  name: string;
  phone: string;
  type: "contractor" | "staff" | "service";
  trades: string[];
  active: boolean;
  /** 工程判頭／師傅；現有 assignment-only demo resources 可沒有。 */
  kind?: ResourceKind;
  /** 顯示用職稱，例如「工程判頭」「油漆師傅」。 */
  specialty?: string;
  /** 新增表單的主項工程。 */
  mainWork?: string;
  /** 列表顯示的工程範圍。 */
  scope?: string;
  details?: string;
  feeMode?: ResourceFeeMode;
  feeAmount?: number;
  createdAt?: string;
}
export interface Assignment {
  id: string;
  workOrderId: string;
  resourceId: string;
  lineIds: string[];
  date: string;
  /** 開工／完工日期；舊資料沒有時以 date 作單日安排。 */
  endDate: string;
  time: string;
  notes: string;
  /** CS可覆寫師傅收費；未填時沿用師傅收費公式。 */
  fee?: number;
  materialDeductionItem?: string;
  materialDeductionAmount?: number;
  actorId: string;
  createdAt: string;
}
export type ExtraWorkKind =
  | "measure"
  | "delivery"
  | "transport"
  | "fabrication";
export const EXTRA_WORK_LABELS: Record<ExtraWorkKind, string> = {
  measure: "度尺",
  delivery: "送貨",
  transport: "搬運",
  fabrication: "造貨",
};
export interface ExtraWork {
  id: string;
  workOrderId: string;
  kind: ExtraWorkKind;
  resourceId: string;
  startDate: string;
  endDate: string;
  time: string;
  notes: string;
  /** 額外工程由CS自由輸入；0代表不收費。 */
  price?: number;
  /** 造貨專用：供應商及其分類。 */
  supplierId?: string;
  category?: string;
  actorId: string;
  createdAt: string;
  updatedAt?: string;
}
export interface WorkOrder {
  id: string;
  number: string;
  quoteId: string;
  invoiceId: string;
  groupId: string;
  versionId: string;
  customer: Customer;
  lines: QuoteLine[];
  createdAt: string;
  startDate: string;
  endDate: string;
  status: "pending" | "arranged" | "completed";
  /** 累計有效收款達指定門檻（自費30%、其他50%）後才發給CS；未達標只供開單員查閱。 */
  csReleasedAt?: string;
  /** CS主管指派的跟進同事；與判頭／師傅Assignment分開。 */
  csOwnerId?: string;
  /** 整張工程共用的現場環境圖片；換師傅仍保留。 */
  sitePhotos?: Attachment[];
  dateChanges: {
    start: string;
    end: string;
    reason?: string;
    actorId: string;
    at: string;
  }[];
}
export interface AuditEvent {
  id: string;
  quoteId?: string;
  workOrderId?: string;
  actorId: string;
  action: string;
  detail: string;
  at: string;
}
export type CustomWorkRequestStatus = "pending" | "answered";
export interface CustomWorkRequest {
  id: string;
  quoteId: string;
  lineId: string;
  quoteNumber: string;
  customerName: string;
  salesId: string;
  salesName: string;
  description: string;
  quantity: number;
  unit: string;
  requestedBy: string;
  requestedAt: string;
  status: CustomWorkRequestStatus;
  price?: number;
  answeredBy?: string;
  answeredAt?: string;
  notes?: string;
  catalogServiceId?: string;
}
export interface CustomWorkRequestView extends CustomWorkRequest {
  quoteStatus: string;
}
export type CancellationCaseStatus =
  | "pending"
  | "awaiting_credit_note"
  | "awaiting_transfer"
  | "completed";

export interface CommissionReversal {
  actorId: string;
  actorName: string;
  amount: number;
}

export interface CancellationCase {
  id: string;
  invoiceId: string;
  quoteId: string;
  invoiceNumber: string;
  customerName: string;
  salesId: string;
  salesName: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  status: CancellationCaseStatus;
  updatedAt?: string;
  refundAmount?: number;
  deductions?: number;
  refundReason?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  creditNote?: Attachment;
  signedCreditNote?: Attachment;
  transferProof?: Attachment;
  transferReference?: string;
  completedAt?: string;
  completedBy?: string;
  commissionReversals: CommissionReversal[];
}

export interface CancellationCaseView extends CancellationCase {
  paid: number;
  threshold: number;
  canRefund: boolean;
}

export interface Notification {
  id: string;
  actorId: string;
  quoteId: string;
  invoiceId?: string;
  customRequestId?: string;
  cancellationCaseId?: string;
  message: string;
  read: boolean;
  createdAt: string;
}
export const DEFAULT_SERVICE_CATEGORIES = [
  "打拆",
  "水喉",
  "電力",
  "泥水",
  "油漆",
  "傢俬",
  "裝門",
  "鋁窗",
  "防滑",
  "其他",
] as const;
export interface AppState {
  schema: 1;
  actors: Actor[];
  customers: CustomerProfile[];
  services: ServiceItem[];
  serviceCategories: string[];
  /** Demo catalog/order refresh version; used once for migration. */
  demoEngineeringVersion?: number;
  quotes: Quote[];
  payments: Payment[];
  invoices: Invoice[];
  receipts: Receipt[];
  orders: WorkOrder[];
  assignments: Assignment[];
  extraWorks: ExtraWork[];
  resources: Resource[];
  suppliers: Supplier[];
  productStyles: ProductStyleSeries[];
  municipalOrders: MunicipalOrder[];
  salesShifts: SalesShift[];
  salesMonthlyTeams: SalesMonthlyTeam[];
  salesTeamLocations: SalesTeamLocation[];
  salesRosterTeams: SalesRosterTeam[];
  salesRosterMembers: SalesRosterMember[];
  salesMeetingDays: SalesMeetingDay[];
  audits: AuditEvent[];
  notifications: Notification[];
  customWorkRequests: CustomWorkRequest[];
  cancellationCases: CancellationCase[];
  monthlySequences: Record<string, number>;
  quoteSequences: Record<string, number>;
  receiptSequences: Record<string, number>;
  workOrderSequences: Record<string, number>;
}
export interface LineAmount {
  id: string;
  rawQty: number;
  billedQty: number;
  preDiscount: number;
  amount: number;
  minApplied: boolean;
}
export interface Pricing {
  subtotal: number;
  total: number;
  firstDue: number;
  lineAmounts: LineAmount[];
  cost?: number;
  coverage?: number;
  commission?: number;
  blocked: boolean;
  costIncomplete: boolean;
}
export interface FrozenCalculation extends Pricing {
  engineVersion: string;
}
export type Stage =
  | "draft"
  | "awaiting_signature"
  | "awaiting_payment"
  | "ready_submit"
  | "pending_finance"
  | "needs_balance"
  | "ready_invoice"
  | "issued"
  | "archived";
export interface Eligibility {
  stage: Stage;
  label: string;
  nextAction: string;
  canSubmit: boolean;
  canIssue: boolean;
  officeCategory?: InvoiceCategory;
  missing: string[];
  firstDue: number;
  validPaid: number;
  pendingPaid: number;
  balance: number;
  hasSignature: boolean;
  hasDocument: boolean;
  hasSubmission: boolean;
  hasInvoice: boolean;
}
export interface HandoffRow {
  quoteId: string;
  number: string;
  quoteNumber: string;
  workOrderNumber: string;
  invoiceNumber: string;
  releasedAt: string;
  customerName: string;
  phone: string;
  category?: InvoiceCategory;
  categories: InvoiceCategory[];
  csOwnerId?: string;
  csOwnerName?: string;
  district: string;
  address: string;
  salesId: string;
  salesName: string;
  stage: Stage;
  label: string;
  nextAction: string;
  firstDue: number;
  validPaid: number;
  pendingPaid: number;
  balance: number;
  invoiceId?: string;
  workOrderId?: string;
  items: { name: string; position: string; quantity: number; style: string }[];
}
export interface InstallmentPlanRow {
  installment: number;
  label: string;
  percentage: number;
  amount: number;
  cumulativeAmount: number;
  received: number;
  pending: number;
  status:
    | "locked"
    | "awaiting_payment"
    | "under_review"
    | "ready_receipt"
    | "receipted";
  receiptIds: string[];
  paymentIds: string[];
}
export interface InvoicePaymentStatus {
  invoiceId: string;
  quoteId: string;
  category: InvoiceCategory;
  total: number;
  validPaid: number;
  pendingPaid: number;
  percentPaid: number;
  openingDue: number;
  csReleaseDue: number;
  releasedToCS: boolean;
  completed: boolean;
  installments: InstallmentPlanRow[];
}
export interface PerformanceEntry {
  quoteId: string;
  number: string;
  customerName: string;
  total: number;
  rate: number;
  commission: number;
  date: string;
}
export interface Performance {
  sales: number;
  commission: number;
  bonus: number;
  nextTarget?: number;
  nextBonus?: number;
  entries: PerformanceEntry[];
  /** 管理Bonus／個人Bonus所用的同一場合資格來源。 */
  bonusEntries?: PerformanceEntry[];
}
export interface AccountingDashboardJob {
  invoiceId: string;
  invoiceNumber: string;
  orderNumber?: string;
  customerName: string;
  salesName: string;
  salesId: string;
  category: string;
  createdAt: string;
  revenue: number;
  collected: number;
  outstanding: number;
  expenses: number;
  grossProfit: number;
  margin: number;
  completed: boolean;
  voided: boolean;
}
export type AccountingTrendPeriod = "year" | "month" | "week";
export interface AccountingTrendPoint {
  label: string;
  revenue: number;
  expenses: number;
  grossProfit: number;
}
export interface AccountingDashboardSales {
  actorId: string;
  name: string;
  role: string;
  jobCount: number;
  revenue: number;
  commission: number;
}
export interface AccountingDashboardMonth {
  month: string;
  turnover: number;
  expenses: number;
  grossProfit: number;
}
export interface AccountingDashboard {
  month: string;
  turnover: number;
  collected: number;
  outstanding: number;
  expenses: number;
  grossProfit: number;
  commissions: number;
  netProfit: number;
  jobCount: number;
  completedJobs: number;
  jobs: AccountingDashboardJob[];
  sales: AccountingDashboardSales[];
  months: AccountingDashboardMonth[];
  myobNote: string;
}
export interface TeamMemberPerformance {
  actorId: string;
  name: string;
  code: string;
  team: "A" | "B";
  quoteCount: number;
  sales: number;
  commission: number;
}
export interface TeamPerformance {
  scopeLabel: string;
  members: TeamMemberPerformance[];
  sales: number;
  commission: number;
}
export type SalesAssignment = string;
export const SALES_OFF_CODE = "OFF";
export const SALES_PH_CODE = "PH";
export type SalesWorkShift = "early" | "normal";
export const SALES_WORK_SHIFT_NAMES: Record<SalesWorkShift, string> = {
  early: "早更 9-6",
  normal: "日常 10-7",
};
export interface SalesShift {
  id: string;
  actorId: string;
  date: string;
  assignment: SalesAssignment;
  workShift?: SalesWorkShift;
  updatedBy: string;
  updatedAt: string;
}
export interface SalesMonthlyTeam {
  id: string;
  actorId: string;
  month: string;
  team: string;
  updatedBy: string;
  updatedAt: string;
}
export interface SalesTeamLocation {
  id: string;
  month: string;
  team: string;
  startDate: string;
  endDate: string;
  location: string;
  updatedBy: string;
  updatedAt: string;
}
export interface SalesRosterTeam {
  id: string;
  month: string;
  code: string;
  colorIndex: number;
  order: number;
  createdBy: string;
  createdAt: string;
  deleted?: boolean;
}
export interface SalesRosterMember {
  id: string;
  month: string;
  name: string;
  kind: "supervisor" | "sales";
  team: string;
  sourceActorId?: string;
  createdBy: string;
  createdAt: string;
}
export interface SalesScheduleMember {
  id: string;
  name: string;
  kind: "supervisor" | "sales";
  team: string;
  homeTeam?: string;
  sourceActorId?: string;
}
export interface SalesScheduleTeam {
  code: string;
  colorIndex: number;
  order: number;
}
export interface SalesScheduleData {
  members: SalesScheduleMember[];
  teams: SalesScheduleTeam[];
  shifts: SalesShift[];
  locations: SalesTeamLocation[];
  meetingDays: string[];
}
export interface SalesMeetingDay {
  id: string;
  month: string;
  date: string;
  createdBy: string;
  createdAt: string;
}
export interface DraftInput {
  customer: Customer;
  lines: QuoteLine[];
  discount: number;
  discountMode?: DiscountMode;
  discountValue?: number;
  reason?: string;
  draftStep?: 1 | 2 | 3 | 4;
  changeOrder?: boolean;
}
export interface PaymentInput {
  amount: number;
  method: Payment["method"];
  date: string;
  custody: Payment["custody"];
  reference?: string;
  notes?: string;
  proof?: Attachment;
}
export interface InstallmentPaymentInput extends PaymentInput {
  /** 非現金款項必須明確核實；支票則代表已兌現。 */
  cleared: boolean;
}
export interface AssignmentInput {
  resourceId: string;
  lineIds: string[];
  date: string;
  endDate?: string;
  time: string;
  notes: string;
  fee?: number;
  materialDeductionItem?: string;
  materialDeductionAmount?: number;
}
export interface DirectInvoiceItemInput {
  name: string;
  quantity: number;
  unit: string;
  amount: number;
}
export interface DirectInvoiceInput {
  customer: Customer;
  items: DirectInvoiceItemInput[];
  category: InvoiceCategory;
  discount?: number;
  salesId?: string;
  supervisorId?: string;
  date?: string;
}
export interface ExtraWorkInput {
  id?: string;
  kind: ExtraWorkKind;
  resourceId: string;
  startDate: string;
  endDate: string;
  time: string;
  notes: string;
  price?: number;
  supplierId?: string;
  category?: string;
}
export const EMPTY_CUSTOMER: Customer = {
  name: "",
  phone: "",
  whatsapp: "",
  contactName: "",
  contactPhone: "",
  email: "",
  idName: "",
  idNumber: "",
  source: "",
  isElderly: "",
  notes: "",
  emergencyName: "",
  emergencyPhone: "",
  district: "",
  street: "",
  estate: "",
  block: "",
  floor: "",
  unit: "",
  address: "",
  ownerName: "",
  managementPhone: "",
  parking: "",
  precautions: "",
};
export const ROLE_NAMES: Record<Role, string> = {
  sales: "Sales",
  supervisor: "Sales主管",
  head: "Sales阿頭",
  finance: "會計",
  finance_supervisor: "會計主管",
  clerk: "開單員",
  invoice_clerk: "公司命脈",
  cs: "工程CS",
  group_buy_cs: "團購CS",
  cs_supervisor: "CS主管",
  admin: "Super Admin",
  admin_staff: "Admin",
};
export const METHOD_NAMES: Record<Payment["method"], string> = {
  cash: "現金",
  fps: "轉數快 FPS",
  transfer: "銀行轉帳",
  cheque: "支票",
  na: "NA",
};
export const DEMO_TODAY = "2026-10-22";
export const currentVersion = (q: Quote): QuoteVersion =>
  q.versions[q.versions.length - 1];
export function discountLabel(
  discount: number,
  mode: DiscountMode = discount === 1 ? "none" : "rate",
  value?: number,
): string {
  if (mode === "none" || discount === 1) return "原價";
  if (mode === "amount") return `扣減 ${money(value ?? 0)}`;
  return `${Number((value ?? discount * 100).toFixed(2))}折`;
}
export const money = (amount: number) =>
  new Intl.NumberFormat("en-HK", {
    style: "currency",
    currency: "HKD",
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(amount);
