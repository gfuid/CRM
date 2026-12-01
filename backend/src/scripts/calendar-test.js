/**
 * Tests: Team calendar (who sees what, calendar entries, Google / Outlook iCal feed, repeat rules, push reminder).
 * Google is not called: fetch() to calendar.google.com returns a sample .ics file.
 *   node src/scripts/calendar-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'calendar_test_secret';
process.env.CALENDAR_SYNC_DISABLED = 'true';

const http = require('http');

const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const u = Date.now();

const { todayISO } = require('../utils/access');
const today = todayISO();
const shift = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ymd = (iso) => iso.replace(/-/g, '');

// A Google calendar with a one-off meeting, a weekly repeat with one day skipped, and an all-day trip
const SECRET = `https://calendar.google.com/calendar/ical/sona${u}%40gmail.com/private-0123456789abcdef0123456789abcdef/basic.ics`;
let feedCalls = 0;
let feedStatus = 200;
const ICS = () => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'X-WR-TIMEZONE:Asia/Kolkata',
  'BEGIN:VEVENT', 'UID:meet-1@google.com', `DTSTART;TZID=Asia/Kolkata:${ymd(today)}T113000`, `DTEND;TZID=Asia/Kolkata:${ymd(today)}T123000`,
  'SUMMARY:Zoom with Al Noor\\, Dubai', 'LOCATION:Zoom', 'DESCRIPTION:private notes that must not be stored', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:standup@google.com', `DTSTART:${ymd(shift(-14))}T033000Z`, `DTEND:${ymd(shift(-14))}T034500Z`, 'RRULE:FREQ=DAILY;INTERVAL=7', `EXDATE:${ymd(shift(7))}T033000Z`, 'SUMMARY:Weekly standup', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:trip@google.com', `DTSTART;VALUE=DATE:${ymd(shift(3))}`, `DTEND;VALUE=DATE:${ymd(shift(5))}`, 'SUMMARY:Gulfood trip', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:gone@google.com', `DTSTART:${ymd(shift(1))}T050000Z`, 'SUMMARY:Cancelled call', 'STATUS:CANCELLED', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  const s = String(url);
  if (s.startsWith('https://calendar.google.com/')) {
    feedCalls += 1;
    if (feedStatus !== 200) return new Response('nope', { status: feedStatus });
    if (s !== SECRET) return new Response('<html>not found</html>', { status: 404 });
    return new Response(ICS(), { status: 200, headers: { 'Content-Type': 'text/calendar' } });
  }
  return realFetch(url, opts);
};

(async () => {
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const calCtl = require('../controllers/calendar.controller');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, token, body) => {
    const res = await realFetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  const reg = async (name) => {
    const r = await call('POST', '/auth/register', null, { name, email: `${name.toLowerCase()}${u}@t.com`, password: 'Owner123', company_name: `${name} Exports` });
    return { token: r.data.data.token, id: r.data.data.user.id };
  };
  const A = await reg('Ravi');
  const B = await reg('Bina');
  const s1 = (await call('POST', '/admin/users', A.token, { name: 'Sona', email: `sona${u}@t.com`, password: 'Staff123' })).data.data;
  const s2 = (await call('POST', '/admin/users', A.token, { name: 'Mohan', email: `mohan${u}@t.com`, password: 'Staff123' })).data.data;
  const bs = (await call('POST', '/admin/users', B.token, { name: 'Bala', email: `bala${u}@t.com`, password: 'Staff123' })).data.data;
  for (const s of [s1, s2]) await call('PATCH', `/admin/users/${s.id}`, A.token, { permissions: { view_tasks: true, view_followup: true, view_leads: true } });
  const S1 = (await call('POST', '/auth/login', null, { email: `sona${u}@t.com`, password: 'Staff123' })).data.data.token;
  const S2 = (await call('POST', '/auth/login', null, { email: `mohan${u}@t.com`, password: 'Staff123' })).data.data.token;
  const range = `?from=${shift(-3)}&to=${shift(20)}`;
  const items = async (token, extra = '') => {
    const r = await call('GET', `/calendar${range}${extra}`, token);
    return { status: r.status, list: (r.data && r.data.data && r.data.data.items) || [], data: r.data && r.data.data };
  };

  // Work that already exists in the CRM
  const t1 = (await call('POST', '/tasks', A.token, { title: 'Book container for Sona', assigned_to: s1.id, due_date: today, deadline_time: '15:00' })).data.data;
  const t2 = (await call('POST', '/tasks', A.token, { title: 'Mohan: send samples', assigned_to: s2.id, due_date: shift(1) })).data.data;
  const leadRes = (await call('POST', '/leads', S1, { company_name: 'Saigon Feed Mill', country: 'Vietnam', contacts: [{ name: 'Tran', phone: '+84 90 111 2222' }], follow_up_date: shift(2), follow_up_time: '10:30', next_follow_up_action: 'Send CIF price', today_remarks: 'First call done' }));
  if (!leadRes.data || !leadRes.data.data) console.log('LEAD', leadRes.status, JSON.stringify(leadRes.data));
  const lead = leadRes.data.data || {};
  const fu = (await call('POST', '/followup', A.token, { client_name: 'Lagos Agro', scheduled_date: shift(1), scheduled_time: '4:30 PM', assigned_to: s2.id, agenda: 'Price follow-up' })).data.data;

  // 1. Who sees what
  const sona = await items(S1);
  const sonaIds = sona.list.map((i) => i.id);
  rec('CA-01', 'Staff', 'Staff see their own task (with time) and lead call, and nothing of other staff', 'task 15:00 + lead 10:30, no Mohan items, 1 member', `${sona.status} ${sona.list.map((i) => `${i.source}@${i.time}`).join(',')} members=${sona.data?.members?.length}`,
    sona.status === 200 && sona.list.some((i) => i.id === `task:${t1.id}` && i.time === '15:00' && i.date === today) && sona.list.some((i) => i.id === `lead:${lead.id}` && i.time === '10:30')
    && !sonaIds.includes(`task:${t2.id}`) && !sonaIds.includes(`fu:${fu.id}`) && sona.data.members.length === 1);
  const owner = await items(A.token);
  const fuItem = owner.list.find((i) => i.id === `fu:${fu.id}`);
  rec('CA-02', 'Owner', 'The owner sees everyone\'s items in one calendar, each with the person; "4:30 PM" becomes 16:30', 'Sona task + Mohan task + Mohan follow-up 16:30 + Sona lead', `${owner.list.map((i) => `${i.source}:${i.user_id === s1.id ? 'Sona' : i.user_id === s2.id ? 'Mohan' : '?'}`).join(',')} fu=${fuItem && fuItem.time}`,
    owner.list.some((i) => i.id === `task:${t1.id}` && i.user_id === s1.id) && owner.list.some((i) => i.id === `task:${t2.id}` && i.user_id === s2.id) && fuItem && fuItem.time === '16:30' && fuItem.user_id === s2.id
    && owner.list.some((i) => i.id === `lead:${lead.id}` && i.user_id === s1.id) && owner.data.members.length >= 3);
  const onlyMohan = await items(A.token, `&user=${s2.id}`);
  const foreign = await call('GET', `/calendar${range}&user=${bs.id}`, A.token);
  const staffAsk = await items(S1, `&user=${s2.id}`);
  rec('CA-03', 'Owner / Staff', 'Owner can filter to one person; not to another company\'s staff; staff cannot ask for someone else', 'only Mohan / 404 / still only Sona', `${[...new Set(onlyMohan.list.map((i) => i.user_id))].join(',') === s2.id} / ${foreign.status} / ${[...new Set(staffAsk.list.map((i) => i.user_id))].join(',') === s1.id}`,
    onlyMohan.list.length > 0 && onlyMohan.list.every((i) => i.user_id === s2.id) && foreign.status === 404 && staffAsk.list.length > 0 && staffAsk.list.every((i) => i.user_id === s1.id));
  await call('PATCH', `/admin/users/${s1.id}`, A.token, { permissions: { view_tasks: false, view_followup: true, view_leads: true } });
  const noTasks = await items(S1);
  await call('PATCH', `/admin/users/${s1.id}`, A.token, { permissions: { view_tasks: true, view_followup: true, view_leads: true } });
  rec('CA-04', 'Staff', 'If the owner switched Tasks off for a staff member, tasks are not shown on their calendar either', 'no task items', noTasks.list.map((i) => i.source).join(','), noTasks.status === 200 && !noTasks.list.some((i) => i.source === 'task'));

  // 2. Calendar entries
  const e1 = await call('POST', '/calendar/events', S1, { title: 'Visit cold store', date: shift(1), start_time: '09:00', end_time: '10:00', location: 'Kochi' });
  const e1Other = await call('POST', '/calendar/events', S1, { title: 'x', date: shift(1), start_time: '09:00', user_id: s2.id });
  const eOwner = await call('POST', '/calendar/events', A.token, { title: 'Review with Ravi', date: shift(2), all_day: true, user_id: s2.id });
  const eTrip = await call('POST', '/calendar/events', A.token, { title: 'Owner on leave', date: shift(4), end_date: shift(6), all_day: true });
  rec('CA-05', 'Staff / Owner', 'Staff add entries to their own calendar only; the owner can add to a staff calendar and add multi-day entries', '201 / 403 / 201 / 201', `${e1.status} / ${e1Other.status} / ${eOwner.status} / ${eTrip.status}`, e1.status === 201 && e1Other.status === 403 && eOwner.status === 201 && eTrip.status === 201 && eTrip.data.data.end_date === shift(6));
  const bad = await Promise.all([
    call('POST', '/calendar/events', S1, { title: '', date: shift(1), start_time: '09:00' }),
    call('POST', '/calendar/events', S1, { title: 'x', date: 'tomorrow', start_time: '09:00' }),
    call('POST', '/calendar/events', S1, { title: 'x', date: shift(1) }),
    call('POST', '/calendar/events', S1, { title: 'x', date: shift(1), start_time: '11:00', end_time: '10:00' }),
    call('POST', '/calendar/events', S1, { title: 'x', date: shift(5), end_date: shift(1), all_day: true }),
    call('GET', `/calendar?from=${shift(0)}&to=${shift(200)}`, A.token),
  ]);
  rec('CA-06', 'Server', 'Bad entries are refused: no title, bad date, no time, end before start, end date before start, range too long', 'all 400', bad.map((r) => r.status).join(','), bad.every((r) => r.status === 400));
  const mohan = await items(S2);
  const ownerAdded = mohan.list.find((i) => i.ref_id === eOwner.data.data.id);
  const s2Edit = await call('PUT', `/calendar/events/${eOwner.data.data.id}`, S2, { title: 'changed' });
  const s2EditSona = await call('PUT', `/calendar/events/${e1.data.data.id}`, S2, { title: 'hack' });
  const s2DelSona = await call('DELETE', `/calendar/events/${e1.data.data.id}`, S2);
  rec('CA-07', 'Staff', 'An entry the owner put on Mohan\'s calendar shows for him (read-only); he cannot change it or touch Sona\'s entries', 'shown, editable=false / 403 / 404 / 404', `${Boolean(ownerAdded)} ${ownerAdded && ownerAdded.editable} / ${s2Edit.status} / ${s2EditSona.status} / ${s2DelSona.status}`,
    ownerAdded && ownerAdded.editable === false && s2Edit.status === 403 && s2EditSona.status === 404 && s2DelSona.status === 404 && !mohan.list.some((i) => i.ref_id === e1.data.data.id));
  const upd = await call('PUT', `/calendar/events/${e1.data.data.id}`, S1, { start_time: '09:30', end_time: '10:30' });
  const ownerUpd = await call('PUT', `/calendar/events/${e1.data.data.id}`, A.token, { note: 'Owner note' });
  const trip = (await items(A.token, `&user=${A.id}`)).list.find((i) => i.ref_id === eTrip.data.data.id);
  rec('CA-08', 'Staff / Owner', 'Staff edit their own entry; the owner can edit any staff entry; a multi-day entry keeps its end date', '200 09:30 / 200 note / end_date', `${upd.status} ${upd.data?.data?.start_time} / ${ownerUpd.status} ${ownerUpd.data?.data?.note} / ${trip && trip.end_date}`,
    upd.status === 200 && upd.data.data.start_time === '09:30' && ownerUpd.status === 200 && ownerUpd.data.data.note === 'Owner note' && ownerUpd.data.data.title === 'Visit cold store' && trip && trip.end_date === shift(6));

  // 3. Google Calendar (secret iCal address)
  const badUrls = await Promise.all([
    call('POST', '/calendar/feed', S1, { url: 'http://calendar.google.com/calendar/ical/x/private-abc/basic.ics' }),
    call('POST', '/calendar/feed', S1, { url: 'https://evil.example.com/cal.ics' }),
    call('POST', '/calendar/feed', S1, { url: 'https://127.0.0.1/calendar/ical/x/private-a/basic.ics' }),
    call('POST', '/calendar/feed', S1, { url: `https://calendar.google.com/calendar/ical/sona${u}%40gmail.com/public/basic.ics` }),
    call('POST', '/calendar/feed', S1, { url: 'not a url' }),
  ]);
  const callsBefore = feedCalls;
  rec('CA-09', 'Staff', 'Only https Google / Outlook secret addresses are accepted; nothing else is fetched', 'all 400, no download', `${badUrls.map((r) => r.status).join(',')} fetched=${feedCalls} public-hint=${/private/.test(badUrls[3].data?.message || '')}`,
    badUrls.every((r) => r.status === 400) && callsBefore === 0 && /private/.test(badUrls[3].data.message));
  const wrong = await call('POST', '/calendar/feed', S1, { url: SECRET.replace('0123456789abcdef0123', 'ffffffffffffffffffff') });
  const conn = await call('POST', '/calendar/feed', S1, { url: `webcal://${SECRET.slice(8)}` });
  const stored = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  rec('CA-10', 'Staff', 'A wrong secret address shows a clear error; the right one connects (webcal:// too) and is saved encrypted, never returned', '400 / 200 N events / encrypted', `${wrong.status} / ${conn.status} ${conn.data?.data?.events} / ${stored && !JSON.stringify(stored).includes('private-0123') && String(stored.url_enc).startsWith('enc:')} returned=${JSON.stringify(conn.data).includes('private-')}`,
    wrong.status === 400 && conn.status === 200 && conn.data.data.connected && conn.data.data.events >= 3 && stored && String(stored.url_enc).startsWith('enc:') && !JSON.stringify(stored).includes('private-0123') && !JSON.stringify(conn.data).includes('private-'));
  rec('CA-11', 'Server', 'Descriptions from Google are not stored; cancelled events are skipped', 'no description text, no cancelled', `${JSON.stringify(stored.events).includes('private notes')} ${stored.events.some((e) => /Cancelled/.test(e.title))}`,
    !JSON.stringify(stored.events).includes('private notes') && !stored.events.some((e) => /Cancelled/.test(e.title)));
  const sonaG = (await items(S1)).list.filter((i) => i.source === 'google');
  const zoom = sonaG.find((i) => /Zoom with Al Noor, Dubai/.test(i.title));
  const standups = sonaG.filter((i) => i.title === 'Weekly standup').map((i) => i.date);
  const tripG = sonaG.find((i) => i.title === 'Gulfood trip');
  rec('CA-12', 'Staff', 'Google events show on the staff calendar at the right local time; weekly repeat skips the removed week; all-day trip spans its days', `11:30-12:30 today; standups ${shift(0)},${shift(14)} not ${shift(7)}; trip ${shift(3)}..${shift(4)}`,
    `${zoom && `${zoom.date} ${zoom.time}-${zoom.end_time}`}; ${standups.join(',')}; ${tripG && `${tripG.date}..${tripG.end_date}`}`,
    zoom && zoom.date === today && zoom.time === '11:30' && zoom.end_time === '12:30' && zoom.location === 'Zoom'
    && standups.includes(shift(0)) && standups.includes(shift(14)) && !standups.includes(shift(7))
    && tripG && tripG.all_day && tripG.date === shift(3) && tripG.end_date === shift(4));
  const ownerG = (await items(A.token)).list.filter((i) => i.source === 'google');
  const mohanG = (await items(S2)).list.filter((i) => i.source === 'google');
  const ownerFeedMark = (await items(A.token)).data.feeds;
  rec('CA-13', 'Owner / other staff', 'The owner sees Sona\'s Google events under her name; Mohan sees none of them', 'owner >= 3 (Sona) / Mohan 0', `${ownerG.length} ${ownerG.every((i) => i.user_id === s1.id)} / ${mohanG.length} feeds=${Object.keys(ownerFeedMark || {}).length}`,
    ownerG.length >= 3 && ownerG.every((i) => i.user_id === s1.id) && mohanG.length === 0 && ownerFeedMark[s1.id] && ownerFeedMark[s1.id].connected);
  feedStatus = 404;
  const syncBad = await call('POST', '/calendar/feed/sync', S1);
  const keptEvents = (await items(S1)).list.filter((i) => i.source === 'google').length;
  feedStatus = 200;
  const syncOk = await call('POST', '/calendar/feed/sync', S1);
  rec('CA-14', 'Staff', 'If Google refuses the address later, the error is shown and the last saved events stay; a refresh works again', '502 + events kept / 200 no error', `${syncBad.status} kept=${keptEvents} / ${syncOk.status} err="${syncOk.data?.data?.last_error}"`,
    syncBad.status === 502 && /reset|copy/i.test(syncBad.data.message) && keptEvents >= 3 && syncOk.status === 200 && !syncOk.data.data.last_error);
  const tries = feedCalls;
  dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id).last_try = new Date(Date.now() - 20 * 60000).toISOString();
  const refreshed = await calCtl._internal.refreshAll();
  rec('CA-15', 'Server', 'The background job refreshes feeds older than 15 minutes (and only those)', '1 refreshed, 1 download', `${refreshed} ${feedCalls - tries}`, refreshed === 1 && feedCalls - tries === 1 && (await calCtl._internal.refreshAll()) === 0);

  // 4. Other company, super admin
  const bCal = await items(B.token);
  const bEdit = await call('PUT', `/calendar/events/${e1.data.data.id}`, B.token, { title: 'hack' });
  const bDel = await call('DELETE', `/calendar/events/${eTrip.data.data.id}`, B.token);
  rec('CA-16', 'Other company', 'Another company sees nothing of this company and cannot change or delete its entries', '0 items / 404 / 404', `${bCal.list.length} / ${bEdit.status} / ${bDel.status}`, bCal.status === 200 && bCal.list.length === 0 && bEdit.status === 404 && bDel.status === 404);
  const adm = await call('POST', '/auth/admin-login', null, { username: 'admin', password: process.env.ADMIN_PASSWORD });
  const admCal = await call('GET', '/calendar', adm.data?.data?.token);
  rec('CA-17', 'Super admin', 'The platform admin has no company calendar', '403', admCal.status, admCal.status === 403);

  // 5. Push reminder for an entry, disconnect, delete
  const push = require('../services/push.service');
  const now = Date.now();
  const at = new Date(now - 60000 + 330 * 60000).toISOString();
  dataStore.waRecords.push({ id: 'cal_push_test', kind: 'cal_event', owner_id: A.id, user_id: s1.id, title: 'Call Tran now', date: at.slice(0, 10), start_time: at.slice(11, 16), all_day: false, created_by: s1.id });
  const due = push.dueFor({ id: s1.id }, now).map((m) => m.key);
  rec('CA-18', 'Server', 'A calendar entry whose start time has come is sent as a phone / desktop reminder', 'cal:cal_push_test due', due.join(','), due.some((k) => k.startsWith('cal:cal_push_test:')));
  dataStore.waRecords = dataStore.waRecords.filter((r) => r.id !== 'cal_push_test');
  const off = await call('DELETE', '/calendar/feed', S1);
  const afterOff = (await items(A.token)).list.filter((i) => i.source === 'google').length;
  const del = await call('DELETE', `/calendar/events/${e1.data.data.id}`, S1);
  const gone = (await items(S1)).list.some((i) => i.ref_id === e1.data.data.id);
  rec('CA-19', 'Staff', 'Disconnecting removes the Google events (also from the owner\'s view); deleting an entry removes it', '200, 0 google / 200, gone', `${off.status} ${afterOff} / ${del.status} ${!gone}`, off.status === 200 && afterOff === 0 && !dataStore.waRecords.some((r) => r.kind === 'cal_feed' && r.user_id === s1.id) && del.status === 200 && !gone);
  const { normTime } = calCtl._internal;
  rec('CA-20', 'Server', 'Times typed in different ways are read the same', '14:30 / 00:15 / 12:00 / 09:05 / ""', ['2:30 PM', '12:15 am', '12:00 PM', '9:05', 'soon'].map(normTime).join(' / '),
    normTime('2:30 PM') === '14:30' && normTime('12:15 am') === '00:15' && normTime('12:00 PM') === '12:00' && normTime('9:05') === '09:05' && normTime('soon') === '');

  server.close();
  const failed = results.filter((r) => r.result === 'FAIL');
  console.table(results.map((r) => ({ ...r, scenario: r.scenario.slice(0, 70), actual: r.actual.slice(0, 90) })));
  for (const f of failed) console.log('FAILED', f.id, f.actual);
  console.log(`CALENDAR: ${results.length - failed.length} PASSED | ${failed.length} FAILED | TOTAL: ${results.length}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
