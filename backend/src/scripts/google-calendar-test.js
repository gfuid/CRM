/**
 * Tests: two-way Google Calendar ("Sign in with Google"). Google is replaced by an in-memory fake (fetch is intercepted).
 *   node src/scripts/google-calendar-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'gcal_test_secret';
process.env.CALENDAR_SYNC_DISABLED = 'true';
process.env.APP_URL = 'https://crm.example.test';
process.env.API_PUBLIC_URL = 'https://api.example.test';
const G = 'https://fake-google.test';
process.env.GOOGLE_OAUTH_DIALOG = `${G}/auth`;
process.env.GOOGLE_TOKEN_URL = `${G}/token`;
process.env.GOOGLE_CAL_API = `${G}/cal`;
process.env.GOOGLE_USERINFO_URL = `${G}/userinfo`;
process.env.GOOGLE_REVOKE_URL = `${G}/revoke`;
process.env.GOOGLE_TASKS_API = `${G}/tasks`;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;

const http = require('http');
const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const u = Date.now();
const { todayISO } = require('../utils/access');
const today = todayISO();
const shift = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// ---------------- Fake Google ----------------
const REFRESH = `1//refresh-${u}-secret`;
const google = {
  events: new Map(), // id -> event
  nextId: 1,
  revoked: [],
  tokenMode: 'ok', // ok | invalid_grant | no_scope
  calls: [],
  channels: [], // watch channels the CRM asked for
  stopped: [],
  // The person's other calendars (the main one is 'primary')
  calendars: [
    { id: 'priya.sales@gmail.com', primary: true, accessRole: 'owner', summary: 'priya.sales@gmail.com', backgroundColor: '#9fe1e7' },
    { id: 'family123@group.calendar.google.com', accessRole: 'owner', summary: 'Family (personal)', backgroundColor: '#f691b2' },
    { id: 'srilanka456@group.calendar.google.com', accessRole: 'owner', summary: 'Sri Lanka Business Travel', backgroundColor: '#7bd148' },
    { id: 'en.indian#holiday@group.v.calendar.google.com', accessRole: 'reader', summary: 'Holidays in India', backgroundColor: '#16a765' },
    { id: 'boss@gmail.com', accessRole: 'writer', summary: 'Ravi (shared with Priya)', backgroundColor: '#ff7537' },
  ],
  noWatch: new Set(['family123@group.calendar.google.com']), // like a holidays calendar: no change notices
  tasksGranted: false, // the person allowed Google Tasks
  // Google Tasks: due is a day (Google keeps no time); one task has no due date
  tasks: [
    { id: 't1', title: 'Send samples to Dubai', due: `${shift(1)}T00:00:00.000Z`, status: 'needsAction' },
    { id: 't2', title: 'Call the bank', due: `${shift(2)}T00:00:00.000Z`, status: 'completed' },
    { id: 't3', title: 'Someday idea', status: 'needsAction' },
  ],
};
const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks.readonly';
const addUserEvent = (summary, startIso, endIso, extra = {}, cal = 'primary') => {
  const id = `ev${google.nextId++}`;
  google.events.set(id, { id, status: 'confirmed', summary, start: { dateTime: startIso }, end: { dateTime: endIso }, ...extra, _cal: cal });
  return id;
};
const LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const s = String(url);
  if (!s.startsWith(G)) return realFetch(url, opts);
  const method = (opts.method || 'GET').toUpperCase();
  const path = s.slice(G.length);
  google.calls.push(`${method} ${path.split('?')[0]}`);
  if (path === '/token') {
    const p = new URLSearchParams(String(opts.body));
    if (p.get('client_id') !== 'cid.apps.googleusercontent.com' || p.get('client_secret') !== 'csecret') return json(401, { error: 'invalid_client' });
    if (google.tokenMode === 'invalid_grant') return json(400, { error: 'invalid_grant' });
    if (p.get('grant_type') === 'authorization_code') {
      if (p.get('code') !== 'good-code') return json(400, { error: 'invalid_grant' });
      if (p.get('redirect_uri') !== 'https://api.example.test/api/v1/calendar/google/callback') return json(400, { error: 'redirect_uri_mismatch' });
      const scope = google.tokenMode === 'no_scope' ? 'openid email' : google.tokenMode === 'no_list' ? 'openid email https://www.googleapis.com/auth/calendar.events' : `openid email https://www.googleapis.com/auth/calendar.events ${LIST_SCOPE}${google.tokenMode === 'tasks' ? ` ${TASKS_SCOPE}` : ''}`;
      if (google.tokenMode === 'tasks') google.tasksGranted = true;
      return json(200, { access_token: 'acc-1', refresh_token: REFRESH, expires_in: 3599, scope });
    }
    if (p.get('refresh_token') !== REFRESH) return json(400, { error: 'invalid_grant' });
    return json(200, { access_token: 'acc-2', expires_in: 3599 });
  }
  if (path === '/userinfo') return json(200, { email: 'priya.sales@gmail.com' });
  if (path === '/revoke') { google.revoked.push(new URLSearchParams(String(opts.body)).get('token')); return json(200, {}); }
  const auth = (opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
  if (!/^Bearer acc-/.test(auth)) return json(401, { error: { message: 'Invalid Credentials' } });
  if (path.startsWith('/cal/users/me/calendarList')) return json(200, { items: google.calendars });
  if (path.startsWith('/tasks/')) {
    if (!google.tasksGranted) return json(403, { error: { message: 'Request had insufficient authentication scopes.' } });
    if (path.startsWith('/tasks/users/@me/lists')) return json(200, { items: [{ id: 'list1', title: 'My Tasks' }] });
    if (path.startsWith('/tasks/lists/list1/tasks')) {
      const q = new URLSearchParams(path.split('?')[1] || '');
      const from = Date.parse(q.get('dueMin')); const to = Date.parse(q.get('dueMax'));
      return json(200, { items: google.tasks.filter((x) => x.due && Date.parse(x.due) >= from && Date.parse(x.due) <= to) });
    }
  }
  const calMatch = /^\/cal\/calendars\/([^/?]+)\/events/.exec(path);
  const calId = calMatch ? decodeURIComponent(calMatch[1]) : '';
  if (calMatch && calId !== 'primary' && !google.calendars.some((c) => c.id === calId)) return json(404, { error: { message: 'Not Found' } });
  if (calMatch && path.split('?')[0].endsWith('/events/watch') && method === 'POST') {
    if (google.noWatch.has(calId)) return json(400, { error: { message: 'Push notifications are not supported by this resource.' } });
    const b = JSON.parse(opts.body);
    google.channels.push({ ...b, cal: calId });
    return json(200, { kind: 'api#channel', id: b.id, resourceId: `res-${google.channels.length}`, expiration: String(Date.now() + 7 * 864e5) });
  }
  if (path === '/cal/channels/stop' && method === 'POST') { google.stopped.push(JSON.parse(opts.body).id); return new Response(null, { status: 204 }); }
  if (calMatch) {
    const id = decodeURIComponent((path.split('?')[0].split('/events/')[1]) || '');
    if (method === 'GET' && !id) {
      const q = new URLSearchParams(path.split('?')[1] || '');
      const from = Date.parse(q.get('timeMin')); const to = Date.parse(q.get('timeMax'));
      const items = [...google.events.values()].filter((e) => {
        if ((e._cal || 'primary') !== calId) return false;
        const st = Date.parse(e.start.dateTime || `${e.start.date}T00:00:00Z`);
        return st >= from && st < to;
      });
      return json(200, { items });
    }
    if (method === 'POST') {
      const body = JSON.parse(opts.body);
      const ev = { id: `crm${google.nextId++}`, status: 'confirmed', ...body };
      google.events.set(ev.id, ev);
      return json(200, ev);
    }
    if (!google.events.has(id)) return json(404, { error: { message: 'Not Found' } });
    if (method === 'PATCH') { const ev = { ...google.events.get(id), ...JSON.parse(opts.body) }; google.events.set(id, ev); return json(200, ev); }
    if (method === 'DELETE') { google.events.delete(id); return new Response(null, { status: 204 }); }
  }
  return json(404, { error: { message: 'unknown fake path' } });
};
const crmEvents = () => [...google.events.values()].filter((e) => e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.ttcrm);
const byKey = (prefix) => crmEvents().find((e) => String(e.extendedProperties.private.crm_key).startsWith(prefix));

(async () => {
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const calCtl = require('../controllers/calendar.controller');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, token, body) => {
    const res = await realFetch(BASE + path, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data, location: res.headers.get('location') || '' };
  };
  const reg = (await call('POST', '/auth/register', null, { name: 'Ravi', email: `ravi${u}@t.com`, password: 'Owner123', company_name: 'Ravi Exports' })).data.data;
  const A = reg.token;
  const s1 = (await call('POST', '/admin/users', A, { name: 'Priya', email: `priya${u}@t.com`, password: 'Staff123' })).data.data;
  const s2 = (await call('POST', '/admin/users', A, { name: 'Mohan', email: `mohan${u}@t.com`, password: 'Staff123' })).data.data;
  for (const s of [s1, s2]) await call('PATCH', `/admin/users/${s.id}`, A, { permissions: { view_tasks: true, view_followup: true, view_leads: true } });
  const S1 = (await call('POST', '/auth/login', null, { email: `priya${u}@t.com`, password: 'Staff123' })).data.data.token;
  const S2 = (await call('POST', '/auth/login', null, { email: `mohan${u}@t.com`, password: 'Staff123' })).data.data.token;

  // 1. Not set up on the server
  const st0 = await call('GET', '/calendar/feed', S1);
  const start0 = await call('POST', '/calendar/google/start', S1);
  rec('GC-01', 'Staff', 'Without Google keys on the server the button is hidden and start is refused', 'oauth_available=false / 400', `${st0.data?.data?.oauth_available} / ${start0.status}`, st0.data.data.oauth_available === false && start0.status === 400);

  process.env.GOOGLE_CLIENT_ID = 'cid.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'csecret';
  const start = await call('POST', '/calendar/google/start', S1);
  const url = new URL(start.data.data.url);
  const q = url.searchParams;
  rec('GC-02', 'Staff', 'Sign in with Google opens Google with offline access, calendar.events scope and the API callback', 'scope + offline + consent + redirect', `${q.get('scope')} | ${q.get('access_type')} | ${q.get('prompt')} | ${q.get('redirect_uri')}`,
    url.origin + url.pathname === `${G}/auth` && q.get('client_id') === 'cid.apps.googleusercontent.com' && q.get('scope').includes('https://www.googleapis.com/auth/calendar.events') && q.get('scope').includes(LIST_SCOPE) && q.get('access_type') === 'offline' && q.get('prompt') === 'consent' && q.get('redirect_uri') === 'https://api.example.test/api/v1/calendar/google/callback' && q.get('state'));
  const state = q.get('state');

  const badState = await call('GET', `/calendar/google/callback?state=${encodeURIComponent(state.slice(0, -3) + 'abc')}&code=good-code`);
  const denied = await call('GET', `/calendar/google/callback?state=${encodeURIComponent(state)}&error=access_denied`);
  google.tokenMode = 'no_scope';
  const noScope = await call('GET', `/calendar/google/callback?state=${encodeURIComponent(state)}&code=good-code`);
  google.tokenMode = 'ok';
  rec('GC-03', 'Server', 'A forged state, a cancelled sign-in, or calendar access not ticked all return to the CRM with an error and save nothing', '302 gcal=error x3, no feed', `${badState.status} ${new URL(badState.location).searchParams.get('gcal')} / ${new URL(denied.location).searchParams.get('msg')} / ${new URL(noScope.location).searchParams.get('msg')}`,
    [badState, denied, noScope].every((r) => r.status === 302 && r.location.startsWith('https://crm.example.test/?') && new URL(r.location).searchParams.get('gcal') === 'error' && new URL(r.location).searchParams.get('tab') === 'calendar')
    && /cancelled/.test(new URL(denied.location).searchParams.get('msg')) && /not allowed/.test(new URL(noScope.location).searchParams.get('msg')) && !dataStore.waRecords.some((r) => r.kind === 'cal_feed' && r.user_id === s1.id));

  // Work in the CRM before connecting, and the person's own Google events
  const task = (await call('POST', '/tasks', A, { title: 'Book container', assigned_to: s1.id, due_date: shift(1), deadline_time: '15:00' })).data.data;
  const entry = (await call('POST', '/calendar/events', S1, { title: 'Visit cold store', date: shift(2), start_time: '11:00', end_time: '12:00', location: 'Kochi' })).data.data;
  const trip = (await call('POST', '/calendar/events', S1, { title: 'Gulfood', date: shift(4), end_date: shift(6), all_day: true })).data.data;
  const fu = (await call('POST', '/followup', A, { client_name: 'Lagos Agro', scheduled_date: shift(1), scheduled_time: '4:30 PM', assigned_to: s1.id })).data.data;
  addUserEvent('Dentist', new Date(`${shift(1)}T10:00:00+05:30`).toISOString(), new Date(`${shift(1)}T11:00:00+05:30`).toISOString());
  addUserEvent('Old CRM copy', new Date(`${shift(1)}T09:00:00+05:30`).toISOString(), new Date(`${shift(1)}T09:30:00+05:30`).toISOString(), { extendedProperties: { private: { ttcrm: '1', crm_key: 'task:old' } } });

  const ok = await call('GET', `/calendar/google/callback?state=${encodeURIComponent(state)}&code=good-code`);
  const feed = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  rec('GC-04', 'Staff', 'After "Allow": back to the calendar, connected as their Gmail, refresh token stored only encrypted', 'gcal=connected, google_oauth, encrypted', `${new URL(ok.location).searchParams.get('gcal')} ${feed && feed.provider} ${feed && feed.google_email} leaked=${JSON.stringify(feed || {}).includes(REFRESH)}`,
    ok.status === 302 && new URL(ok.location).searchParams.get('gcal') === 'connected' && feed && feed.provider === 'google_oauth' && feed.google_email === 'priya.sales@gmail.com' && String(feed.token_enc).startsWith('enc:') && !JSON.stringify(feed).includes(REFRESH));
  const tEv = byKey(`task:${task.id}`);
  const eEv = byKey(`event:${entry.id}`);
  const tripEv = byKey(`event:${trip.id}`);
  const fuEv = byKey(`fu:${fu.id}`);
  rec('GC-05', 'Server', 'CRM task, follow-up and entries are added to Google with the right India times; the trip is all-day', 'Task 15:00-15:30, entry 11-12, follow-up 16:30, trip 3 days',
    `${tEv && `${tEv.summary} ${tEv.start.dateTime}-${tEv.end.dateTime}`} | ${eEv && eEv.start.dateTime} | ${fuEv && fuEv.start.dateTime} | ${tripEv && `${tripEv.start.date}..${tripEv.end.date}`}`,
    tEv && tEv.summary === 'Task: Book container' && Date.parse(tEv.start.dateTime) === Date.parse(`${shift(1)}T15:00:00+05:30`) && Date.parse(tEv.end.dateTime) === Date.parse(`${shift(1)}T15:30:00+05:30`)
    && eEv && Date.parse(eEv.start.dateTime) === Date.parse(`${shift(2)}T11:00:00+05:30`) && Date.parse(eEv.end.dateTime) === Date.parse(`${shift(2)}T12:00:00+05:30`) && eEv.location === 'Kochi'
    && fuEv && Date.parse(fuEv.start.dateTime) === Date.parse(`${shift(1)}T16:30:00+05:30`)
    && tripEv && tripEv.start.date === shift(4) && tripEv.end.date === shift(7) && /crm\.example\.test/.test(tEv.description));
  const cal = (await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, S1)).data.data;
  const gItems = cal.items.filter((i) => i.source === 'google');
  rec('GC-06', 'Staff', 'The CRM shows the person\'s own Google events but not its own copies (no doubles)', 'Dentist only', gItems.map((i) => i.title).join(','), gItems.length === 1 && gItems[0].title === 'Dentist' && gItems[0].time === '10:00' && cal.feeds[s1.id].two_way === true);

  // An event made in Google after connecting shows as soon as the calendar is opened (last read > 1 minute ago)
  addUserEvent('Buyer call from Google', new Date(`${shift(3)}T17:00:00+05:30`).toISOString(), new Date(`${shift(3)}T17:30:00+05:30`).toISOString());
  const before = (await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, S1)).data.data.items.some((i) => i.title === 'Buyer call from Google');
  const f16 = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  Object.assign(f16, { last_try: new Date(Date.now() - 2 * 60000).toISOString(), last_sync: new Date(Date.now() - 2 * 60000).toISOString() });
  const after = (await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, S1)).data.data.items.find((i) => i.title === 'Buyer call from Google');
  rec('GC-16', 'Staff', 'A new Google event shows when the calendar is opened (read again if the last read is over a minute old)', 'not within the minute / shown at 17:00 after', `${before} / ${after && after.time}`, before === false && after && after.time === '17:00' && after.source === 'google');

  // Instant: Google watches the calendar and calls the CRM; open calendars are told at once
  const f17 = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  const ch = google.channels[google.channels.length - 1];
  const st17 = (await call('GET', '/calendar/feed', S1)).data.data;
  rec('GC-17', 'Server', 'After connecting, Google is asked to send change notices to the CRM web hook on our domain; the secret is stored only hashed', 'watch on crm.example.test/oauth/google/notify, instant=true',
    `${ch && ch.type} ${ch && ch.address} instant=${st17.instant} plain=${ch ? JSON.stringify(f17).includes(ch.token) : '?'}`,
    ch && ch.type === 'web_hook' && ch.address === 'https://crm.example.test/oauth/google/notify' && Number(ch.params.ttl) === 604800 && f17.watches && f17.watches.primary && f17.watches.primary.id === ch.id && !JSON.stringify(f17).includes(ch.token) && st17.instant === true);

  const ac = new AbortController();
  let streamText = '';
  const live = await realFetch(`${BASE}/calendar/live`, { headers: { Authorization: `Bearer ${A}` }, signal: ac.signal });
  (async () => { try { const rd = live.body.getReader(); const dec = new TextDecoder(); for (;;) { const { value, done } = await rd.read(); if (done) break; streamText += dec.decode(value, { stream: true }); } } catch { /* aborted */ } })();
  await new Promise((r) => setTimeout(r, 200));
  const notify = (headers) => realFetch(`${BASE}/calendar/google/notify`, { method: 'POST', headers });
  // A fake notice with the wrong secret does nothing
  addUserEvent('Sample pickup (Google)', new Date(`${shift(5)}T12:00:00+05:30`).toISOString(), new Date(`${shift(5)}T12:30:00+05:30`).toISOString());
  const reads0 = google.calls.filter((c) => c === 'GET /cal/calendars/primary/events').length;
  const bad = await notify({ 'X-Goog-Channel-ID': ch.id, 'X-Goog-Channel-Token': 'wrong', 'X-Goog-Resource-State': 'exists' });
  await new Promise((r) => setTimeout(r, 1200));
  const reads1 = google.calls.filter((c) => c === 'GET /cal/calendars/primary/events').length;
  rec('GC-18', 'Server', 'A change notice with a wrong secret is answered but ignored (no read, nothing shown)', '200, 0 reads, no data message', `${bad.status} reads=${reads1 - reads0} msg=${/data:/.test(streamText)}`, bad.status === 200 && reads1 === reads0 && !/data:/.test(streamText));
  const t0 = Date.now();
  const good = await notify({ 'X-Goog-Channel-ID': ch.id, 'X-Goog-Channel-Token': ch.token, 'X-Goog-Resource-State': 'exists' });
  while (!/data:/.test(streamText) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 50));
  const ms = Date.now() - t0;
  const shown = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id).events.some((e) => e.title === 'Sample pickup (Google)');
  ac.abort();
  rec('GC-19', 'Owner', 'A Google change notice makes the CRM read the calendar and tell the open calendar page within about a second', '200, event saved, page told < 2 s', `${good.status} shown=${shown} ${ms}ms ${live.headers.get('content-type')}`,
    good.status === 200 && shown && /data:/.test(streamText) && ms < 2000 && /text\/event-stream/.test(live.headers.get('content-type') || ''));

  // Choosing calendars: only the main one is read until the person ticks others; the owner sees only those
  addUserEvent('Kandy hotel visit', new Date(`${shift(2)}T15:00:00+05:30`).toISOString(), new Date(`${shift(2)}T16:00:00+05:30`).toISOString(), {}, 'srilanka456@group.calendar.google.com');
  addUserEvent('Son birthday', new Date(`${shift(2)}T19:00:00+05:30`).toISOString(), new Date(`${shift(2)}T21:00:00+05:30`).toISOString(), {}, 'family123@group.calendar.google.com');
  await call('POST', '/calendar/feed/sync', S1);
  const list21 = (await call('GET', '/calendar/feed/calendars', S1)).data.data;
  const titles = (items) => items.filter((i) => i.source === 'google').map((i) => i.title);
  const own21 = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  rec('GC-21', 'Staff', 'Only calendars the person made are listed (not holidays or shared ones); only the main one is ticked at first', '3 listed, main ticked, no other-calendar events',
    `${list21.calendars.map((c) => `${c.name}${c.selected ? '*' : ''}`).join(', ')} | owner sees ${own21.join(',')}`,
    list21.can_list === true && list21.calendars.length === 3 && list21.calendars[0].id === 'primary' && list21.calendars[0].selected && list21.calendars.filter((c) => c.selected).length === 1 && !own21.includes('Kandy hotel visit') && !own21.includes('Son birthday'));
  const pick = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['primary', 'srilanka456@group.calendar.google.com', 'family123@group.calendar.google.com'] });
  const ownerView = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  const f22 = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  rec('GC-22', 'Owner', 'After Priya ticks her Sri Lanka and Family calendars, their events show at once; a calendar without change notices does not stop the others', 'Kandy + birthday shown; watches: primary + Sri Lanka',
    `${pick.status} ${ownerView.join(',')} | watches=${Object.keys(f22.watches || {}).join(',')}`,
    pick.status === 200 && ownerView.includes('Kandy hotel visit') && ownerView.includes('Son birthday') && ownerView.includes('Dentist')
    && Object.keys(f22.watches).sort().join(',') === ['primary', 'srilanka456@group.calendar.google.com'].sort().join(',') && f22.watch_failed && f22.watch_failed['family123@group.calendar.google.com']);
  // A change notice from the Sri Lanka calendar is accepted too
  const slCh = google.channels.filter((c) => c.cal === 'srilanka456@group.calendar.google.com').pop();
  addUserEvent('Colombo buyer meeting', new Date(`${shift(3)}T11:00:00+05:30`).toISOString(), new Date(`${shift(3)}T12:00:00+05:30`).toISOString(), {}, 'srilanka456@group.calendar.google.com');
  const slNote = await notify({ 'X-Goog-Channel-ID': slCh.id, 'X-Goog-Channel-Token': slCh.token, 'X-Goog-Resource-State': 'exists' });
  const t23 = Date.now();
  let got23 = false;
  while (!got23 && Date.now() - t23 < 4000) { await new Promise((r) => setTimeout(r, 100)); got23 = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id).events.some((e) => e.title === 'Colombo buyer meeting'); }
  rec('GC-23', 'Server', 'A change in a ticked second calendar shows within seconds', '200, shown', `${slNote.status} ${got23}`, slNote.status === 200 && got23);
  // Unticking the personal calendar hides it from the owner and stops its channel
  const stoppedBefore = google.stopped.length;
  const unpick = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['primary', 'srilanka456@group.calendar.google.com'] });
  const ownerView2 = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  const bogus = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['someone-else@gmail.com'] });
  const mohanPick = await call('GET', '/calendar/feed/calendars', S2);
  rec('GC-24', 'Staff', 'Unticking "Family (personal)" removes its events from the owner\'s view; unknown calendars and people without Google are refused', 'birthday gone, Kandy stays / 400 / 400',
    `${unpick.status} ${ownerView2.join(',')} / ${bogus.status} / ${mohanPick.status}`,
    unpick.status === 200 && !ownerView2.includes('Son birthday') && ownerView2.includes('Kandy hotel visit') && bogus.status === 400 && mohanPick.status === 400 && google.stopped.length === stoppedBefore);
  const unpick2 = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['primary'] });
  const f25 = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  rec('GC-25', 'Server', 'Unticking a calendar that sends change notices stops its channel at Google', 'Sri Lanka channel stopped, only primary watched',
    `${unpick2.status} stopped=${google.stopped.includes(slCh.id)} watches=${Object.keys(f25.watches).join(',')}`,
    unpick2.status === 200 && google.stopped.includes(slCh.id) && Object.keys(f25.watches).join(',') === 'primary' && f25.watches.primary.id === ch.id);

  // 2. Changes flow to Google
  const callsBefore = google.calls.length;
  const nothing = await calCtl._internal.pushGoogle(dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id));
  rec('GC-07', 'Server', 'Nothing changed: no calls to Google at all', '0 calls', `${nothing} ${google.calls.length - callsBefore}`, nothing === 0 && google.calls.length === callsBefore);
  await call('PUT', `/calendar/events/${entry.id}`, S1, { start_time: '14:00', end_time: '15:00' });
  await call('PATCH', `/tasks/${task.id}`, S1, { status: 'Completed', completion_notes: 'done' });
  await call('DELETE', `/calendar/events/${trip.id}`, S1);
  const made = await calCtl._internal.pushGoogle(dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id));
  const eEv2 = google.events.get(eEv.id);
  rec('GC-08', 'Staff', 'Moved entry is changed in Google (same event); completed task and deleted entry are removed from Google', '3 calls, 14:00, task + trip gone',
    `${made} ${eEv2 && eEv2.start.dateTime} task=${Boolean(byKey(`task:${task.id}`))} trip=${Boolean(byKey(`event:${trip.id}`))}`,
    made === 3 && eEv2 && Date.parse(eEv2.start.dateTime) === Date.parse(`${shift(2)}T14:00:00+05:30`) && !byKey(`task:${task.id}`) && !byKey(`event:${trip.id}`));
  google.events.delete(eEv.id); // the person deleted the CRM copy in Google
  await call('PUT', `/calendar/events/${entry.id}`, S1, { title: 'Visit cold store (2 trucks)' });
  await calCtl._internal.pushGoogle(dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id));
  rec('GC-09', 'Server', 'If the copy was deleted in Google and the entry changes, it is added again', 'present with new title', byKey(`event:${entry.id}`)?.summary, byKey(`event:${entry.id}`)?.summary === 'Visit cold store (2 trucks)');
  const set = await call('PUT', '/calendar/feed/settings', S1, { push: { followups: false } });
  await calCtl._internal.pushGoogle(dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id));
  const s2Set = await call('PUT', '/calendar/feed/settings', S2, { push: { followups: false } });
  rec('GC-10', 'Staff', 'Switching "Follow-ups" off removes them from Google; settings need a Google sign-in', '200 followups=false, follow-up gone / 400', `${set.status} ${set.data?.data?.push?.followups} ${Boolean(byKey(`fu:${fu.id}`))} / ${s2Set.status}`,
    set.status === 200 && set.data.data.push.followups === false && !byKey(`fu:${fu.id}`) && s2Set.status === 400);

  // 3. Others
  const owner = (await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data;
  const mohan = (await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, S2)).data.data;
  rec('GC-11', 'Owner / other staff', 'The owner sees Priya\'s Google event; Mohan does not', 'owner Dentist / Mohan none', `${owner.items.filter((i) => i.source === 'google').map((i) => i.title)} / ${mohan.items.filter((i) => i.source === 'google').length}`,
    owner.items.some((i) => i.source === 'google' && i.title === 'Dentist' && i.user_id === s1.id) && !mohan.items.some((i) => i.source === 'google'));
  const ownerTask = (await call('POST', '/tasks', A, { title: 'Owner own task', assigned_to: reg.user.id, due_date: shift(1), deadline_time: '10:00' })).data.data;
  await calCtl._internal.pushGoogle(dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id));
  rec('GC-12', 'Server', 'Only the connected person\'s own items go to their Google (not the owner\'s or others\')', 'no owner task in Priya\'s Google', Boolean(byKey(`task:${ownerTask.id}`)), !byKey(`task:${ownerTask.id}`));

  // 4. Access removed in Google, then disconnect
  google.tokenMode = 'invalid_grant';
  const sync = await call('POST', '/calendar/feed/sync', S1);
  google.tokenMode = 'ok';
  rec('GC-13', 'Staff', 'If access was removed in Google, refresh shows "connect again"', '502 + connect again', `${sync.status} ${sync.data?.message}`, sync.status === 502 && /connect Google Calendar again/i.test(sync.data.message));
  const resync = await call('POST', '/calendar/feed/sync', S1);
  const left = crmEvents().length;
  const off = await call('DELETE', '/calendar/feed', S1);
  rec('GC-14', 'Staff', 'Disconnect removes the CRM copies from Google, gives the Google access back and deletes the saved link', `200, ${left} removed, revoked, no feed`, `${resync.status} ${off.status} left=${crmEvents().filter((e) => e.extendedProperties.private.crm_key !== 'task:old').length} revoked=${google.revoked.includes(REFRESH)} feed=${dataStore.waRecords.some((r) => r.kind === 'cal_feed' && r.user_id === s1.id)}`,
    resync.status === 200 && off.status === 200 && crmEvents().filter((e) => e.extendedProperties.private.crm_key !== 'task:old').length === 0 && google.revoked.includes(REFRESH) && !dataStore.waRecords.some((r) => r.kind === 'cal_feed' && r.user_id === s1.id) && google.events.has('ev1'));
  rec('GC-20', 'Server', 'Disconnect also tells Google to stop sending change notices', 'channel stopped', google.stopped.join(','), google.stopped.includes(ch.id));
  rec('GC-15', 'Server', 'The person\'s own Google events are never touched', 'Dentist still there', google.events.get('ev1')?.summary, google.events.get('ev1')?.summary === 'Dentist');

  // 5. Google Tasks: an extra permission, asked only when the person presses "Show my Google Tasks"
  const tasksOff = await call('POST', '/calendar/google/start', S1, { tasks: true });
  process.env.GOOGLE_TASKS_ENABLED = 'true';
  const startT = new URL((await call('POST', '/calendar/google/start', S1, { tasks: true })).data.data.url);
  const plain = new URL((await call('POST', '/calendar/google/start', S1)).data.data.url);
  google.tokenMode = 'tasks';
  const cbT = await call('GET', `/calendar/google/callback?state=${encodeURIComponent(startT.searchParams.get('state'))}&code=good-code`);
  google.tokenMode = 'ok';
  const ownerT = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  const listT = (await call('GET', '/calendar/feed/calendars', S1)).data.data;
  rec('GC-26', 'Staff', 'Allowing Google Tasks (asked only by its own button) shows tasks with a due date on their day; done tasks are marked; tasks without a date are left out', 'scope only with tasks; 2 tasks shown',
    `${startT.searchParams.get('scope').includes(TASKS_SCOPE)}/${plain.searchParams.get('scope').includes(TASKS_SCOPE)} ${new URL(cbT.location).searchParams.get('gcal')} | ${ownerT.filter((x) => /^Task/.test(x)).join(',')} | can=${listT.can_tasks} show=${listT.show_tasks}`,
    tasksOff.status === 400 && startT.searchParams.get('scope').includes(TASKS_SCOPE) && !plain.searchParams.get('scope').includes(TASKS_SCOPE) && new URL(cbT.location).searchParams.get('gcal') === 'connected'
    && ownerT.includes('Task: Send samples to Dubai') && ownerT.includes('Task done: Call the bank') && !ownerT.some((x) => /Someday idea/.test(x)) && listT.can_tasks === true && listT.show_tasks === true);
  const offT = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['primary'], tasks: false });
  const ownerT2 = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  const onT = await call('PUT', '/calendar/feed/calendars', S1, { ids: ['primary'], tasks: true });
  const ownerT3 = titles((await call('GET', `/calendar?from=${shift(-1)}&to=${shift(10)}`, A)).data.data.items);
  rec('GC-27', 'Staff', 'Unticking "Google Tasks" hides them; ticking it again brings them back', 'hidden, then shown',
    `${offT.status} ${ownerT2.filter((x) => /^Task/.test(x)).length} / ${onT.status} ${ownerT3.filter((x) => /^Task/.test(x)).length} ${onT.data?.message}`,
    offT.status === 200 && !ownerT2.some((x) => /^Task/.test(x)) && onT.status === 200 && ownerT3.includes('Task: Send samples to Dubai') && /Google Tasks/.test(onT.data.message));
  // Signing in again (same account) keeps the change-notice channel
  const fBefore = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  const chBefore = fBefore.watches && fBefore.watches.primary && fBefore.watches.primary.id;
  const again = new URL((await call('POST', '/calendar/google/start', S1)).data.data.url);
  await call('GET', `/calendar/google/callback?state=${encodeURIComponent(again.searchParams.get('state'))}&code=good-code`);
  const fAfter = dataStore.waRecords.find((r) => r.kind === 'cal_feed' && r.user_id === s1.id);
  rec('GC-28', 'Server', 'Signing in again with the same Google account keeps the change-notice channel and the Tasks choice', 'same channel, tasks still allowed',
    `${chBefore} -> ${fAfter.watches && fAfter.watches.primary && fAfter.watches.primary.id} can_tasks=${fAfter.can_tasks}`,
    Boolean(chBefore) && fAfter.watches.primary.id === chBefore);

  server.close();
  const failed = results.filter((r) => r.result === 'FAIL');
  console.table(results.map((r) => ({ ...r, scenario: r.scenario.slice(0, 70), actual: r.actual.slice(0, 90) })));
  for (const f of failed) console.log('FAILED', f.id, f.actual);
  console.log(`GOOGLE CALENDAR: ${results.length - failed.length} PASSED | ${failed.length} FAILED | TOTAL: ${results.length}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
