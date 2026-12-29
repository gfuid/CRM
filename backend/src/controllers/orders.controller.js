/**
 * Order & Payment tracker (after a deal is won).
 *
 * The order lives on the lead itself (lead.order), so no new screen is needed:
 *   { value, currency, status, due_date, payments: [{ id, amount, date, note, by_id, by_name, at }], updated_at, late_notified_on }
 * Balance = value - sum(payments). A balance past its due date is "late": the person the lead is given to and the
 * company owner get one bell notification a day (and a phone push) until it is paid or the date is moved.
 *
 * Who may change it: the company owner, and the staff member the lead is given to. Only the owner deletes a payment.
 */
const ApiResponse = require('../utils/apiResponse');
const { dataStore, generateId, dbSync } = require('../repositories/dataStore');
const { isLeadInUserScope, getTenantContext } = require('../utils/tenantScope');
const { isOwnerUser, isSuperAdmin } = require('../utils/access');

const STATUSES = ['Order confirmed', 'PI sent', 'Advance received', 'In production', 'Shipped', 'Paid'];
const MAX_PAYMENTS = 100;
const MAX_VALUE = 1e12;

const nowIso = () => new Date().toISOString();
/** Today in India (YYYY-MM-DD); due dates are days, not times. */
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const cleanCurrency = (c) => String(c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
const money = (n, c) => `${c} ${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const canManageAll = (user) => isOwnerUser(user) || isSuperAdmin(user);
const userById = (id) => (dataStore.users || []).find((u) => u.id === id) || null;

/** Totals worked out from the stored order. */
const view = (lead) => {
  const o = lead.order || {};
  const payments = Array.isArray(o.payments) ? o.payments : [];
  const value = Number(o.value) || 0;
  const received = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const balance = round2(Math.max(0, value - received));
  const today = istToday();
  const late = Boolean(value > 0 && balance > 0 && o.due_date && o.due_date < today);
  const daysLate = late ? Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${o.due_date}T00:00:00Z`)) / 86400000) : 0;
  return {
    lead_id: lead.id,
    exists: Boolean(lead.order),
    value,
    currency: o.currency || 'USD',
    status: o.status || 'Order confirmed',
    due_date: o.due_date || '',
    payments: [...payments].sort((a, b) => String(b.date).localeCompare(String(a.date))),
    received,
    balance,
    paid: value > 0 && balance <= 0,
    late,
    days_late: daysLate,
    updated_at: o.updated_at || null,
  };
};

/** The lead's newest proforma (or quotation) total, offered as the order value. */
const suggestion = (lead) => {
  const docs = (dataStore.waRecords || []).filter((r) => r.kind === 'sales_doc' && r.lead_id === lead.id && r.totals && r.status !== 'cancelled');
  if (!docs.length) return null;
  const pick = (type) => docs.filter((d) => d.type === type).sort((a, b) => String(b.created_at || b.date).localeCompare(String(a.created_at || a.date)))[0];
  const d = pick('proforma') || pick('quotation');
  return d ? { value: d.totals.total, currency: d.currency, number: d.number, type: d.type } : null;
};

/** The lead, if the caller may see it; `edit` says whether they may change its order. */
const leadFor = (req) => {
  const lead = (dataStore.leads || []).find((l) => l.id === req.params.leadId);
  if (!lead || !isLeadInUserScope(lead, req.user)) return { lead: null };
  const owner = canManageAll(req.user);
  const edit = owner || (lead.assigned_to === req.user.id && req.user?.permissions?.can_update !== false);
  return { lead, owner, edit };
};

/** activity = [short title, detail] for the lead's history */
const save = (lead, order, req, activity) => {
  lead.order = { ...order, updated_at: nowIso() };
  lead.updated_at = nowIso();
  dbSync.saveLead(lead);
  if (activity) {
    const act = {
      id: generateId('act'), type: 'order', title: activity[0], description: activity[1],
      lead_id: lead.id, user_id: req.user.id, duration_minutes: null, timestamp: nowIso(),
    };
    dataStore.activities.unshift(act);
    dbSync.saveActivity(act);
  }
};

/** GET /orders/:leadId */
const getOrder = async (req, res) => {
  const { lead, edit, owner } = leadFor(req);
  if (!lead) return ApiResponse.error(res, 'Lead not found', 404);
  return ApiResponse.success(res, { ...view(lead), can_edit: Boolean(edit), can_delete: Boolean(owner), statuses: STATUSES, suggested: lead.order ? null : suggestion(lead) });
};

/** PUT /orders/:leadId  { value, currency, status, due_date } */
const saveOrder = async (req, res) => {
  const { lead, edit, owner } = leadFor(req);
  if (!lead) return ApiResponse.error(res, 'Lead not found', 404);
  if (!edit) return ApiResponse.error(res, 'Only the owner or the person this lead is given to can change its order.', 403);
  const b = req.body || {};
  const prev = lead.order || { payments: [] };
  const next = { ...prev, payments: Array.isArray(prev.payments) ? prev.payments : [] };

  if (b.value !== undefined) {
    const v = Number(b.value);
    if (!Number.isFinite(v) || v < 0 || v > MAX_VALUE) return ApiResponse.error(res, 'Enter the order value as a number', 400);
    next.value = round2(v);
  }
  if (b.currency !== undefined) {
    const c = cleanCurrency(b.currency);
    if (c.length !== 3) return ApiResponse.error(res, 'Choose the currency', 400);
    if (next.payments.length && prev.currency && c !== prev.currency) return ApiResponse.error(res, 'The currency cannot change after a payment is added', 400);
    next.currency = c;
  }
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return ApiResponse.error(res, 'Choose a status from the list', 400);
    next.status = b.status;
  }
  if (b.due_date !== undefined) {
    if (b.due_date !== '' && b.due_date !== null && !isDay(b.due_date)) return ApiResponse.error(res, 'Choose the due date', 400);
    next.due_date = b.due_date || '';
    if (next.due_date !== prev.due_date) delete next.late_notified_on; // a new date starts the reminders again
  }
  if (!next.currency) next.currency = 'USD';
  if (!next.status) next.status = 'Order confirmed';

  const changes = [];
  if (next.value !== prev.value) changes.push(`value ${money(next.value, next.currency)}`);
  if (next.status !== prev.status) changes.push(`status ${next.status}`);
  if (next.due_date !== prev.due_date) changes.push(next.due_date ? `balance due ${next.due_date}` : 'no due date');
  save(lead, next, req, changes.length ? ['Order updated', changes.join(', ')] : null);
  return ApiResponse.success(res, { ...view(lead), can_edit: true, can_delete: Boolean(owner), statuses: STATUSES, suggested: null }, 'Order saved');
};

/** POST /orders/:leadId/payments  { amount, date, note } */
const addPayment = async (req, res) => {
  const { lead, edit, owner } = leadFor(req);
  if (!lead) return ApiResponse.error(res, 'Lead not found', 404);
  if (!edit) return ApiResponse.error(res, 'Only the owner or the person this lead is given to can add a payment.', 403);
  const o = lead.order;
  if (!o || !(Number(o.value) > 0)) return ApiResponse.error(res, 'Save the order value first', 400);
  const payments = Array.isArray(o.payments) ? o.payments : [];
  if (payments.length >= MAX_PAYMENTS) return ApiResponse.error(res, 'This order already has 100 payments', 400);
  const b = req.body || {};
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_VALUE) return ApiResponse.error(res, 'Enter the amount received', 400);
  const date = b.date || istToday();
  if (!isDay(date)) return ApiResponse.error(res, 'Choose the date the money came', 400);
  const p = {
    id: generateId('pay'), amount: round2(amount), date, note: String(b.note || '').trim().slice(0, 200),
    by_id: req.user.id, by_name: req.user.name || 'User', at: nowIso(),
  };
  const next = { ...o, payments: [...payments, p] };
  const received = next.payments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  // Fully paid: the status follows by itself
  if (received >= Number(next.value) - 0.005) next.status = 'Paid';
  else if (next.status === 'Order confirmed' || next.status === 'PI sent') next.status = 'Advance received';
  save(lead, next, req, [`Payment received: ${money(p.amount, next.currency)}`, `Received on ${date}${p.note ? ` · ${p.note}` : ''}`]);
  return ApiResponse.success(res, { ...view(lead), can_edit: true, can_delete: Boolean(owner), statuses: STATUSES, suggested: null }, 'Payment added');
};

/** DELETE /orders/:leadId/payments/:paymentId (owner only) */
const deletePayment = async (req, res) => {
  const { lead, owner } = leadFor(req);
  if (!lead) return ApiResponse.error(res, 'Lead not found', 404);
  if (!owner) return ApiResponse.error(res, 'Only the company owner can delete a payment.', 403);
  const o = lead.order || {};
  const payments = Array.isArray(o.payments) ? o.payments : [];
  const p = payments.find((x) => x.id === req.params.paymentId);
  if (!p) return ApiResponse.error(res, 'Payment not found', 404);
  const next = { ...o, payments: payments.filter((x) => x.id !== p.id) };
  if (next.status === 'Paid') next.status = 'Shipped';
  save(lead, next, req, [`Payment removed: ${money(p.amount, o.currency)}`, `The payment of ${p.date} was deleted`]);
  return ApiResponse.success(res, { ...view(lead), can_edit: true, can_delete: true, statuses: STATUSES, suggested: null }, 'Payment removed');
};

/** GET /orders/summary -> money still to come, per currency, for the leads the caller can see. */
const summary = async (req, res) => {
  const per = {};
  const late = [];
  (dataStore.leads || []).forEach((l) => {
    if (!l.order || !isLeadInUserScope(l, req.user)) return;
    const v = view(l);
    if (!(v.value > 0)) return;
    const c = per[v.currency] || (per[v.currency] = { currency: v.currency, orders: 0, value: 0, received: 0, balance: 0, late: 0, late_amount: 0 });
    c.orders += 1; c.value += v.value; c.received += v.received; c.balance += v.balance;
    if (v.late) {
      c.late += 1; c.late_amount += v.balance;
      late.push({ lead_id: l.id, company: l.company_name || l.name || 'Lead', balance: v.balance, currency: v.currency, due_date: v.due_date, days_late: v.days_late });
    }
  });
  const currencies = Object.values(per).map((c) => ({ ...c, value: round2(c.value), received: round2(c.received), balance: round2(c.balance), late_amount: round2(c.late_amount) }))
    .sort((a, b) => b.balance - a.balance);
  late.sort((a, b) => b.days_late - a.days_late);
  return ApiResponse.success(res, { currencies, late: late.slice(0, 10), late_count: late.length });
};

/* ------------------------------------------------------------------ */
/* Late payment reminders                                              */
/* ------------------------------------------------------------------ */

const notify = (userId, ownerId, lead, title, message) => {
  const u = userById(userId);
  const notif = {
    id: generateId('notif'), target: 'specific_user', target_user_id: userId, target_name: u ? u.name : '', owner_id: ownerId,
    title, message, type: 'warning', priority: 'high', kind: 'payment_late', lead_id: lead.id,
    created_at: nowIso(), created_by: 'Order & Payment', read_by: [],
  };
  dataStore.notifications.unshift(notif);
  dbSync.saveNotification(notif);
  try { require('../services/push.service').sendToUser(userId, { title, body: message, tab: 'leads', tag: `pay-${lead.id}` }).catch(() => {}); } catch { /* push is optional */ }
};

/** Once a day per order: tell the assignee and the owner about a late balance. Returns how many orders were reminded. */
const remindLate = () => {
  const today = istToday();
  let n = 0;
  (dataStore.leads || []).forEach((l) => {
    if (!l.order) return;
    const v = view(l);
    if (!v.late || l.order.late_notified_on === today) return;
    const who = userById(l.assigned_to) || userById(l.created_by_id);
    const ownerId = l.owner_id || (who ? getTenantContext(who).ownerId : null);
    const to = [...new Set([l.assigned_to, ownerId].filter((id) => id && userById(id)))];
    if (!to.length) return;
    const name = l.company_name || l.name || 'A buyer';
    const title = `Payment late: ${name}`;
    const message = `${money(v.balance, v.currency)} was due on ${v.due_date} (${v.days_late} day${v.days_late === 1 ? '' : 's'} late).`;
    to.forEach((id) => notify(id, ownerId, l, title, message));
    l.order = { ...l.order, late_notified_on: today };
    dbSync.saveLead(l);
    n += 1;
  });
  return n;
};

let timer = null;
const startPaymentReminders = () => {
  if (timer) return;
  const every = Number(process.env.PAYMENT_REMINDER_TICK_MS) || 60 * 60 * 1000;
  const run = () => {
    // From 10:00 India time, so nobody gets a reminder at night
    const h = new Date(Date.now() + 330 * 60000).getUTCHours();
    if (h >= 10 || process.env.NODE_ENV === 'test') { try { remindLate(); } catch (e) { console.error('[orders] reminder failed:', e.message); } }
  };
  timer = setInterval(run, every);
  if (timer.unref) timer.unref();
};

module.exports = { getOrder, saveOrder, addPayment, deletePayment, summary, startPaymentReminders, _internal: { remindLate, view, istToday, STATUSES } };
