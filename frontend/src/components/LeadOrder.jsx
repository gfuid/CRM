import React, { useEffect, useState } from 'react';
import { Wallet, Plus, Trash2, Loader2, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { api } from '../services/api';

/* Order & Payment box inside a won lead: order value, payments received, balance and its due date. */

const orders = (path = '', method = 'GET', data) => api.request(`/orders${path}`, { method, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });
const input = 'w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:outline-none';
const label = 'block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1';
const btn = 'inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${btn} bg-emerald-600 hover:bg-emerald-700 text-white`;
const secondary = `${btn} border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800`;
const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'SAR', 'AUD', 'CAD', 'SGD', 'JPY', 'CNY'];
const money = (v, c) => `${c} ${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function LeadOrder({ leadId }) {
  const [o, setO] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ value: '', currency: 'USD', status: 'Order confirmed', due_date: '' });
  const [pay, setPay] = useState(null); // { amount, date, note } while adding a payment
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const fill = (d) => setForm({
    value: d.value || (d.suggested ? d.suggested.value : '') || '',
    currency: d.exists ? d.currency : (d.suggested ? d.suggested.currency : d.currency),
    status: d.status,
    due_date: d.due_date || '',
  });
  useEffect(() => {
    let alive = true;
    orders(`/${encodeURIComponent(leadId)}`).then((r) => { if (!alive) return; setO(r.data); fill(r.data); }).catch(() => alive && setO(false));
    return () => { alive = false; };
  }, [leadId]);

  if (o === null || o === false) return null;

  const run = async (fn, okText, after) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fn();
      setO(r.data); fill(r.data);
      setMsg({ ok: true, text: okText });
      if (after) after();
    } catch (e) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  };
  const saveOrder = () => run(() => orders(`/${encodeURIComponent(leadId)}`, 'PUT', { value: Number(form.value), currency: form.currency, status: form.status, due_date: form.due_date }), 'Order saved.', () => setEditing(false));
  const addPayment = () => run(() => orders(`/${encodeURIComponent(leadId)}/payments`, 'POST', { amount: Number(pay.amount), date: pay.date, note: pay.note }), 'Payment added.', () => setPay(null));
  const delPayment = (p) => window.confirm(`Delete the payment of ${money(p.amount, o.currency)} (${fmtDate(p.date)})?`) && run(() => orders(`/${encodeURIComponent(leadId)}/payments/${encodeURIComponent(p.id)}`, 'DELETE'), 'Payment removed.');

  const showForm = editing || (!o.exists && o.can_edit);
  const pct = o.value > 0 ? Math.min(100, Math.round((o.received / o.value) * 100)) : 0;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3" data-lead-order>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><Wallet size={13} className="text-emerald-600" /> Order &amp; payment</div>
        {o.exists && !editing && (
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${o.paid ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30' : o.late ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30' : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'}`}>
            {o.paid ? 'Fully paid' : o.late ? `Payment late · ${o.days_late} day${o.days_late === 1 ? '' : 's'}` : o.status}
          </span>
        )}
      </div>

      {msg && (
        <div className={`flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] ${msg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300' : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300'}`}>
          {msg.ok ? <CheckCircle2 size={13} className="shrink-0" /> : <AlertCircle size={13} className="shrink-0" />}<span className="flex-1">{msg.text}</span>
          <button type="button" className="cursor-pointer" onClick={() => setMsg(null)} aria-label="Close message"><X size={12} /></button>
        </div>
      )}

      {!o.exists && !o.can_edit && <div className="text-[11px] text-slate-500">No order saved yet. The owner or the person this lead is given to can add it.</div>}

      {showForm ? (
        <div className="space-y-2.5">
          {!o.exists && <p className="text-[11px] text-slate-500 dark:text-slate-400">Deal won? Save the order value to track advance and balance payments.{o.suggested ? ` Filled from ${o.suggested.type === 'proforma' ? 'proforma' : 'quotation'} ${o.suggested.number}.` : ''}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="col-span-2 sm:col-span-1"><label className={label} htmlFor={`ov-${leadId}`}>Order value</label><input id={`ov-${leadId}`} type="number" min="0" step="any" inputMode="decimal" className={input} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="10000" /></div>
            <div><label className={label} htmlFor={`oc-${leadId}`}>Currency</label>
              <select id={`oc-${leadId}`} className={input} value={form.currency} disabled={o.payments.length > 0} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {[...new Set([form.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label className={label} htmlFor={`os-${leadId}`}>Status</label>
              <select id={`os-${leadId}`} className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {o.statuses.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1"><label className={label} htmlFor={`od-${leadId}`}>Balance due on</label><input id={`od-${leadId}`} type="date" className={input} value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></div>
          </div>
          <div className="flex gap-1.5">
            <button type="button" className={primary} disabled={busy || !(Number(form.value) > 0)} onClick={saveOrder}>{busy ? <Loader2 size={12} className="animate-spin" /> : null} Save order</button>
            {editing && <button type="button" className={secondary} onClick={() => { setEditing(false); fill(o); }}>Cancel</button>}
          </div>
        </div>
      ) : o.exists && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[['Order value', money(o.value, o.currency), ''], ['Received', money(o.received, o.currency), 'text-emerald-700 dark:text-emerald-400'], ['Balance', money(o.balance, o.currency), o.late ? 'text-rose-600 dark:text-rose-400' : '']].map(([l, v, cls]) => (
              <div key={l} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{l}</div>
                <div className={`text-xs font-bold tabular-nums mt-0.5 truncate text-slate-900 dark:text-white ${cls}`}>{v}</div>
              </div>
            ))}
          </div>
          <div>
            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} /></div>
            <div className="flex justify-between mt-1 text-[10px] text-slate-500">
              <span>{pct}% received</span>
              <span className={o.late ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>{o.paid ? '' : o.due_date ? `Balance due ${fmtDate(o.due_date)}` : 'No due date set'}</span>
            </div>
          </div>

          {o.payments.length > 0 && (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
              {o.payments.map((p) => (
                <li key={p.id} className="py-1.5 flex items-center gap-2">
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">{money(p.amount, o.currency)}</span>
                  <span className="text-slate-500">{fmtDate(p.date)}</span>
                  <span className="text-slate-400 truncate flex-1">{p.note}</span>
                  {o.can_delete && <button type="button" className="text-slate-400 hover:text-rose-600 cursor-pointer" onClick={() => delPayment(p)} aria-label={`Delete payment of ${money(p.amount, o.currency)}`}><Trash2 size={12} /></button>}
                </li>
              ))}
            </ul>
          )}

          {pay ? (
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_2fr_auto] gap-2 items-end rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2">
              <div><label className={label} htmlFor={`pa-${leadId}`}>Amount ({o.currency})</label><input id={`pa-${leadId}`} type="number" min="0" step="any" inputMode="decimal" autoFocus className={input} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
              <div><label className={label} htmlFor={`pd-${leadId}`}>Date received</label><input id={`pd-${leadId}`} type="date" className={input} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
              <div className="col-span-2 sm:col-span-1"><label className={label} htmlFor={`pn-${leadId}`}>Note (optional)</label><input id={`pn-${leadId}`} className={input} value={pay.note} maxLength={200} placeholder="Advance 30%, bank ref…" onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
              <div className="col-span-2 sm:col-span-1 flex gap-1.5">
                <button type="button" className={primary} disabled={busy || !(Number(pay.amount) > 0)} onClick={addPayment}>Add</button>
                <button type="button" className={secondary} onClick={() => setPay(null)}>Cancel</button>
              </div>
            </div>
          ) : o.can_edit && (
            <div className="flex flex-wrap gap-1.5">
              {!o.paid && <button type="button" className={primary} onClick={() => setPay({ amount: '', date: today(), note: '' })}><Plus size={12} /> Add payment</button>}
              <button type="button" className={secondary} onClick={() => setEditing(true)}>Edit order</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
