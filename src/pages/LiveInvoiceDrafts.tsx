import { useEffect, useState } from "react";
import { ArrowLeft, FileText, Plus, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { apiRequest, ApiError } from "../api/client";
import { useAuth } from "../auth";
import { Button, Empty, PageHead } from "../components/ui";

type Draft = {
  id: string;
  title: string;
  data: { customer?: { name?: string; phone?: string; address?: string }; totalCents?: number; lines?: unknown[] };
  createdByName: string;
  updatedAt: string;
};

export function LiveInvoiceDrafts() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    if (!accessToken) return;
    setLoading(true);
    try {
      setRows(await apiRequest<Draft[]>("/invoice-drafts", accessToken));
      setError("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能讀取訂單草稿。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [accessToken]);

  async function remove(id: string) {
    if (!accessToken || !window.confirm("確定刪除此草稿？")) return;
    try {
      await apiRequest(`/invoice-drafts/${id}`, accessToken, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能刪除草稿。");
    }
  }

  return (
    <>
      <PageHead
        title="訂單草稿"
        actions={<Button variant="primary" onClick={() => nav("/quotes/new?direct=1")}><Plus size={18} /> 建立發票</Button>}
      />
      <div className="list-panel">
        {loading ? <p className="muted">正在讀取草稿…</p> : error ? <Empty title="未能讀取草稿" description={error} /> : rows.length === 0 ? (
          <Empty title="尚未有訂單草稿" description="開單時按「儲存草稿」，未完成的發票會出現在這裏。" />
        ) : (
          <div className="table-scroll">
            <table className="invoice-list-table">
              <thead><tr><th>草稿</th><th>客戶</th><th>項目</th><th>最後更新</th><th>建立者</th><th>操作</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.title}</strong></td>
                    <td>{row.data.customer?.name || "未填客戶"}<small>{row.data.customer?.address || "—"}</small></td>
                    <td>{row.data.lines?.length ?? 0} 項</td>
                    <td>{new Date(row.updatedAt).toLocaleString("zh-HK")}</td>
                    <td>{row.createdByName}</td>
                    <td>
                      <div className="engineering-row-actions">
                        <Button onClick={() => nav(`/quotes/new?direct=1&draft=${row.id}`)}><FileText size={16} /> 繼續開單</Button>
                        <Button variant="ghost" onClick={() => void remove(row.id)}><Trash2 size={16} /> 刪除</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
