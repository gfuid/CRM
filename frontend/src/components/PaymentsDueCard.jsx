import React, { useEffect, useState } from 'react';
import { Wallet, AlertCircle } from 'lucide-react';
import { api } from '../services/api';

/* Analytics card: money still to come from won orders, and which payments are late. Hidden until an order exists. */

const money = (v, c) => `${c} ${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '');

export default function PaymentsDueCard() {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    api.request('/orders/summary').then((r) => alive && setD(r.data)).catch(() => alive && setD(null));
    return () => { alive = false; };
  }, []);
  if (!d || !d.currencies.length) return null;

  return (
    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-card" data-payments-due>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5"><Wallet size={15} className="text-emerald-600" /> Payments due from buyers</h2>
        <span className="text-[11px] text-slate-500">From won orders · open a lead to add a payment</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
        {d.currencies.map((c) => (
          <div key={c.currency} className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Balance due · {c.orders} order{c.orders === 1 ? '' : 's'}</div>
            <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">{money(c.balance, c.currency)}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Received {money(c.received, c.currency)} of {money(c.value, c.currency)}</div>
            {c.late > 0 && <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 mt-1">{c.late} late · {money(c.late_amount, c.currency)}</div>}
          </div>
        ))}
      </div>
      {d.late.length > 0 && (
        <div className="mt-4 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3">
          <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 mb-1.5"><AlertCircle size={13} /> Late payments ({d.late_count})</div>
          <ul className="space-y-1">
            {d.late.map((x) => (
              <li key={x.lead_id} className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-200">
                <span className="font-semibold truncate flex-1">{x.company}</span>
                <span className="tabular-nums font-semibold">{money(x.balance, x.currency)}</span>
                <span className="text-rose-600 dark:text-rose-400 whitespace-nowrap">due {fmtDate(x.due_date)} · {x.days_late}d late</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
