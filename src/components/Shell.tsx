import React, { useEffect, useState } from "react";
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  Bell,
  Plus,
  Files,
  FileText,
  Users,
  Receipt,
  Hammer,
  ArrowRightLeft,
  SlidersHorizontal,
  Settings,
  Activity,
  ChartNoAxesCombined,
  CalendarDays,
  Menu,
  ChevronDown,
  ArrowUpRight,
  LogOut,
  HardHat,
  Truck,
  UserCog,
  Palette,
  Tags,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { ROLE_NAMES } from "../domain/types";
import { notificationTarget } from "../notificationTarget";
import { isRoleVisible } from "../features";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Button, Dialog, Notice } from "./ui";

type LiveNotification = {
  id: string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  read: boolean;
  createdAt: string;
};

const NAV_ICON: Record<string, string> = {
  用戶管理: "nav-users",
  工程單: "nav-orders",
  工程管理: "nav-engineering",
  工程師傅: "nav-contractors",
  供應商: "nav-suppliers",
  市建單: "nav-municipal",
  營業單: "nav-business",
  退款: "nav-refund",
  客戶: "nav-customers",
  產品款式: "nav-product-styles",
  工程價目: "nav-services",
  自訂工程請示: "nav-requests",
  報價請示: "nav-requests",
  報價管理: "nav-requests",
  報價查閱: "nav-business",
   提交報價: "nav-orders",
};
export const roleHome = (role: string) =>
  role === "finance"
    ? "/finance"
    : role === "finance_supervisor"
      ? "/accounting-dashboard"
      : role === "invoice_clerk"
      ? "/quotes/new?direct=1"
      : role === "clerk"
        ? "/submissions"
      : role === "cs" || role === "group_buy_cs" || role === "cs_supervisor"
        ? "/handoff"
        : role === "admin" || role === "admin_staff"
          ? "/services"
          : "/quotes";
export function Shell() {
  const {
    actor,
    engine,
    setActor,
    run,
    quoteDraftGuard,
    setQuoteDraftGuard,
  } = useApp();
  const nav = useNavigate();
  const location = useLocation();
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const { live, user: authUser, accessToken, logout } = useAuth();
  const [liveNotices, setLiveNotices] = useState<LiveNotification[]>([]);
  const [roles, setRoles] = useState(false);

  useEffect(() => {
    if (!live || !accessToken) return;
    apiRequest<LiveNotification[]>("/notifications", accessToken)
      .then(setLiveNotices)
      .catch(() => setLiveNotices([]));
  }, [live, accessToken]);
  const [notifications, setNotifications] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [tools, setTools] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const currentAsset = document.querySelector('script[type="module"][src]')?.getAttribute("src");
    if (!currentAsset) return;
    let lastCheck = 0;
    let cancelled = false;
    async function checkForUpdate() {
      if (cancelled || Date.now() - lastCheck < 30_000) return;
      lastCheck = Date.now();
      try {
        const response = await fetch(`/?_=${Date.now()}`, { cache: "no-store", headers: { "Cache-Control": "no-cache" } });
        const html = await response.text();
        const nextAsset = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
        if (nextAsset && nextAsset !== currentAsset) setUpdateReady(true);
      } catch {}
    }
    const interval = window.setInterval(() => void checkForUpdate(), 60_000);
    const checkWhenVisible = () => { if (document.visibilityState === "visible") void checkForUpdate(); };
    window.addEventListener("focus", checkWhenVisible);
    document.addEventListener("visibilitychange", checkWhenVisible);
    void checkForUpdate();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", checkWhenVisible);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, []);

  const selling = ["sales", "supervisor", "head"].includes(actor.role);
  const office = [
    "cs",
    "group_buy_cs",
    "cs_supervisor",
    "clerk",
    "finance",
    "finance_supervisor",
    "admin",
    "admin_staff",
  ].includes(actor.role);
  const items = selling
    ? [
        ["/quotes", "報價管理", Files],
        ["/quotes/new", "建立報價", Plus],
        ["/customers", "客戶", Users],
        ["/product-styles", "產品款式", Palette],
        [
          "/sales-schedule",
          actor.role === "sales" ? "我的排班" : "Sales排班",
          CalendarDays,
        ],
        [
          "/performance",
          actor.role === "sales" ? "我的業績" : "團隊業績",
          ChartNoAxesCombined,
        ],
      ]
    : actor.role === "cs" || actor.role === "group_buy_cs" || actor.role === "cs_supervisor"
      ? [
          ["/handoff", "工程單", ArrowRightLeft],
          ["/invoices", "單據管理", Files],
          ["/invoice-variations", "工程變更", FileText],
          ["/orders", "工程管理", Hammer],
          ["/contractors", "工程師傅", HardHat],
          ["/suppliers", "供應商", Truck],
          ["/customers", "客戶", Users],
          ["/services", "工程價目", Tags],
        ]
      : actor.role === "finance"
        ? [
            ["/finance", "收款核對", Receipt],
            ["/accounting-dashboard", "會計總覽", ChartNoAxesCombined],
            ["/cashflow", "現金收入", Receipt],
            ["/receipts", "收據登記", FileText],
            ["/refund-report", "退款報表", FileText],
            ["/expenses", "公司支出", FileText],
            ["/ar-aging", "AR Aging", ChartNoAxesCombined],
            ["/ap-aging", "AP Aging", ChartNoAxesCombined],
            ["/commissions", "佣金報表", ChartNoAxesCombined],
            ["/invoices", "已開單據", Files],
            ["/invoice-variations", "工程變更", FileText],
            ["/cancellation-cases", "退款", FileText],
          ]
        : actor.role === "invoice_clerk"
        ? [
            ["/quotes/new?direct=1", "建立發票", Receipt],
            ["/invoice-drafts", "訂單草稿", FileText],
            ["/invoices", "單據管理", Files],
          ["/invoice-variations", "工程變更", FileText],
            ["/receipts", "收據登記", FileText],
            ["/customers", "客戶", Users],
            ["/municipal-orders", "市建單", FileText],
            ["/services", "工程價目", Tags],
          ]
      : actor.role === "clerk" || actor.role === "finance_supervisor"
          ? [
              ...(actor.role === "finance_supervisor"
                ? [
                    [
                      "/accounting-dashboard",
                      "儀表板",
                      ChartNoAxesCombined,
                    ],
                    ["/finance", "收款核對", Receipt],
                    ["/business-orders", "營業單", Files],
                    ["/cashflow", "現金收入", Receipt],
                    ["/receipts", "收據登記", FileText],
                    ["/refund-report", "退款報表", FileText],
                    ["/expenses", "公司支出", FileText],
                    ["/ar-aging", "AR Aging", ChartNoAxesCombined],
                    ["/ap-aging", "AP Aging", ChartNoAxesCombined],
                    ["/commissions", "佣金", ChartNoAxesCombined],
                    ["/audit-logs", "審計紀錄", FileText],
                  ]
                : []),
              ...(actor.role === "clerk" ? [["/submissions", "提交報價", ArrowRightLeft] as [string, string, typeof Files]] : []),
              ["/invoices", "單據管理", Files],
          ["/invoice-variations", "工程變更", FileText],
              ["/cancellation-cases", "退款", FileText],
              ["/municipal-orders", "市建單", FileText],
              ["/customers", "客戶", Users],
            ]
          : [
              ...(actor.role === "admin"
                ? [["/users", "用戶管理", UserCog], ["/settings", "系統設定", Settings], ["/system-health", "系統狀態", Activity], ["/audit-logs", "審計紀錄", FileText]]
                : []),
              ["/quotes/new?direct=1", "建立發票", Receipt],
              ["/invoice-drafts", "訂單草稿", FileText],
              ["/invoices", "單據管理", Files],
          ["/invoice-variations", "工程變更", FileText],
              ["/handoff", "工程單", ArrowRightLeft],
              ["/orders", "工程管理", Hammer],
              ["/contractors", "工程師傅", HardHat],
              ["/suppliers", "供應商", Truck],
              ["/municipal-orders", "市建單", FileText],
              ["/business-orders", "營業單", Files],
              ["/cashflow", "現金收入", Receipt],
              ["/receipts", "收據登記", FileText],
              ["/refund-report", "退款報表", FileText],
              ["/expenses", "公司支出", FileText],
              ["/ar-aging", "AR Aging", ChartNoAxesCombined],
            ["/ap-aging", "AP Aging", ChartNoAxesCombined],
              ["/commissions", "佣金", ChartNoAxesCombined],
              ["/cancellation-cases", "退款", FileText],
                ["/customers", "客戶", Users],
              ["/product-styles", "產品款式", Palette],
              ["/services", "工程價目", Tags],
              ["/quotes", "報價查閱", Files],
            ];
  const liveHiddenPaths = live
    ? new Set([
        "/quotes",
      ])
    : new Set<string>();
  const navItems = [
    ...items,
    ["/notifications", "訊息通知", Bell],
  ].filter(([path]) => !liveHiddenPaths.has(path as string)) as Array<
    [string, string, typeof Files]
  >;
  const notices = live ? liveNotices : engine.notifications(actor);
  const unread = notices.filter((n) => !n.read).length;
  return (
    <div className="app-shell">
      <header className="app-topbar">
        <button
          className={`app-menu-toggle ${mobile ? "open" : ""}`}
          aria-label={mobile ? "關閉選單" : "開啟選單"}
          aria-expanded={mobile}
          aria-controls="app-sidebar"
          onClick={() => setMobile((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <NavLink
          to={roleHome(actor.role)}
          className="app-brand"
          onClick={(event) => {
            const target = roleHome(actor.role);
            if (!quoteDraftGuard || target === location.pathname) return;
            event.preventDefault();
            setPendingPath(target);
          }}
        >
          <img
            src="/company-logo.png"
            alt="好幫手家居裝修設計有限公司"
          />
        </NavLink>
        <div className="app-topbar-actions">
          <button
            className="notification-button"
            onClick={() => setNotifications(!notifications)}
            aria-label="通知"
          >
            <Bell size={22} />
            {unread > 0 && <span className="notification-count">{unread}</span>}
          </button>
          {live ? (
            <div className="actor-button actor-static">
              <span className="avatar">{(authUser?.name || actor.name).slice(0, 1)}</span>
              <span className="actor-copy">
                {authUser?.name || actor.name}
                <small>{ROLE_NAMES[actor.role]}</small>
              </span>
              <button className="actor-logout" onClick={logout} aria-label="登出">
                <LogOut size={18} />
              </button>
            </div>
          ) : (
            <button className="actor-button" onClick={() => setRoles(true)}>
              <span className="avatar">{actor.name.slice(0, 1)}</span>
              <span className="actor-copy">
                {actor.name}
                <small>{ROLE_NAMES[actor.role]}</small>
              </span>
              <ChevronDown size={18} />
            </button>
          )}
        </div>
      </header>
      <aside
        id="app-sidebar"
        className={`sidebar ${mobile ? "sidebar-open" : ""}`}
      >
        <div className="sidebar-drawer-head">
          <img
            src="/company-logo.png"
            alt="好幫手家居裝修設計有限公司"
          />
          <button
            className="sidebar-close"
            aria-label="關閉選單"
            onClick={() => setMobile(false)}
          >
            <X size={22} />
          </button>
        </div>
        <div className="nav-caption">
          {selling ? "Sales 工作區" : office ? "Office 工作區" : "工作區"}
        </div>
        <nav>
          {navItems.map(([path, label, Icon]) => {
            const I = Icon as typeof Files;
            const iconAsset = NAV_ICON[label as string];
            return (
              <NavLink
                key={path as string}
                end
                to={path as string}
                onClick={(event) => {
                  setMobile(false);
                  const target = path as string;
                  if (!quoteDraftGuard || target === location.pathname) return;
                  event.preventDefault();
                  setPendingPath(target);
                }}
                className={({ isActive }) =>
                  "nav-item " + (isActive ? "active" : "")
                }
              >
                {iconAsset ? (
                  <img
                    className="nav-icon-asset"
                    src={`/design-assets/icons/${iconAsset}.svg`}
                    alt=""
                    width={25}
                    height={25}
                  />
                ) : (
                  <I className="nav-icon-lucide" size={22} strokeWidth={1.7} />
                )}
                <span>{label as string}</span>
                {path === "/notifications" && unread > 0 && (
                  <span className="nav-notification-count">{unread}</span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          {!live && (
            <button className="prototype-tools" onClick={() => setTools(true)}>
              <SlidersHorizontal size={19} />
              原型工具
            </button>
          )}
          <span className="demo-label">{live ? "Phase 1 · 登入測試" : "流程原型 · Demo資料"}</span>
          <span className="build-label">{live ? "Backend v0.1" : "初階版本 0.1"}</span>
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="關閉選單"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="app-main">
        {updateReady && <div className="app-update-banner" role="status">
          <span>系統已有新版本</span>
          <Button variant="primary" onClick={() => window.location.reload()}>重新載入</Button>
        </div>}
        <main className="workspace">
          <Notice />
          <Outlet />
        </main>
        <footer className="app-footer">
          好幫手家居裝修設計有限公司{" "}
          <span>測試資料僅保存在這個瀏覽器，不作正式單據。</span>
        </footer>
      </div>
      {pendingPath && quoteDraftGuard && (
        <Dialog
          title="儲存草稿？"
          onClose={() => setPendingPath(null)}
        >
          <p className="dialog-intro">
            你正在建立報價。離開前是否先儲存為草稿？
          </p>
          <div className="dialog-actions">
            <Button onClick={() => setPendingPath(null)}>取消</Button>
            <Button
              onClick={() => {
                const target = pendingPath;
                setPendingPath(null);
                setQuoteDraftGuard(null);
                nav(target);
              }}
            >
              不儲存
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (!quoteDraftGuard.saveDraft()) return;
                const target = pendingPath;
                setPendingPath(null);
                setQuoteDraftGuard(null);
                nav(target);
              }}
            >
              儲存草稿
            </Button>
          </div>
        </Dialog>
      )}
      {!live && roles && (
        <Dialog title="切換測試角色" onClose={() => setRoles(false)}>
          <p className="muted">切換角色後，保留同一張單的最新進度。</p>
          <div className="role-list">
            {engine
              .listActors()
              .filter(
                (a) => a.active !== false && isRoleVisible(a.role),
              )
              .map((a) => (
              <button
                key={a.id}
                className={`role-option ${a.id === actor.id ? "selected" : ""}`}
                onClick={() => {
                  setActor(a.id);
                  setRoles(false);
                  nav(roleHome(a.role));
                }}
              >
                <span className="avatar">{a.name.slice(0, 1)}</span>
                <span>
                  <strong>{a.name}</strong>
                  <small>
                    {ROLE_NAMES[a.role]}
                    {a.team ? " · Team " + a.team : ""}
                  </small>
                </span>
                <ArrowUpRight size={20} />
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {notifications && (
        <Dialog title="通知" onClose={() => setNotifications(false)}>
          {notices.length === 0 ? (
            <p className="muted">暫無通知。</p>
          ) : live ? (
            liveNotices.map((n) => (
              <button
                className="notification-row"
                key={n.id}
                onClick={async () => {
                  try {
                    await apiRequest(`/notifications/${n.id}/read`, accessToken, {
                      method: "POST",
                    });
                    setLiveNotices((current) =>
                      current.map((item) =>
                        item.id === n.id ? { ...item, read: true } : item,
                      ),
                    );
                    setNotifications(false);
                    if (n.entityType === "invoice" && n.entityId) nav(`/invoices/${n.entityId}`);
                    else if (n.entityType === "work_order" && n.entityId) nav(`/orders/${n.entityId}`);
                    else nav("/notifications");
                  } catch (e) {
                    run(() => {
                      throw e instanceof ApiError ? e : new Error("未能讀取通知。");
                    });
                  }
                }}
              >
                <span className={!n.read ? "unread-dot" : ""} />
                <strong>{n.title}<small>{n.body}</small></strong>
                <ArrowUpRight size={20} />
              </button>
            ))
          ) : (
            engine
              .notifications(actor)
              .slice()
              .reverse()
              .map((n) => (
                <button
                  className="notification-row"
                  key={n.id}
                  onClick={() => {
                    run(() => engine.readNotification(actor, n.id));
                    setNotifications(false);
                    nav(notificationTarget(actor.role, n));
                  }}
                >
                  <span className={!n.read ? "unread-dot" : ""} />
                  <strong>{n.message}</strong>
                  <ArrowUpRight size={20} />
                </button>
              ))
          )}
        </Dialog>
      )}
      {tools && (
        <Dialog title="原型工具" onClose={() => setTools(false)}>
          <p>
            這一輪用虛構資料測試四個角色的交接；不是正式登入、銀行連線或多人資料庫。
          </p>
          <div className="tools-note">
            <strong>本輪可試</strong>
            <p>報價、簽署、交Office、開單員分類核款、分期收據及指定訂金發工程部。</p>
            <strong>下一輪深化</strong>
            <p>
              完整Catalog、採購、補單、SEL、會計整合及結算；不以空頁代替完成。
            </p>
          </div>
          <Button
            variant="danger"
            onClick={() => {
              if (
                window.confirm(
                  "重置這個瀏覽器的Demo資料？已建立的測試單會被清除。",
                )
              ) {
                run(() => engine.reset(), "Demo資料已重置。");
                setActor("sales-mm");
                setTools(false);
                nav("/quotes");
              }
            }}
          >
            <LogOut size={18} />
            重置Demo資料
          </Button>
        </Dialog>
      )}
    </div>
  );
}
