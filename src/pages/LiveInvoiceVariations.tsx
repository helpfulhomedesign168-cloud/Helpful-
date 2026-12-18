import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Empty, PageHead, Search } from "../components/ui";
import { money } from "../domain/types";

type VariationRow = {
  lineId: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  invoiceStatus: string;
  invoiceTotalCents: number;
  customerName: string;
  customerAddress: string | null;
  customerDistrict: string | null;
  workOrderId: string | null;
  workOrderNumber: string | null;
  name: string;
  notes: string | null;
  quantity: string;
  unit: string;
  amountCents: number;
  variationKind: string | null;
  createdAt: string;
};

export function LiveInvoiceVariations() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<VariationRow[]>([]);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"all" | "addition" | "deduction">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<VariationRow[]>("/invoices/variations", accessToken)
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取工程變更。"))
      .finally(() => setLoading(false));
  }, [accessToken]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      const isDeduction = row.variationKind === "deduction";
      if (kind === "addition" && isDeduction) return false;
      if (kind === "deduction" && !isDeduction) return false;
      if (!needle) return true;
      return [row.invoiceNumber, row.workOrderNumber ?? "", row.customerName, row.customerAddress ?? "", row.name, row.notes ?? ""].join(" ").toLowerCase().includes(needle);
    });
  }, [rows, search, kind]);

  const addedCents = visible.filter((row) => row.variationKind !== "deduction").reduce((sum, row) => sum + row.amountCents, 0);
  const deductedCents = visible.filter((row) => row.variationKind === "deduction").reduce((sum, row) => sum + Math.abs(row.amountCents), 0);

  return <>
    <PageHead title="工程變更" />
    <div className="list-panel">
      <div className="submission-toolbar">
        <Search value={search} onChange={setSearch} placeholder="搜尋 Invoice／工程單／客戶／項目" />
        <div className="submission-filters">
          <select aria-label="變更類型" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="all">全部變更</option>
            <option value="addition">工程後加</option>
            <option value="deduction">工程後減</option>
          </select>
        </div>
      </div>
      {loading ? <p className="muted">正在讀取工程變更…</p>
        : error ? <Empty title="未能讀取工程變更" description={error} />
        : <>
          <div className="invoice-summary-grid">
            <div><span>工程後加</span><strong>+{money(addedCents / 100)}</strong></div>
            <div><span>工程後減</span><strong>−{money(deductedCents / 100)}</strong></div>
            <div><span>變更宗數</span><strong>{visible.length}</strong></div>
          </div>
          {visible.length === 0 ? <Empty title="暫無工程變更" description="工程單新增或扣減項目後，會在此顯示。" /> : <div className="table-scroll">
            <table className="invoice-list-table">
              <thead><tr><th>日期</th><th>Invoice</th><th>工程單</th><th>客戶</th><th>類型</th><th>工程項目</th><th>備註</th><th className="numeric">變更金額</th></tr></thead>
              <tbody>
                {visible.map((row) => <tr key={row.lineId} className="invoice-clickable-row" onClick={() => nav(`/invoices/${row.invoiceId}`)}>
                  <td>{row.createdAt.slice(0, 10)}</td>
                  <td><strong>{row.invoiceNumber}</strong></td>
                  <td>{row.workOrderNumber || "—"}</td>
                  <td>{row.customerName}<small>{row.customerAddress || row.customerDistrict || "—"}</small></td>
                  <td><Badge>{row.variationKind === "deduction" ? "後減" : "後加"}</Badge></td>
                  <td><strong>{row.name}</strong></td>
                  <td>{row.notes || "—"}</td>
                  <td className="numeric">{money(row.amountCents / 100)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
        </>}
    </div>
  </>;
}
