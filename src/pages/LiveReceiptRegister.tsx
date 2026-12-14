import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Empty, PageHead, Pagination, Search } from "../components/ui";
import { money } from "../domain/types";

type ReceiptRow = {
  id: string; number: string; issuedAt: string; amountCents: number;
  paymentId: string; invoiceId: string; invoiceNumber: string; customerName: string;
  issuedByName: string; method: string; paymentAccount: string | null; paidAt: string;
};
type ReceiptPage = { items: ReceiptRow[]; page: number; pageSize: number; total: number; totalAmountCents: number };
const METHOD_LABELS: Record<string, string> = { cash: "現金", fps: "FPS", bank_transfer: "銀行轉賬", cheque: "支票", transfer: "轉賬", na: "NA" };

export function LiveReceiptRegister() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ReceiptPage | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (q.trim()) params.set("q", q.trim());
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    apiRequest<ReceiptPage>(`/receipts?${params}`, accessToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取收據。"));
  }, [accessToken, q, from, to, page]);
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 20)));
  return (
    <>
      <PageHead title="收據登記冊" />
      <div className="list-panel business-order-panel">
        <div className="business-order-toolbar receipt-toolbar">
          <Search value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="搜尋收據、Invoice 或客戶" />
          <div className="receipt-date-filters">
            <label className="business-order-field">由<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
            <label className="business-order-field">至<input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
          </div>
        </div>
        {error ? <Empty title="未能讀取收據" description={error} /> : !data ? <p className="muted">正在讀取收據…</p> : (
          <>
            <div className="business-order-summary two">
              <div><span>收據數</span><strong>{data.total}</strong></div>
              <div><span>總金額</span><strong>{money(data.totalAmountCents / 100)}</strong></div>
            </div>
            {data.items.length === 0 ? <Empty title="找不到收據" /> : <div className="table-scroll"><table className="report-table">
              <thead><tr><th>收據編號</th><th>發出日期</th><th>客戶</th><th>Invoice</th><th className="numeric">金額</th><th>方式</th><th>發出人</th></tr></thead>
              <tbody>{data.items.map((row) => <tr key={row.id}>
                <td><button type="button" className="text-button" onClick={() => nav(`/documents/receipt/${row.id}`)}><strong>{row.number}</strong></button></td>
                <td>{row.issuedAt.slice(0, 10)}</td><td>{row.customerName}</td><td>{row.invoiceNumber}</td>
                <td className="numeric">{money(row.amountCents / 100)}</td><td>{METHOD_LABELS[row.method] ?? row.method}{row.paymentAccount && <small className="receipt-payment-account">{row.paymentAccount}</small>}</td><td>{row.issuedByName}</td>
              </tr>)}</tbody>
            </table></div>}
            <Pagination page={page} pages={totalPages} total={data.total} onChange={setPage} />
          </>
        )}
      </div>
    </>
  );
}
