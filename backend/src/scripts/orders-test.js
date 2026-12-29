/**
 * Tests: Order & Payment tracker (order on a won lead, payments, balance, late reminders, who may change it, summary).
 *   node src/scripts/orders-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'orders_test_secret';

const http = require('http');

const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const u = Date.now();
const dayOffset = (n) => new Date(Date.now() + 330 * 60000 + n * 86400000).toISOString().slice(0, 10);

(async () => {
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const orders = require('../controllers/orders.controller');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, token, body) => {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  const reg = async (name) => {
    const r = await call('POST', '/auth/register', null, { name, email: `${name.toLowerCase()}${u}@t.com`, password: 'Owner123', company_name: `${name} Exports` });
    return { token: r.data.data.token, id: r.data.data.user.id };
  };
  const A = await reg('Ravi');
  const B = await reg('Bina');
  const st = (await call('POST', '/admin/users', A.token, { name: 'Sona', email: `sona${u}@t.com`, password: 'Staff123' })).data.data;
  const ST = (await call('POST', '/auth/login', null, { email: `sona${u}@t.com`, password: 'Staff123' })).data.data.token;
  const st2 = (await call('POST', '/admin/users', A.token, { name: 'Mohan', email: `mohan${u}@t.com`, password: 'Staff123', data_scope: 'all' })).data.data;
  const ST2 = (await call('POST', '/auth/login', null, { email: `mohan${u}@t.com`, password: 'Staff123' })).data.data.token;

  const mk = await call('POST', '/leads', A.token, { name: 'Gulf Spice Trading', contact_person: 'Ahmed Khan', phone: '+971500000001', country: 'United Arab Emirates', stage: 'Closed Won', assigned_to: st.id, follow_up_date: dayOffset(1), today_remarks: 'Order confirmed', next_follow_up_action: 'Send PI' });
  const lead = mk.data && mk.data.data;
  if (!lead) { console.error('lead create failed', mk.status, JSON.stringify(mk.data)); process.exit(1); }
  const L = lead.id;

  // 1. Empty order
  const g0 = await call('GET', `/orders/${L}`, A.token);
  rec('OR-01', 'Owner', 'A won lead with no order yet: empty order, owner may edit and delete', 'exists=false value=0 can_edit can_delete', `${g0.status} ${g0.data?.data?.exists} ${g0.data?.data?.value} ${g0.data?.data?.can_edit} ${g0.data?.data?.can_delete}`,
    g0.status === 200 && g0.data.data.exists === false && g0.data.data.value === 0 && g0.data.data.can_edit && g0.data.data.can_delete);

  // 2. Payment before an order value
  const p0 = await call('POST', `/orders/${L}/payments`, A.token, { amount: 100 });
  rec('OR-02', 'Owner', 'A payment cannot be added before the order value is saved', '400', p0.status, p0.status === 400);

  // 3. Save order
  const s1 = await call('PUT', `/orders/${L}`, A.token, { value: 10000, currency: 'usd', status: 'PI sent', due_date: dayOffset(20) });
  const o1 = s1.data?.data || {};
  rec('OR-03', 'Owner', 'Owner saves order value 10,000 USD, PI sent, balance due in 20 days', 'value 10000 USD balance 10000 not late', `${s1.status} ${o1.value} ${o1.currency} ${o1.balance} late=${o1.late}`,
    s1.status === 200 && o1.value === 10000 && o1.currency === 'USD' && o1.balance === 10000 && o1.late === false && o1.status === 'PI sent');

  // 4. Bad input
  const bad = await Promise.all([
    call('PUT', `/orders/${L}`, A.token, { value: -5 }),
    call('PUT', `/orders/${L}`, A.token, { status: 'Lost in sea' }),
    call('PUT', `/orders/${L}`, A.token, { due_date: '31-02-2027' }),
    call('POST', `/orders/${L}/payments`, A.token, { amount: 0 }),
  ]);
  rec('OR-04', 'Owner', 'Wrong value, status, date or a zero payment are refused', '400 x4', bad.map((x) => x.status).join(','), bad.every((x) => x.status === 400));

  // 5. Advance by assigned staff
  const p1 = await call('POST', `/orders/${L}/payments`, ST, { amount: 3000, date: dayOffset(-1), note: 'Advance 30%' });
  const o2 = p1.data?.data || {};
  rec('OR-05', 'Staff (assigned)', 'The staff member the lead is given to adds a 3,000 advance: balance 7,000, status moves to Advance received, staff cannot delete', 'received 3000 balance 7000 Advance received can_delete=false', `${p1.status} ${o2.received} ${o2.balance} ${o2.status} ${o2.can_delete}`,
    p1.status === 200 && o2.received === 3000 && o2.balance === 7000 && o2.status === 'Advance received' && o2.can_delete === false);

  // 6. Currency locked after a payment
  const cur = await call('PUT', `/orders/${L}`, A.token, { currency: 'EUR' });
  rec('OR-06', 'Owner', 'The currency cannot change once a payment is recorded', '400', cur.status, cur.status === 400);

  // 7. Other staff (sees all leads but not assigned) can read, not change
  const r7 = await call('GET', `/orders/${L}`, ST2);
  const w7 = await call('POST', `/orders/${L}/payments`, ST2, { amount: 10 });
  const d7 = await call('DELETE', `/orders/${L}/payments/${o2.payments[0].id}`, ST);
  rec('OR-07', 'Other staff / Staff', 'Staff not given the lead can see the order but not add payments; staff cannot delete a payment', '200 can_edit=false / 403 / 403', `${r7.status} ${r7.data?.data?.can_edit} / ${w7.status} / ${d7.status}`,
    r7.status === 200 && r7.data.data.can_edit === false && w7.status === 403 && d7.status === 403);

  // 8. Other company
  const x8 = await call('GET', `/orders/${L}`, B.token);
  const y8 = await call('PUT', `/orders/${L}`, B.token, { value: 1 });
  rec('OR-08', 'Other company', 'Another company cannot see or change this order', '404 / 404', `${x8.status} / ${y8.status}`, x8.status === 404 && y8.status === 404);

  // 9. Normal lead update cannot overwrite the order
  await call('PUT', `/leads/${L}`, A.token, { order: { value: 1, payments: [] }, today_remarks: 'Shipment booked' });
  const g9 = await call('GET', `/orders/${L}`, A.token);
  rec('OR-09', 'Owner', 'Saving the lead form does not touch the order (it has its own routes)', 'value 10000 received 3000', `${g9.data?.data?.value} ${g9.data?.data?.received}`, g9.data.data.value === 10000 && g9.data.data.received === 3000);

  // 10. Late reminder: once a day, to the assignee and the owner
  await call('PUT', `/orders/${L}`, A.token, { due_date: dayOffset(-3), status: 'Shipped' });
  const before = dataStore.notifications.filter((n) => n.kind === 'payment_late' && n.lead_id === L).length;
  const n1 = orders._internal.remindLate();
  const n2 = orders._internal.remindLate();
  const notes = dataStore.notifications.filter((n) => n.kind === 'payment_late' && n.lead_id === L);
  const g10 = (await call('GET', `/orders/${L}`, A.token)).data.data;
  rec('OR-10', 'System', 'Balance 3 days past due: the order shows late; Sona and Ravi each get ONE bell notification today (second run sends none)', 'late 3 days, 2 notes, 2nd run 0',
    `late=${g10.late} days=${g10.days_late} notes=${notes.length - before} runs=${n1}/${n2} to=${notes.map((n) => n.target_user_id === st.id ? 'staff' : n.target_user_id === A.id ? 'owner' : '?').join('+')}`,
    g10.late && g10.days_late === 3 && notes.length - before === 2 && n1 >= 1 && n2 === 0 && notes.some((n) => n.target_user_id === st.id) && notes.some((n) => n.target_user_id === A.id) && /USD 7,000/.test(notes[0].message));

  // 11. Staff sees the reminder in the bell
  const bell = await call('GET', '/notifications', ST);
  const bellList = Array.isArray(bell.data?.data) ? bell.data.data : bell.data?.data?.notifications || bell.data?.data?.items || [];
  rec('OR-11', 'Staff', 'The late payment shows in Sona\'s bell', 'listed', bellList.some((n) => n.kind === 'payment_late' || /Payment late/.test(n.title || '')), bellList.some((n) => n.kind === 'payment_late' || /Payment late/.test(n.title || '')));

  // 12. Summary
  const sm = await call('GET', '/orders/summary', A.token);
  const usd = (sm.data?.data?.currencies || []).find((c) => c.currency === 'USD') || {};
  const smB = await call('GET', '/orders/summary', B.token);
  rec('OR-12', 'Owner / Other company', 'Analytics card: owner sees USD 7,000 due, 1 late; another company sees nothing', 'balance 7000 late 1 / empty',
    `${usd.balance} late=${usd.late} list=${sm.data?.data?.late?.length} ${sm.data?.data?.late?.[0]?.company} / ${smB.data?.data?.currencies?.length}`,
    usd.balance === 7000 && usd.late === 1 && sm.data.data.late[0].company === 'Gulf Spice Trading' && smB.data.data.currencies.length === 0);

  // 13. Final payment -> Paid, no more reminders
  const p13 = await call('POST', `/orders/${L}/payments`, A.token, { amount: 7000, note: 'Balance' });
  const o13 = p13.data?.data || {};
  const lead13 = dataStore.leads.find((l) => l.id === L);
  lead13.order.late_notified_on = '2000-01-01';
  const n13 = orders._internal.remindLate();
  rec('OR-13', 'Owner', 'Balance paid: status Paid, balance 0, not late, no reminder', 'Paid 0 late=false', `${p13.status} ${o13.status} ${o13.balance} late=${o13.late} reminded=${n13}`,
    p13.status === 200 && o13.status === 'Paid' && o13.balance === 0 && o13.paid && !o13.late && n13 === 0);

  // 14. Owner deletes a payment
  const d14 = await call('DELETE', `/orders/${L}/payments/${o13.payments[0].id}`, A.token);
  const o14 = d14.data?.data || {};
  rec('OR-14', 'Owner', 'Owner deletes the last payment: balance comes back, status no longer Paid', 'balance 7000, not Paid', `${d14.status} ${o14.balance} ${o14.status}`,
    d14.status === 200 && o14.balance === 7000 && o14.status !== 'Paid');

  // 15. Suggested value from a proforma
  const mk2 = await call('POST', '/leads', A.token, { name: 'Lopez Imports SA', contact_person: 'Maria Lopez', phone: '+34611222333', country: 'Spain', stage: 'Closed Won', follow_up_date: dayOffset(1), today_remarks: 'Won', next_follow_up_action: 'Send PI' });
  const L2 = mk2.data.data.id;
  dataStore.waRecords.push({ id: `sdc_t${u}`, kind: 'sales_doc', owner_id: A.id, type: 'proforma', number: 'PI-0007', lead_id: L2, currency: 'EUR', totals: { subtotal: 4200, total: 4500 }, status: 'sent', created_at: new Date().toISOString() });
  const g15 = (await call('GET', `/orders/${L2}`, A.token)).data.data;
  rec('OR-15', 'Owner', 'A lead with a proforma suggests its total as the order value', 'EUR 4500 PI-0007', `${g15.suggested?.currency} ${g15.suggested?.value} ${g15.suggested?.number}`,
    g15.suggested && g15.suggested.value === 4500 && g15.suggested.currency === 'EUR' && g15.suggested.number === 'PI-0007');

  // 16. Activity history
  const acts = dataStore.activities.filter((a) => a.lead_id === L && a.type === 'order').map((a) => a.title);
  rec('OR-16', 'Owner', 'Order changes and payments are written to the lead\'s activity history', 'saved / payment / removed', acts.length,
    acts.some((t) => /Order updated/.test(t)) && acts.some((t) => /Payment received: USD 3,000/.test(t)) && acts.some((t) => /Payment removed/.test(t)));

  server.close();
  console.table(results.map(({ id, who, result, actual }) => ({ id, who, result, actual: actual.slice(0, 90) })));
  const failed = results.filter((r) => r.result !== 'PASS');
  console.log(`\nOrder & Payment: ${results.length - failed.length}/${results.length} passed`);
  failed.forEach((f) => console.log(`FAIL ${f.id}: ${f.scenario}\n  expected: ${f.expected}\n  actual:   ${f.actual}`));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
