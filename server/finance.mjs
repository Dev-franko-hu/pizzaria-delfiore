import {all,get,run} from './database.mjs';

const day="date(created,'-3 hours')";
const totals=`SELECT order_id,
 SUM(CASE WHEN kind='sale' THEN amount ELSE 0 END) AS collected,
 SUM(CASE WHEN kind='refund' THEN amount ELSE 0 END) AS returned
 FROM ledger WHERE order_id IS NOT NULL GROUP BY order_id`;

export function settle(row,amounts){
 const collected=Math.min(row.total,Number(amounts?.collected||0));
 const refunded=Math.min(collected,Number(amounts?.returned||0));
 const refundDue=row.status==='canceled'?collected-refunded:0;
 return {refunded,refundDue};
}
export async function ordersInPeriod(from,to){
 return all(`WITH paid_totals AS (${totals})
 SELECT o.*,t.collected,t.returned FROM orders o LEFT JOIN paid_totals t ON o.id=t.order_id
 WHERE ${day} BETWEEN ? AND ? ORDER BY created DESC LIMIT 10000`,from,to);
}
export async function orderMoney(row){
 const result=await get(`SELECT SUM(CASE WHEN kind='sale' THEN amount ELSE 0 END) AS collected,
 SUM(CASE WHEN kind='refund' THEN amount ELSE 0 END) AS returned FROM ledger WHERE order_id=?`,row.id);
 return {...settle(row,result),collected:Number(result.collected||0)};
}
export async function recordRefund(row,p,amount,timestamp){
 await run('INSERT INTO ledger(kind,amount,label,method,order_id,created) VALUES(?,?,?,?,?,?)',
  'refund',amount,'Estorno manual de '+row.id,p.paymentLabel||row.payment,row.id,timestamp);
 p.history.push({status:'refunded',at:timestamp,amount});
}

// Apply caps across the entire order lifetime before filtering by the movement date.
// The original amount remains on each ledger row for audit, including duplicate imports.
const movements=`WITH paid_totals AS (${totals}), ranked AS (
 SELECT l.*,o.status AS order_status,o.paid AS order_paid,
 CASE WHEN l.kind='sale' THEN COALESCE(o.total,0)
      WHEN l.kind='refund' THEN CASE WHEN t.collected<o.total THEN t.collected ELSE COALESCE(o.total,0) END
      ELSE l.amount END AS cap,
 SUM(l.amount) OVER(PARTITION BY l.order_id,l.kind ORDER BY l.id ROWS UNBOUNDED PRECEDING)-l.amount AS prior_amount
 FROM ledger l LEFT JOIN orders o ON o.id=l.order_id LEFT JOIN paid_totals t ON l.order_id=t.order_id
), adjusted AS (
 SELECT id,kind,label,method,order_id,created,amount AS original_amount,order_status,order_paid,
 CASE WHEN kind IN ('income','expense') THEN amount
      WHEN prior_amount>=cap THEN 0 WHEN prior_amount+amount>cap THEN cap-prior_amount ELSE amount END AS amount
 FROM ranked
) SELECT * FROM adjusted WHERE ${day} BETWEEN ? AND ? ORDER BY id DESC`;
export async function cashReport(from,to){
 const ledger=await all(movements,from,to);
 const sums={received:0,gross:0,refunds:0,manualIncome:0,expense:0};
 for(const entry of ledger){
  const amount=Number(entry.amount);
  entry.amount=amount;
  entry.adjusted=amount!==Number(entry.original_amount);
  entry.netSale=entry.kind==='sale'&&entry.order_status!=='canceled'&&entry.order_paid?amount:0;
  if(entry.kind==='sale'){sums.gross+=amount;sums.received+=entry.netSale}
  if(entry.kind==='refund')sums.refunds+=amount;
  if(entry.kind==='income')sums.manualIncome+=amount;
  if(entry.kind==='expense')sums.expense+=amount;
 }
 sums.income=sums.received+sums.manualIncome;
 // Cash is dated by actual receipts and returns, even when they fall in different periods.
 sums.balance=sums.gross+sums.manualIncome-sums.refunds-sums.expense;
 return {ledger,sums};
}
