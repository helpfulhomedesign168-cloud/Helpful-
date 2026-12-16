import type { InvoiceDocumentData, InvoiceDocumentLine } from "../invoiceLayout";
import { cleanDocumentDescription, formatQuantity, splitInvoicePages } from "../invoiceLayout";
import { documentMoney as money } from "../documentMoney";

function InvoiceItemDescription({ description }: { description: string }) {
  const cleaned = cleanDocumentDescription(description);
  const [name, ...details] = cleaned.split("\n");
  return <><div className="excel-invoice-item-name">{name}</div>{details.length > 0 && <div className="excel-invoice-item-detail">{details.join("\n")}</div>}</>;
}

function InvoicePage({ data, lines, index, total, title, showCategories, showPaymentPlan, contactPhone = "+852 6600 2878" }: { data: InvoiceDocumentData; lines: InvoiceDocumentLine[]; index: number; total: number; title: string; showCategories: boolean; showPaymentPlan: boolean; contactPhone?: string }) {
  const first = index === 0;
  const last = index === total - 1;
  const startNumber = first ? 1 : 8 + (index - 1) * 10;
  const plan = data.plan.length ? data.plan : [{ label: "待定", percentage: 0, amountCents: 0 }];
  const paymentRows: Array<[string, number]> = [
    [`來訂（${plan[0].percentage}%）`, plan[0].amountCents],
  ];
  if (plan.length === 2) {
    paymentRows.push([`餘數（${plan[1].percentage}%）`, Math.max(0, data.totalCents - plan[0].amountCents)]);
  } else {
    plan.slice(1).forEach((item, planIndex, rest) => {
      const isLast = planIndex === rest.length - 1;
      paymentRows.push([isLast ? `餘數（${item.percentage}%）` : `第${planIndex + 2}期 ${item.percentage}%`, isLast ? Math.max(0, data.totalCents - plan[0].amountCents) : item.amountCents]);
    });
  }

  return (
    <article className="excel-invoice-page">
      {first ? (
        <>
          <header className="excel-invoice-header">
            <img className="excel-invoice-logo" src="/company-logo.png" alt="好幫手家居裝修設計有限公司" />
            <div className="excel-invoice-no"><strong>{data.number}</strong><span>開單日期 : <b>{data.date}</b></span>{data.handwrittenNumber && <span className="excel-invoice-handwritten">手寫單編號：{data.handwrittenNumber}</span>}</div>
          </header>
          <div className="excel-company-line">九龍荔枝角長義街 2-4 號新昌工業大廈 2 樓 202A 室<br />info@helpfulhomedesign.com.hk　|　{contactPhone}　|　+852 3615 0180</div>
          {showCategories && <div className="excel-category-flags" aria-label="發票分類">
            <span className={data.categories.includes("group-buy") ? "active" : ""}><b>{data.categories.includes("group-buy") ? "✓" : ""}</b>團購</span>
            <span className={data.categories.includes("grant-80k") ? "active" : ""}><b>{data.categories.includes("grant-80k") ? "✓" : ""}</b>8萬資助</span>
            <span className={data.categories.includes("self-pay") ? "active" : ""}><b>{data.categories.includes("self-pay") ? "✓" : ""}</b>自費</span>
          </div>}
          <h1 className="excel-invoice-title">{title}</h1>
          <div className="excel-customer">
            <div><span>客戶姓名</span><strong>{data.customer.name}</strong></div>
            <div><span>客戶電話</span><strong>{data.customer.phone}</strong></div>
            <div className="wide"><span>客戶地址</span><strong>{data.customer.address}</strong></div>
          </div>
          <table className="excel-invoice-table">
            <colgroup><col style={{ width: "6%" }} /><col style={{ width: "51%" }} /><col style={{ width: "12%" }} /><col style={{ width: "15%" }} /><col style={{ width: "16%" }} /></colgroup>
            <thead><tr><th>#</th><th>工程項目</th><th>數量</th><th>價錢</th><th>金額</th></tr></thead>
            <tbody>{lines.map((line, lineIndex) => <tr key={line.id}><td>{startNumber + lineIndex}</td><td><InvoiceItemDescription description={line.description} /></td><td>{formatQuantity(line.quantity)}</td><td className="numeric">{line.isTotalPrice ? "總價" : money(line.unitPriceCents / 100)}</td><td className="numeric">{money(line.amountCents / 100)}</td></tr>)}</tbody>
          </table>
        </>
      ) : (
        <table className="excel-invoice-table excel-continuation-table">
          <colgroup><col style={{ width: "6%" }} /><col style={{ width: "51%" }} /><col style={{ width: "12%" }} /><col style={{ width: "15%" }} /><col style={{ width: "16%" }} /></colgroup>
          <tbody>{lines.map((line, lineIndex) => <tr key={line.id}><td>{startNumber + lineIndex}</td><td><InvoiceItemDescription description={line.description} /></td><td>{formatQuantity(line.quantity)}</td><td className="numeric">{line.isTotalPrice ? "總價" : money(line.unitPriceCents / 100)}</td><td className="numeric">{money(line.amountCents / 100)}</td></tr>)}</tbody>
        </table>
      )}

      {last && data.notes?.trim() && <p className="excel-invoice-notes"><strong>備註：</strong>{data.notes}</p>}

      {last ? (
        <>
        <p className="excel-note">備註：工程項目以現場實際情況及雙方確認圖紙為準。</p>
        <div className="excel-bottom">
          <div className="excel-bottom-left">
            <div className="excel-bank"><strong>客戶入賬戶口：HELPFUL HOME DESIGN LIMITED</strong><span>中國銀行：012 866 2028 1718　轉數快(FPS)：130341225</span><span>匯豐銀行：004 521 363952 838　轉數快(FPS)：130739378</span></div>
            <p className="excel-terms">此工程單經客戶確認簽署後正式生效，表示客戶同意清楚明白價單所有維修項目內容不能減少。如客戶要求取消工程，所付之訂金將不獲退還。如需更改工程日期，請於工程前兩星期通知，否則公司將有機會收取客人港幣 $1,500 行政費用。完成工程後客戶須於 7 日內付清餘數。</p>
            <div className="excel-seal"><span>公司蓋印：</span><img src="/company-stamp.png" alt="公司印章" /></div>
          </div>
          <div className="excel-summary">
            <div><span>工程小計</span><strong>{money(data.subtotalCents / 100)}</strong></div>
            <div><span>折扣／調整</span><strong>{money(data.adjustmentCents / 100)}</strong></div>
            <div className="total"><span>成交總額</span><strong>{money(data.totalCents / 100)}</strong></div>
            {showPaymentPlan && paymentRows.flatMap(([label, value], index) => {
              const rows = [<div key={label}><span>{label}</span><strong>{money(value / 100)}</strong></div>];
              if (index === 0 && data.depositPayment) {
                rows.push(<div key="deposit-date" className="excel-deposit-meta"><span>入數日期</span><strong>{data.depositPayment.date}</strong></div>);
                rows.push(<div key="deposit-method" className="excel-deposit-meta"><span>入數方式</span><strong>{data.depositPayment.method}</strong></div>);
              }
              return rows;
            })}
          </div>
        </div>
        </>
      ) : (
        <div className="excel-continue"><span>備註：尚有工程項目，請參閱下一頁。</span><strong>續下頁</strong></div>
      )}
    </article>
  );
}

export function InvoiceExcelPreview({ data, title = "Invoice", showCategories = true, showPaymentPlan = true, contactPhone }: { data: InvoiceDocumentData; title?: string; showCategories?: boolean; showPaymentPlan?: boolean; contactPhone?: string }) {
  const pages = splitInvoicePages(data.lines);
  return <>{pages.map((lines, index) => <InvoicePage key={index} data={data} lines={lines} index={index} total={pages.length} title={title} showCategories={showCategories} showPaymentPlan={showPaymentPlan} contactPhone={contactPhone} />)}</>;
}
