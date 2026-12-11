/**
 * Team calendar.
 *
 * One calendar per company, built from what is already in the CRM plus two calendar-only record kinds:
 *   - tasks (due date + deadline time), follow-ups (Follow up page), lead follow-ups (follow_up_date / time)
 *   - cal_event  an entry someone typed straight into the calendar (meeting, visit, reminder)
 *   - cal_feed   a person's own Google / Outlook calendar, connected with its secret iCal address.
 *                The address is stored encrypted and never sent back; the events are cached on the record
 *                and refreshed every 15 minutes.
 * Both kinds live in dataStore.waRecords (owner_id = the company owner) like the other per-company records.
 *
 * Who sees what:
 *   - staff  only their own items (their tasks, follow-ups, leads, entries and Google events)
 *   - owner  everyone in the company, with a person filter
 *   - super admin  nothing (the calendar belongs to companies)
 */
const crypto = require('crypto');
const ApiResponse = require('../utils/apiResponse');
const { dataStore, dbSync } = require('../repositories/dataStore');
const { isSuperAdmin, isOwnerUser, TZ_OFFSET, todayISO, viewBlocked } = require('../utils/access');
const { getTenantContext } = require('../utils/tenantScope');
const { ownerOf } = require('../utils/usage');
const { encryptSecret, decryptSecret } = require('../services/mailer.service');
const { parseIcs } = require('../services/ical.service');
const config = require('../config/env');
const gcal = require('../services/googleCalendar.service');

// Two-way Google sync: what goes from the CRM to Google, by default
const DEFAULT_PUSH = { entries: true, tasks: true, followups: true, leads: true };
const PUSH_PAST_DAYS = 7;
const PUSH_FUTURE_DAYS = 90;
const PUSH_MAX_OPS = 200; // per person per run; the rest follows in the next run

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const MAX_RANGE_DAYS = 100;
const FEED_PAST_DAYS = 60;
const FEED_FUTURE_DAYS = 180;
const FEED_REFRESH_MS = 15 * 60 * 1000;
// "Sign in with Google" calendars are read through Google's API, which is quick: every 5 minutes in the
// background, and again whenever the calendar is opened if the last read is more than a minute old.
const GOOGLE_REFRESH_MS = 5 * 60 * 1000;
const GOOGLE_OPEN_FRESH_MS = 60 * 1000;
const GOOGLE_OPEN_WAIT_MS = 4000;
// Instant updates from Google: Google calls our web hook when the person's calendar changes (a "watch channel").
// A channel lasts up to 7 days, so it is renewed a day before it ends; a failed attempt is retried after 6 hours.
const WATCH_TTL_SEC = 7 * 24 * 3600;
const WATCH_RENEW_MS = 24 * 3600 * 1000;
const WATCH_RETRY_MS = 6 * 3600 * 1000;
const NOTIFY_DELAY_MS = 700;
// Which of the person's Google calendars the CRM reads (they choose; the main one until they do)
const MAX_PICKED_CALENDARS = 10;
const pickedCalendars = (feed) => (Array.isArray(feed && feed.calendars) ? feed.calendars.slice(0, MAX_PICKED_CALENDARS) : ['primary']);
const watchesOf = (feed) => ({ ...((feed && feed.watches) || (feed && feed.watch ? { primary: feed.watch } : {})) });
const FEED_MAX_BYTES = 5 * 1024 * 1024;
const FINAL_STAGES = ['closed won', 'closed lost', 'won', 'lost', 'closed'];
const ALLOWED_FEED_HOSTS = ['calendar.google.com', 'outlook.office365.com', 'outlook.live.com', 'outlook.office.com'];

const offsetMin = (() => {
  const sign = TZ_OFFSET.startsWith('-') ? -1 : 1;
  const [h, m] = TZ_OFFSET.slice(1).split(':').map(Number);
  return sign * (h * 60 + m);
})();

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const newId = (p) => `${p}_${crypto.randomBytes(10).toString('hex')}`;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
/** UTC ms -> business-local { date, time }. */
const localParts = (ms) => {
  const iso = new Date(ms + offsetMin * 60000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};
/** "14:30", "2:30 PM", "10:00 am" -> "14:30" (or "" when there is no usable time). */
const normTime = (v) => {
  const s = String(v || '').trim();
  if (TIME.test(s)) return s.padStart(5, '0');
  const m = /^(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?$/.exec(s);
  if (!m) return '';
  let h = +m[1] % 12;
  if (m[3].toUpperCase() === 'P') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};
const dayOf = (v) => {
  if (!v) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : localParts(v.getTime()).date;
  const s = String(v);
  if (DATE.test(s.slice(0, 10)) && (s.length === 10 || s[10] === 'T')) {
    // A full timestamp with a zone is converted to the business day; a bare date stays as it is
    if (s.length > 10 && /[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
      const t = Date.parse(s);
      if (!Number.isNaN(t)) {
        const local = localParts(t);
        // Dates saved as midnight UTC (date pickers) keep their own day
        return /T00:00:00(\.000)?Z$/.test(s) ? s.slice(0, 10) : local.date;
      }
    }
    return s.slice(0, 10);
  }
  return '';
};

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

const all = () => dataStore.waRecords || (dataStore.waRecords = []);
const save = (rec) => {
  const list = all();
  const i = list.findIndex((r) => r.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  dbSync.saveWaRecord(rec);
  return rec;
};
const remove = (id) => {
  const list = all();
  const i = list.findIndex((r) => r.id === id);
  if (i >= 0) list.splice(i, 1);
  dbSync.deleteWaRecord(id);
};
const feedOf = (userId) => all().find((r) => r.kind === 'cal_feed' && r.user_id === userId) || null;

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

const requireCompany = (req, res, next) => {
  if (isSuperAdmin(req.user)) return res.status(403).json({ success: false, message: 'The calendar belongs to company accounts.' });
  const isOwner = isOwnerUser(req.user);
  const owner = isOwner ? (dataStore.users.find((u) => u.id === req.user.id) || req.user) : ownerOf(req.user);
  if (!owner) return res.status(403).json({ success: false, message: 'Company not found' });
  const me = dataStore.users.find((u) => u.id === req.user.id) || req.user;
  // Everyone the owner can see: the owner and the staff that belong to them
  let members = [me];
  if (isOwner) {
    const ctx = getTenantContext(req.user);
    const ids = ctx.allowedUserIds || new Set([me.id]);
    members = dataStore.users.filter((u) => ids.has(u.id) && u.id !== 'usr_super_admin' && u.is_active !== false);
    if (!members.some((u) => u.id === me.id)) members.unshift(me);
  }
  req.cal = { me, isOwner, ownerId: owner.id, members };
  return next();
};

/** Map any stored "assigned_to" (id, email or name) to a member id. */
const memberResolver = (members) => {
  const byKey = new Map();
  for (const m of members) {
    byKey.set(String(m.id), m.id);
    if (m.email) byKey.set(String(m.email).toLowerCase(), m.id);
  }
  for (const m of members) {
    if (m.name && !byKey.has(String(m.name).toLowerCase())) byKey.set(String(m.name).toLowerCase(), m.id);
  }
  return (v) => (v ? byKey.get(String(v)) || byKey.get(String(v).toLowerCase()) || null : null);
};

const publicMember = (u) => ({ id: u.id, name: u.name || u.email || 'Team member', role: isOwnerUser(u) ? 'owner' : 'staff', designation: u.designation || '' });

/* ------------------------------------------------------------------ */
/* Google / Outlook feed                                               */
/* ------------------------------------------------------------------ */

/** Check a pasted secret iCal address. Returns { url } or { error }. */
const checkFeedUrl = (raw) => {
  let s = str(raw, 2000);
  if (!s) return { error: 'Paste the secret iCal address of your calendar.' };
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
  let u;
  try { u = new URL(s); } catch { return { error: 'That is not a web address. Copy the whole "Secret address in iCal format".' }; }
  if (u.protocol !== 'https:') return { error: 'The address must start with https://' };
  if (u.username || u.password || (u.port && u.port !== '443')) return { error: 'This address is not allowed.' };
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_FEED_HOSTS.includes(host)) return { error: 'Only Google Calendar or Outlook calendar addresses can be connected.' };
  if (host === 'calendar.google.com') {
    if (!/^\/calendar\/ical\/[^/]+\/private-[^/]+\/basic\.ics$/i.test(u.pathname)) {
      if (/\/public\/basic\.ics$/i.test(u.pathname)) return { error: 'This is the public address. Copy the "Secret address in iCal format" instead (it has "private-" in it).' };
      return { error: 'Copy the "Secret address in iCal format" from your Google Calendar settings (it ends with basic.ics).' };
    }
  } else if (!/\.ics$/i.test(u.pathname)) {
    return { error: 'Copy the ICS link of your Outlook calendar (it ends with .ics).' };
  }
  return { url: u.toString() };
};

/** Download and read a feed. Throws an Error with a friendly message. */
// Local demos and guide screenshots only: read a sample calendar instead of Google (never in production)
const feedTarget = (url) => (process.env.CALENDAR_FEED_OVERRIDE && process.env.NODE_ENV !== 'production' ? process.env.CALENDAR_FEED_OVERRIDE : url);

const fetchFeed = async (url, now = Date.now()) => {
  let res;
  try {
    res = await fetch(feedTarget(url), { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Accept: 'text/calendar, */*;q=0.1', 'User-Agent': 'TravelTradeCRM-Calendar/1.0' } });
  } catch (e) {
    throw new Error('Could not reach the calendar. Please try again in a minute.');
  }
  if (res.status >= 300 && res.status < 400) throw new Error('The calendar address moved. Copy the secret address again.');
  if (res.status === 404 || res.status === 401 || res.status === 403) throw new Error('The calendar refused the address. It may have been reset: copy the secret address again.');
  if (!res.ok) throw new Error(`The calendar answered with an error (${res.status}). Please try again later.`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > FEED_MAX_BYTES) throw new Error('This calendar is too big to connect.');
  const text = await res.text();
  if (text.length > FEED_MAX_BYTES) throw new Error('This calendar is too big to connect.');
  const today = localParts(now).date;
  const fromMs = Date.parse(`${addDays(today, -FEED_PAST_DAYS)}T00:00:00${TZ_OFFSET}`);
  const toMs = Date.parse(`${addDays(today, FEED_FUTURE_DAYS)}T00:00:00${TZ_OFFSET}`);
  try {
    return parseIcs(text, { fromMs, toMs, defaultOffsetMin: offsetMin });
  } catch (e) {
    throw new Error(e.code === 'NOT_ICS' ? 'This address did not return a calendar. Copy the "Secret address in iCal format".' : 'The calendar file could not be read.');
  }
};

/** Refresh one feed record in place (never throws). */
const syncFeed = async (feed, now = Date.now()) => {
  if (feed.provider === 'google_oauth') return syncGoogle(feed, now);
  const url = decryptSecret(feed.url_enc);
  if (!url) {
    save({ ...feed, last_error: 'The saved address could not be read. Please connect again.', last_try: new Date(now).toISOString() });
    return false;
  }
  try {
    const events = await fetchFeed(url, now);
    const fresh = feedOf(feed.user_id);
    if (!fresh) return false; // disconnected meanwhile
    save({ ...fresh, events, last_sync: new Date(now).toISOString(), last_try: new Date(now).toISOString(), last_error: '' });
    return true;
  } catch (e) {
    const fresh = feedOf(feed.user_id);
    if (fresh) save({ ...fresh, last_error: e.message, last_try: new Date(now).toISOString() });
    return false;
  }
};

const syncing = new Set();
const syncInBackground = (feed) => {
  if (!feed || syncing.has(feed.id)) return;
  syncing.add(feed.id);
  syncFeed(feed).finally(() => syncing.delete(feed.id));
};

const feedStatus = (feed) => (feed
  ? {
    connected: true,
    provider: feed.provider || 'google',
    two_way: feed.provider === 'google_oauth',
    google_email: feed.google_email || '',
    push: feed.provider === 'google_oauth' ? { ...DEFAULT_PUSH, ...(feed.push || {}) } : undefined,
    pushed: feed.provider === 'google_oauth' ? Object.keys(feed.push_map || {}).length : undefined,
    last_push: feed.last_push || null,
    instant: feed.provider === 'google_oauth' ? Object.values(watchesOf(feed)).some((w) => w && w.expires > Date.now()) : undefined,
    calendars: feed.provider === 'google_oauth' ? pickedCalendars(feed) : undefined,
    can_list: feed.provider === 'google_oauth' ? Boolean(feed.can_list) : undefined,
    can_tasks: feed.provider === 'google_oauth' ? Boolean(feed.can_tasks) : undefined,
    show_tasks: feed.provider === 'google_oauth' ? Boolean(feed.can_tasks) && feed.show_tasks !== false : undefined,
    label: feed.label || '',
    events: Array.isArray(feed.events) ? feed.events.length : 0,
    last_sync: feed.last_sync || null,
    last_error: feed.last_error || '',
    connected_at: feed.created_at || null,
    oauth_available: gcal.ready(),
  }
  : { connected: false, oauth_available: gcal.ready() });

/* ------------------------------------------------------------------ */
/* Live updates to open calendars                                      */
/* ------------------------------------------------------------------ */

// Every open Calendar page keeps one stream open (GET /calendar/live). When something on a company's calendar
// changes (an event arrives from Google, an entry is added), each open page of that company is told to load again.
const liveStreams = new Map(); // ownerId -> Set(res)
const MAX_STREAMS_PER_COMPANY = 200;
let liveSeq = 0;
const notifyCompany = (ownerId) => {
  const set = ownerId && liveStreams.get(ownerId);
  if (!set || !set.size) return;
  liveSeq += 1;
  for (const r of set) {
    try { r.write(`data: {"v":${liveSeq}}\n\n`); } catch { /* closed */ }
  }
};
let heartbeat = null;
const ensureHeartbeat = () => {
  if (heartbeat) return;
  // A comment line every 20 s keeps proxies from closing a quiet stream
  heartbeat = setInterval(() => {
    for (const set of liveStreams.values()) for (const r of set) { try { r.write(': ping\n\n'); } catch { /* closed */ } }
  }, 20000);
  if (heartbeat.unref) heartbeat.unref();
};

/** GET /calendar/live - server-sent events: "data: {v}" whenever this company's calendar changes. */
const liveCalendar = (req, res) => {
  const { ownerId } = req.cal;
  let set = liveStreams.get(ownerId);
  if (!set) { set = new Set(); liveStreams.set(ownerId, set); }
  if (set.size >= MAX_STREAMS_PER_COMPANY) return ApiResponse.error(res, 'Too many open calendars.', 429);
  res.status(200).set({
    'Content-Type': 'text/event-stream',
    // no-transform: the compression middleware leaves the stream alone, so each message goes out at once
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (res.flushHeaders) res.flushHeaders();
  res.write('retry: 3000\n: open\n\n');
  set.add(res);
  ensureHeartbeat();
  const close = () => {
    set.delete(res);
    if (!set.size && liveStreams.get(ownerId) === set) liveStreams.delete(ownerId);
  };
  req.on('close', close);
  res.on('error', close);
  return undefined;
};

/* ------------------------------------------------------------------ */
/* Calendar items                                                      */
/* ------------------------------------------------------------------ */

/**
 * Everything on the calendar between from and to (business-local dates, inclusive) for the given people.
 * Each item: { id, source, title, date, time, end_date, end_time, all_day, user_id, status, detail, location, lead_id, editable }
 */
const buildItems = ({ from, to, people, me, isOwner, now = Date.now() }) => {
  const resolve = memberResolver(people);
  const ids = new Set(people.map((p) => p.id));
  const inRange = (d) => d && d >= from && d <= to;
  const items = [];
  const hide = (key) => !isOwner && viewBlocked(me, key);

  if (!hide('view_tasks')) {
    for (const t of dataStore.tasks) {
      const uid = resolve(t.assigned_to) || (!t.assigned_to ? resolve(t.created_by_id || t.created_by) : null);
      if (!uid || !ids.has(uid)) continue;
      const date = dayOf(t.due_date);
      if (!inRange(date)) continue;
      const time = normTime(t.deadline_time || t.due_time);
      items.push({
        id: `task:${t.id}`, ref_id: t.id, source: 'task', title: t.title || 'Task', date, time, all_day: !time,
        user_id: uid, status: t.status || 'Pending', priority: t.priority || '', detail: t.description || '', lead_id: t.lead_id || null,
      });
    }
  }
  if (!hide('view_followup')) {
    for (const f of dataStore.followUps) {
      const uid = resolve(f.assigned_to) || (!f.assigned_to ? resolve(f.created_by_id) : null);
      if (!uid || !ids.has(uid)) continue;
      const date = dayOf(f.scheduled_date || f.date);
      if (!inRange(date)) continue;
      const time = normTime(f.scheduled_time || f.time);
      items.push({
        id: `fu:${f.id}`, ref_id: f.id, source: 'followup',
        title: `${f.type || 'Follow-up'}: ${f.client_name || f.lead_name || 'buyer'}`.slice(0, 200),
        date, time, all_day: !time, user_id: uid, status: f.status || 'Scheduled',
        detail: [f.company, f.agenda].filter(Boolean).join(' · '), lead_id: f.lead_id || null,
      });
    }
  }
  if (!hide('view_leads')) {
    for (const l of dataStore.leads) {
      if (FINAL_STAGES.includes(String(l.stage || '').toLowerCase())) continue;
      const uid = resolve(l.assigned_to) || (!l.assigned_to ? resolve(l.created_by_id) : null);
      if (!uid || !ids.has(uid)) continue;
      const date = dayOf(l.follow_up_date);
      if (!inRange(date)) continue;
      const time = normTime(l.follow_up_time);
      items.push({
        id: `lead:${l.id}`, ref_id: l.id, source: 'lead', title: `Call: ${l.company_name || l.name || 'buyer'}`.slice(0, 200),
        date, time, all_day: !time, user_id: uid, status: l.stage || '',
        detail: [l.next_follow_up_action, l.contact_person, l.country].filter(Boolean).join(' · '), lead_id: l.id,
      });
    }
  }
  for (const e of all()) {
    if (e.kind !== 'cal_event' || !ids.has(e.user_id)) continue;
    const endDate = e.end_date && e.end_date >= e.date ? e.end_date : e.date;
    if (!(e.date <= to && endDate >= from)) continue;
    items.push({
      id: `event:${e.id}`, ref_id: e.id, source: 'event', title: e.title, date: e.date, end_date: endDate !== e.date ? endDate : undefined,
      time: e.all_day ? '' : (e.start_time || ''), end_time: e.all_day ? '' : (e.end_time || ''), all_day: Boolean(e.all_day),
      user_id: e.user_id, detail: e.note || '', location: e.location || '',
      created_by: e.created_by, created_by_name: e.created_by_name || '',
      editable: isOwner || (e.user_id === me.id && e.created_by === me.id),
    });
  }
  for (const feed of all()) {
    if (feed.kind !== 'cal_feed' || !ids.has(feed.user_id) || !Array.isArray(feed.events)) continue;
    for (const ev of feed.events) {
      const s = Date.parse(ev.start);
      const e = Date.parse(ev.end);
      if (Number.isNaN(s)) continue;
      let date; let endDate; let time = ''; let endTime = '';
      if (ev.all_day) {
        date = ev.start.slice(0, 10);
        endDate = Number.isNaN(e) ? date : addDays(new Date(e).toISOString().slice(0, 10), -1);
        if (endDate < date) endDate = date;
      } else {
        const a = localParts(s);
        const b = localParts(Number.isNaN(e) ? s : e);
        date = a.date; time = a.time;
        endDate = b.date; endTime = b.time;
        // An event ending exactly at midnight belongs to the day before
        if (endDate > date && endTime === '00:00') { endDate = addDays(endDate, -1); endTime = '23:59'; }
      }
      if (!(date <= to && endDate >= from)) continue;
      items.push({
        id: `google:${feed.user_id}:${crypto.createHash('sha1').update(`${ev.uid}|${ev.start}`).digest('hex').slice(0, 16)}`,
        source: 'google', title: ev.title, date, end_date: endDate !== date ? endDate : undefined, time, end_time: endTime,
        all_day: Boolean(ev.all_day), user_id: feed.user_id, location: ev.location || '', provider: feed.provider || 'google',
      });
    }
  }
  items.sort((a, b) => (a.date + (a.all_day ? '' : a.time || '99')).localeCompare(b.date + (b.all_day ? '' : b.time || '99')));
  return items;
};

/** GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD[&user=<id>] */
const getCalendar = async (req, res) => {
  const { me, isOwner, members } = req.cal;
  const today = todayISO();
  const from = DATE.test(String(req.query.from || '')) ? req.query.from : addDays(today, -7);
  const to = DATE.test(String(req.query.to || '')) ? req.query.to : addDays(today, 35);
  if (to < from) return ApiResponse.error(res, 'The end date is before the start date.', 400);
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return ApiResponse.error(res, `Choose at most ${MAX_RANGE_DAYS} days at a time.`, 400);

  let people = isOwner ? members : [me];
  const wanted = str(req.query.user, 100);
  if (isOwner && wanted && wanted !== 'all') {
    people = members.filter((m) => m.id === wanted);
    if (!people.length) return ApiResponse.error(res, 'That person is not in your company.', 404);
  }

  // Two-way Google calendars are read again now (waiting a few seconds at most), so an event just made in
  // Google shows when the calendar is opened. Secret-address (iCal) copies refresh in the background.
  const waits = [];
  for (const p of people) {
    const feed = feedOf(p.id);
    if (!feed) continue;
    const age = Date.now() - (Date.parse(feed.last_try || feed.last_sync || 0) || 0);
    if (feed.provider === 'google_oauth') {
      if (age > GOOGLE_OPEN_FRESH_MS && !syncing.has(feed.id)) {
        syncing.add(feed.id);
        waits.push(syncFeed(feed).finally(() => syncing.delete(feed.id)));
      }
    } else if (age > FEED_REFRESH_MS + 5 * 60000) syncInBackground(feed);
  }
  if (waits.length) await Promise.race([Promise.allSettled(waits), new Promise((r) => { const t = setTimeout(r, GOOGLE_OPEN_WAIT_MS); if (t.unref) t.unref(); })]);

  const items = buildItems({ from, to, people, me, isOwner });
  const feeds = {};
  for (const p of people) {
    const f = feedOf(p.id);
    if (f) feeds[p.id] = { connected: true, two_way: f.provider === 'google_oauth', last_sync: f.last_sync || null, last_error: f.last_error ? 'error' : '' };
  }
  return ApiResponse.success(res, {
    from, to, today,
    is_owner: isOwner,
    google_signin: gcal.ready(),
    me: me.id,
    members: (isOwner ? members : [me]).map(publicMember),
    feeds,
    items,
  }, 'Calendar');
};

/* ------------------------------------------------------------------ */
/* Calendar entries                                                    */
/* ------------------------------------------------------------------ */

const readEvent = (body, { isOwner, members, me }) => {
  const title = str(body.title, 160);
  if (!title) return { error: 'Give the entry a title.' };
  const date = str(body.date, 10);
  if (!DATE.test(date)) return { error: 'Choose a date.' };
  let endDate = str(body.end_date, 10);
  if (endDate && !DATE.test(endDate)) return { error: 'The end date is not valid.' };
  if (endDate && endDate < date) return { error: 'The end date is before the start date.' };
  if (endDate && daysBetween(date, endDate) > 31) return { error: 'An entry can last at most 31 days.' };
  if (endDate === date) endDate = '';
  const allDay = Boolean(body.all_day);
  const start = allDay ? '' : normTime(body.start_time);
  const end = allDay ? '' : normTime(body.end_time);
  if (!allDay && !start) return { error: 'Choose a start time, or tick "All day".' };
  if (!allDay && end && !endDate && end <= start) return { error: 'The end time must be after the start time.' };
  let userId = me.id;
  if (body.user_id && body.user_id !== me.id) {
    if (!isOwner) return { error: 'You can only add entries to your own calendar.', status: 403 };
    if (!members.some((m) => m.id === body.user_id)) return { error: 'That person is not in your company.', status: 404 };
    userId = body.user_id;
  }
  return {
    value: {
      title, date, end_date: endDate, all_day: allDay, start_time: start, end_time: end, user_id: userId,
      note: str(body.note, 1000), location: str(body.location, 200),
    },
  };
};

const createEvent = async (req, res) => {
  const r = readEvent(req.body || {}, req.cal);
  if (r.error) return ApiResponse.error(res, r.error, r.status || 400);
  const { me, ownerId } = req.cal;
  const mine = all().filter((x) => x.kind === 'cal_event' && x.owner_id === ownerId).length;
  if (mine >= 20000) return ApiResponse.error(res, 'Your company has too many calendar entries. Delete old ones first.', 400);
  const now = new Date().toISOString();
  const rec = save({
    id: newId('cal'), kind: 'cal_event', owner_id: ownerId, ...r.value,
    created_by: me.id, created_by_name: me.name || '', created_at: now, updated_at: now,
  });
  pushSoon(rec.user_id);
  notifyCompany(ownerId);
  return ApiResponse.success(res, rec, 'Added to the calendar', 201);
};

const findEditable = (req) => {
  const { me, isOwner, ownerId } = req.cal;
  const rec = all().find((x) => x.kind === 'cal_event' && x.id === req.params.id && x.owner_id === ownerId);
  if (!rec) return { status: 404, error: 'Entry not found' };
  if (!isOwner && !(rec.user_id === me.id && rec.created_by === me.id)) {
    return { status: rec.user_id === me.id ? 403 : 404, error: rec.user_id === me.id ? 'Your company owner added this entry, so only they can change it.' : 'Entry not found' };
  }
  return { rec };
};

const updateEvent = async (req, res) => {
  const f = findEditable(req);
  if (f.error) return ApiResponse.error(res, f.error, f.status);
  const r = readEvent({ ...f.rec, ...(req.body || {}) }, req.cal);
  if (r.error) return ApiResponse.error(res, r.error, r.status || 400);
  const rec = save({ ...f.rec, ...r.value, updated_at: new Date().toISOString() });
  pushSoon(rec.user_id);
  if (f.rec.user_id !== rec.user_id) pushSoon(f.rec.user_id);
  notifyCompany(req.cal.ownerId);
  return ApiResponse.success(res, rec, 'Entry updated');
};

const deleteEvent = async (req, res) => {
  const f = findEditable(req);
  if (f.error) return ApiResponse.error(res, f.error, f.status);
  remove(f.rec.id);
  pushSoon(f.rec.user_id);
  notifyCompany(req.cal.ownerId);
  return ApiResponse.success(res, { id: f.rec.id }, 'Entry deleted');
};

/* ------------------------------------------------------------------ */
/* Connect my Google calendar                                          */
/* ------------------------------------------------------------------ */

const getFeed = async (req, res) => ApiResponse.success(res, feedStatus(feedOf(req.cal.me.id)), 'Calendar connection');

const connectFeed = async (req, res) => {
  const { me, ownerId } = req.cal;
  const checked = checkFeedUrl(req.body && req.body.url);
  if (checked.error) return ApiResponse.error(res, checked.error, 400);
  let events;
  try {
    events = await fetchFeed(checked.url);
  } catch (e) {
    return ApiResponse.error(res, e.message, 400);
  }
  const host = new URL(checked.url).hostname;
  const now = new Date().toISOString();
  const old = feedOf(me.id);
  // Moving from "Sign in with Google" to a secret address: give the Google access back
  if (old && old.provider === 'google_oauth') gcal.revoke(decryptSecret(old.token_enc)).catch(() => {});
  const rec = save({
    id: old ? old.id : `calfeed_${me.id}`,
    kind: 'cal_feed', owner_id: ownerId, user_id: me.id,
    provider: host === 'calendar.google.com' ? 'google' : 'outlook',
    label: str(req.body && req.body.label, 60) || (host === 'calendar.google.com' ? 'Google Calendar' : 'Outlook Calendar'),
    url_enc: encryptSecret(checked.url),
    events, last_sync: now, last_try: now, last_error: '',
    created_at: old ? old.created_at : now,
  });
  return ApiResponse.success(res, feedStatus(rec), `Connected. ${events.length} event${events.length === 1 ? '' : 's'} found.`);
};

const syncNow = async (req, res) => {
  const feed = feedOf(req.cal.me.id);
  if (!feed) return ApiResponse.error(res, 'Connect your calendar first.', 400);
  await syncFeed(feed);
  const fresh = feedOf(req.cal.me.id);
  if (fresh && fresh.last_error) return ApiResponse.error(res, fresh.last_error, 502);
  return ApiResponse.success(res, feedStatus(fresh), 'Calendar refreshed');
};

const disconnectFeed = async (req, res) => {
  const feed = feedOf(req.cal.me.id);
  let removed = 0;
  if (feed && feed.provider === 'google_oauth') {
    const refresh = decryptSecret(feed.token_enc);
    const keep = req.query.keep === '1' || (req.body && req.body.keep_in_google);
    if (refresh) {
      try {
        const tok = await gcal.accessToken(refresh);
        // Google stops sending change notices for this calendar
        for (const w of Object.values(watchesOf(feed))) await gcal.stopChannel(tok, w.id, w.resource_id);
        // Take the CRM-made events out of Google too (unless asked to keep them), then give Google access back
        if (!keep) {
          for (const v of Object.values(feed.push_map || {}).slice(0, 500)) {
            try { await gcal.deleteEvent(tok, v.g); removed += 1; } catch { /* skip */ }
          }
        }
      } catch { /* access already gone */ }
      await gcal.revoke(refresh);
    }
  }
  if (feed) { remove(feed.id); notifyCompany(feed.owner_id); }
  const extra = removed ? ` ${removed} CRM item${removed === 1 ? ' was' : 's were'} removed from Google Calendar.` : '';
  return ApiResponse.success(res, { connected: false, oauth_available: gcal.ready() }, `Your calendar is disconnected and its saved events are deleted from the CRM.${extra}`);
};

/* ------------------------------------------------------------------ */
/* Two-way Google Calendar ("Sign in with Google")                     */
/* ------------------------------------------------------------------ */

const userOf = (id) => dataStore.users.find((u) => u.id === id) || null;
const sha = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 20);
const isoAt = (day, time) => new Date(`${day}T${time}:00${TZ_OFFSET}`).toISOString();

const tokenFor = async (feed) => {
  const refresh = decryptSecret(feed.token_enc);
  if (!refresh) { const e = new Error('The saved Google access could not be read. Please connect Google Calendar again.'); e.code = 'REVOKED'; throw e; }
  return gcal.accessToken(refresh);
};

/** One CRM item as a Google event body. */
const googleBody = (it) => {
  const summary = it.source === 'task' ? `Task: ${it.title}` : it.title;
  const lines = [];
  if (it.detail) lines.push(it.detail);
  if (it.status && it.source !== 'event') lines.push(`Status: ${it.status}`);
  lines.push(`From Travel-Trade CRM: ${config.appUrl}/?tab=calendar`);
  const body = {
    summary: summary.slice(0, 250),
    description: lines.join('\n\n').slice(0, 2000),
    location: it.location || '',
    extendedProperties: { private: { [gcal.CRM_MARK]: '1', crm_key: it.id } },
    reminders: { useDefault: true },
  };
  if (it.all_day || !it.time) {
    body.start = { date: it.date };
    body.end = { date: addDays(it.end_date || it.date, 1) };
  } else {
    const start = isoAt(it.date, it.time);
    let end = it.end_time ? isoAt(it.end_date || it.date, it.end_time) : null;
    if (!end || Date.parse(end) <= Date.parse(start)) end = new Date(Date.parse(start) + (it.source === 'event' ? 60 : 30) * 60000).toISOString();
    body.start = { dateTime: start };
    body.end = { dateTime: end };
  }
  return body;
};

/** What the CRM wants in this person's Google Calendar right now: Map key -> { body, day }. */
const desiredPushes = (feed, now = Date.now()) => {
  const user = userOf(feed.user_id);
  const out = new Map();
  if (!user) return out;
  const set = { ...DEFAULT_PUSH, ...(feed.push || {}) };
  const today = localParts(now).date;
  const items = buildItems({ from: addDays(today, -PUSH_PAST_DAYS), to: addDays(today, PUSH_FUTURE_DAYS), people: [user], me: user, isOwner: isOwnerUser(user), now });
  const allow = { event: set.entries, task: set.tasks, followup: set.followups, lead: set.leads };
  for (const it of items) {
    if (!allow[it.source]) continue;
    if (it.source !== 'lead' && ['Completed', 'Cancelled'].includes(it.status)) continue;
    out.set(it.id, { body: googleBody(it), day: it.end_date || it.date });
  }
  return out;
};

/**
 * Bring the CRM-made events in Google in line with the CRM: add new ones, change changed ones,
 * delete ones that were deleted / completed in the CRM. Past items that only left the window stay in Google.
 * Returns the number of Google calls made.
 */
const pushGoogle = async (feed, now = Date.now(), token = null) => {
  const want = desiredPushes(feed, now);
  const map = { ...(feed.push_map || {}) };
  const windowStart = addDays(localParts(now).date, -PUSH_PAST_DAYS);
  const ops = [];
  let forgot = false;
  for (const [key, w] of want) {
    const h = sha(w.body);
    const cur = map[key];
    if (!cur) ops.push({ type: 'insert', key, body: w.body, h, d: w.day });
    else if (cur.h !== h) ops.push({ type: 'patch', key, body: w.body, h, d: w.day, g: cur.g });
  }
  for (const key of Object.keys(map)) {
    if (want.has(key)) continue;
    if (map[key].d && map[key].d < windowStart) { delete map[key]; forgot = true; continue; }
    ops.push({ type: 'delete', key, g: map[key].g });
  }
  const stamp = new Date(now).toISOString();
  if (!ops.length) {
    const fresh = feedOf(feed.user_id);
    if (fresh && (forgot || !fresh.last_push)) save({ ...fresh, push_map: map, last_push: stamp });
    return 0;
  }
  const tok = token || await tokenFor(feed);
  let calls = 0;
  let failed = 0;
  for (const op of ops.slice(0, PUSH_MAX_OPS)) {
    try {
      if (op.type === 'insert') {
        const ev = await gcal.insertEvent(tok, op.body);
        map[op.key] = { g: ev.id, h: op.h, d: op.d };
      } else if (op.type === 'patch') {
        try {
          await gcal.patchEvent(tok, op.g, op.body);
          map[op.key] = { g: op.g, h: op.h, d: op.d };
        } catch (e) {
          if (e.status !== 404 && e.status !== 410) throw e;
          // The person deleted it in Google: add it again
          const ev = await gcal.insertEvent(tok, op.body);
          map[op.key] = { g: ev.id, h: op.h, d: op.d };
        }
      } else {
        await gcal.deleteEvent(tok, op.g);
        delete map[op.key];
      }
      calls += 1;
    } catch (e) {
      if (e.code === 'REVOKED' || e.code === 'NO_SCOPE') throw e;
      failed += 1;
    }
  }
  const fresh = feedOf(feed.user_id);
  if (fresh) save({ ...fresh, push_map: map, last_push: stamp, push_error: failed ? `${failed} item${failed === 1 ? '' : 's'} could not be sent to Google. Will try again.` : '' });
  return calls;
};

/** Read the person's Google events, then send the CRM items (never throws). */
const syncGoogle = async (feed, now = Date.now()) => {
  const stamp = new Date(now).toISOString();
  try {
    const token = await tokenFor(feed);
    const today = localParts(now).date;
    const from = isoAt(addDays(today, -FEED_PAST_DAYS), '00:00');
    const to = isoAt(addDays(today, FEED_FUTURE_DAYS), '00:00');
    const events = [];
    for (const calId of pickedCalendars(feed)) {
      let list;
      try {
        list = await gcal.listEvents(token, from, to, 1500, calId);
      } catch (e) {
        if (e.status === 404 || e.status === 410 || (e.status === 403 && e.code === 'GOOGLE')) continue; // calendar removed or no longer shared
        throw e;
      }
      // Events of other calendars get the calendar in their id, so two calendars never clash
      for (const ev of list) events.push(calId === 'primary' ? ev : { ...ev, uid: `${calId}|${ev.uid}`.slice(0, 300) });
    }
    // Google Tasks (only when the person allowed them and keeps them switched on)
    if (feed.can_tasks && feed.show_tasks !== false) {
      try {
        events.push(...await gcal.listTasks(token, addDays(today, -FEED_PAST_DAYS), addDays(today, FEED_FUTURE_DAYS)));
      } catch (e) {
        if (e.status === 403 || e.code === 'NO_SCOPE') { const f = feedOf(feed.user_id); if (f) save({ ...f, can_tasks: false }); } else if (e.code !== 'GOOGLE') throw e;
      }
    }
    const fresh = feedOf(feed.user_id);
    if (!fresh) return false;
    const changed = sha(events) !== sha(fresh.events || []);
    const saved = save({ ...fresh, events, last_sync: stamp, last_try: stamp, last_error: '' });
    if (changed) notifyCompany(saved.owner_id);
    await pushGoogle(saved, now, token);
    await ensureWatches(feedOf(feed.user_id), token, now);
    return true;
  } catch (e) {
    const fresh = feedOf(feed.user_id);
    if (fresh) save({ ...fresh, last_error: e.message, last_try: stamp });
    return false;
  }
};

/** Send CRM changes of one person to Google a few seconds after they happen. */
const pushTimers = new Map();
const pushSoon = (userId, delay = 3000) => {
  const feed = feedOf(userId);
  if (!feed || feed.provider !== 'google_oauth') return;
  clearTimeout(pushTimers.get(userId));
  const t = setTimeout(async () => {
    pushTimers.delete(userId);
    const f = feedOf(userId);
    if (!f || syncing.has(f.id)) return;
    syncing.add(f.id);
    try { await pushGoogle(f); } catch (e) {
      const fresh = feedOf(userId);
      if (fresh) save({ ...fresh, last_error: e.message });
    } finally { syncing.delete(f.id); }
  }, delay);
  if (t.unref) t.unref();
  pushTimers.set(userId, t);
};

/* Instant updates from Google (watch channel + web hook) */

// Google calls this address on our own domain; a Vercel rewrite (frontend/vercel.json) passes it on to
// POST /api/v1/calendar/google/notify. GOOGLE_WEBHOOK_URL can point elsewhere; GOOGLE_PUSH_DISABLED=true turns it off.
const webhookUrl = () => String(process.env.GOOGLE_WEBHOOK_URL || `${config.appUrl}/oauth/google/notify`).trim();
const instantOn = () => process.env.GOOGLE_PUSH_DISABLED !== 'true' && /^https:\/\//i.test(webhookUrl());
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/**
 * Make sure Google is watching each calendar the person picked (a new channel when there is none or it ends
 * within a day) and stop watching calendars they untick. Never throws.
 */
const ensureWatches = async (feed, token, now = Date.now()) => {
  if (!feed || feed.provider !== 'google_oauth' || !instantOn()) return;
  const watches = watchesOf(feed);
  const want = pickedCalendars(feed);
  const stops = [];
  let changed = Boolean(feed.watch); // move the old single-channel field into `watches`
  for (const [calId, w] of Object.entries(watches)) {
    if (!want.includes(calId)) { stops.push(w); delete watches[calId]; changed = true; }
  }
  // Some calendars (e.g. public holidays) do not send change notices: remember the failure per calendar,
  // so one such calendar never stops the others; they are still read every few minutes.
  const failedAt = { ...(feed.watch_failed || {}) };
  if (feed.watch_failed_at && !feed.watch_failed) failedAt.primary = feed.watch_failed_at;
  let failed = null;
  for (const calId of want) {
    const old = watches[calId];
    if (old && old.address === webhookUrl() && old.expires - now > WATCH_RENEW_MS) continue;
    if (failedAt[calId] && now - Date.parse(failedAt[calId]) < WATCH_RETRY_MS) continue;
    const id = crypto.randomUUID();
    const secret = crypto.randomBytes(24).toString('hex');
    try {
      const r = await gcal.watchEvents(token, { id, address: webhookUrl(), secret, ttlSec: WATCH_TTL_SEC, calendarId: calId });
      watches[calId] = { id, resource_id: r.resourceId || '', expires: Number(r.expiration) || now + WATCH_TTL_SEC * 1000, token_hash: hashToken(secret), address: webhookUrl() };
      if (old && old.id) stops.push(old);
      delete failedAt[calId];
      changed = true;
    } catch (e) {
      failed = e;
      failedAt[calId] = new Date(now).toISOString();
    }
  }
  for (const calId of Object.keys(failedAt)) if (!want.includes(calId)) delete failedAt[calId];
  const fresh = feedOf(feed.user_id);
  if (!fresh) { for (const w of Object.values(watches)) await gcal.stopChannel(token, w.id, w.resource_id); return; }
  if (changed || failed) {
    save({
      ...fresh, watches, watch: undefined, watch_failed: failedAt, watch_failed_at: null,
      watch_error: failed ? String(failed.message || 'Google did not accept the watch').slice(0, 300) : '',
    });
  }
  for (const w of stops) await gcal.stopChannel(token, w.id, w.resource_id);
};

/** Read one person's Google calendar again shortly (several notices in a row become one read). */
const readTimers = new Map();
const readSoon = (userId, delay = NOTIFY_DELAY_MS) => {
  clearTimeout(readTimers.get(userId));
  const t = setTimeout(async () => {
    readTimers.delete(userId);
    const f = feedOf(userId);
    if (!f || f.provider !== 'google_oauth') return;
    if (syncing.has(f.id)) { readSoon(userId, 1500); return; }
    syncing.add(f.id);
    try { await syncGoogle(f); } finally { syncing.delete(f.id); }
  }, delay);
  if (t.unref) t.unref();
  readTimers.set(userId, t);
};

/** Public: Google's change notice. Answers at once; the read happens just after. */
const googleNotify = (req, res) => {
  res.status(200).end();
  const channel = String(req.get('x-goog-channel-id') || '');
  const token = String(req.get('x-goog-channel-token') || '');
  const state = String(req.get('x-goog-resource-state') || '');
  if (!channel || !token || state === 'sync') return; // "sync" only confirms a new channel
  let watch = null;
  const feed = all().find((r) => {
    if (r.kind !== 'cal_feed' || r.provider !== 'google_oauth') return false;
    watch = Object.values(watchesOf(r)).find((w) => w && w.id === channel) || null;
    return Boolean(watch);
  });
  if (!feed || !watch) return;
  const a = Buffer.from(hashToken(token));
  const b = Buffer.from(String(watch.token_hash || ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return;
  readSoon(feed.user_id);
};

// Google needs the callback on our own domain: crm.travel-trade.co.in/oauth/google/callback is passed on to
// this API by a Vercel rewrite (frontend/vercel.json). Set GOOGLE_REDIRECT_URI to that address on the server.
const redirectUri = () => String(process.env.GOOGLE_REDIRECT_URI || `${config.apiPublicUrl}/api/v1/calendar/google/callback`).trim();
const signState = (payload) => crypto.createHmac('sha256', config.jwtSecret).update(`gcal:${payload}`).digest('base64url');
const makeState = (userId, ownerId) => {
  const payload = Buffer.from(JSON.stringify({ u: userId, o: ownerId, t: Date.now(), n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
  return `${payload}.${signState(payload)}`;
};
const readState = (state) => {
  const [payload, mac] = String(state || '').split('.');
  if (!payload || !mac) return null;
  const good = signState(payload);
  if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Date.now() - s.t < 20 * 60 * 1000 ? s : null;
  } catch { return null; }
};

/** POST /calendar/google/start -> { url } of the Google sign-in page. */
const startGoogle = async (req, res) => {
  if (!gcal.ready()) return ApiResponse.error(res, 'Sign in with Google is not set up on the server yet. Use the secret address for now, or ask the platform admin.', 400);
  const tasks = Boolean(req.body && req.body.tasks === true);
  if (tasks && !tasksOffered()) return ApiResponse.error(res, 'Google Tasks is not switched on yet. Please try again later.', 400);
  return ApiResponse.success(res, { url: gcal.loginUrl(redirectUri(), makeState(req.cal.me.id, req.cal.ownerId), { tasks }) });
};

const backToApp = (res, params) => res.redirect(302, `${config.appUrl}/?${new URLSearchParams({ tab: 'calendar', ...params }).toString()}`);

/** Public: Google sends the person back here after "Allow". */
const googleCallback = async (req, res) => {
  const st = readState(req.query.state);
  if (!st) return backToApp(res, { gcal: 'error', msg: 'The connection link expired. Please press Sign in with Google again.' });
  if (req.query.error || !req.query.code) {
    return backToApp(res, { gcal: 'error', msg: req.query.error === 'access_denied' ? 'Google sign-in was cancelled.' : str(String(req.query.error || 'Google sign-in failed.'), 200) });
  }
  const user = userOf(st.u);
  if (!user || user.is_active === false) return backToApp(res, { gcal: 'error', msg: 'Your CRM login was not found.' });
  try {
    const tokens = await gcal.exchangeCode(String(req.query.code), redirectUri());
    const email = await gcal.emailOf(tokens.access_token);
    const now = new Date().toISOString();
    const old = feedOf(user.id);
    // Switching Google accounts: the CRM-made events stay in the old account
    const sameAccount = old && old.provider === 'google_oauth' && old.google_email === email;
    const rec = save({
      id: old ? old.id : `calfeed_${user.id}`,
      kind: 'cal_feed', owner_id: st.o, user_id: user.id,
      provider: 'google_oauth', label: 'Google Calendar', google_email: email,
      token_enc: encryptSecret(tokens.refresh_token),
      push: { ...DEFAULT_PUSH, ...((old && old.push) || {}) },
      push_map: sameAccount ? (old.push_map || {}) : {},
      can_list: String(tokens.scope || '').split(/\s+/).includes(gcal.LIST_SCOPE),
      can_tasks: String(tokens.scope || '').split(/\s+/).includes(gcal.TASKS_SCOPE),
      // Allowing Google Tasks switches them on; signing in again keeps the person's choice
      show_tasks: String(tokens.scope || '').split(/\s+/).includes(gcal.TASKS_SCOPE) && !(old && old.can_tasks && old.show_tasks === false && sameAccount),
      ...(sameAccount && Array.isArray(old.calendars) ? { calendars: old.calendars, calendar_names: old.calendar_names || {} } : {}),
      // Same account signing in again (e.g. to allow Google Tasks): keep the change-notice channels Google already sends
      ...(sameAccount ? { watches: watchesOf(old), watch_failed: old.watch_failed || {} } : {}),
      events: [], last_sync: null, last_try: null, last_error: '',
      created_at: now,
    });
    await syncGoogle(rec);
    const fresh = feedOf(user.id);
    if (fresh && fresh.last_error) return backToApp(res, { gcal: 'error', msg: fresh.last_error.slice(0, 200) });
    return backToApp(res, { gcal: 'connected', n: String((fresh && fresh.events && fresh.events.length) || 0) });
  } catch (err) {
    return backToApp(res, { gcal: 'error', msg: str(err.message, 200) });
  }
};

/** Google Tasks: allowed by the person (can_tasks) and switched on (show_tasks). */
// GOOGLE_TASKS_ENABLED=true once tasks.readonly is added to the app in Google Cloud (Data Access); until then the
// "Show my Google Tasks" button stays hidden, so nobody is sent to Google for a permission the app does not list yet.
const tasksOffered = () => process.env.GOOGLE_TASKS_ENABLED === 'true';
const tasksInfo = (feed) => ({ tasks_available: tasksOffered() || Boolean(feed.can_tasks), can_tasks: Boolean(feed.can_tasks), show_tasks: Boolean(feed.can_tasks) && feed.show_tasks !== false });

/** GET /calendar/feed/calendars -> the person's Google calendars and which ones the CRM reads. */
const getGoogleCalendars = async (req, res) => {
  const feed = feedOf(req.cal.me.id);
  if (!feed || feed.provider !== 'google_oauth') return ApiResponse.error(res, 'Sign in with Google first.', 400);
  const picked = pickedCalendars(feed);
  if (!feed.can_list) {
    return ApiResponse.success(res, { can_list: false, ...tasksInfo(feed), calendars: [{ id: 'primary', name: feed.google_email || 'My calendar', primary: true, color: '', selected: picked.includes('primary') }] });
  }
  let list;
  try {
    list = await gcal.listCalendars(await tokenFor(feed));
  } catch (e) {
    if (e.status === 403) {
      // The permission was not ticked: ask to sign in again
      const f = feedOf(req.cal.me.id);
      if (f) save({ ...f, can_list: false });
      return ApiResponse.success(res, { can_list: false, ...tasksInfo(feed), calendars: [{ id: 'primary', name: feed.google_email || 'My calendar', primary: true, color: '', selected: picked.includes('primary') }] });
    }
    return ApiResponse.error(res, e.message, 502);
  }
  const names = {};
  for (const c of list) names[c.id] = c.name;
  const f = feedOf(req.cal.me.id);
  if (f) save({ ...f, calendar_names: names });
  return ApiResponse.success(res, { can_list: true, ...tasksInfo(feed), calendars: list.map((c) => ({ ...c, selected: picked.includes(c.id) })) });
};

/** PUT /calendar/feed/calendars { ids: [...] } -> read only these calendars (none is allowed). */
const setGoogleCalendars = async (req, res) => {
  const feed = feedOf(req.cal.me.id);
  if (!feed || feed.provider !== 'google_oauth') return ApiResponse.error(res, 'Sign in with Google first.', 400);
  const raw = req.body && req.body.ids;
  if (!Array.isArray(raw)) return ApiResponse.error(res, 'Choose the calendars to show.', 400);
  const known = new Set(['primary', ...Object.keys(feed.calendar_names || {})]);
  const ids = [...new Set(raw.filter((x) => typeof x === 'string'))];
  if (ids.some((x) => !known.has(x))) return ApiResponse.error(res, 'One of these calendars was not found. Close this window and open it again.', 400);
  if (ids.length > MAX_PICKED_CALENDARS) return ApiResponse.error(res, `Choose at most ${MAX_PICKED_CALENDARS} calendars.`, 400);
  const showTasks = typeof req.body.tasks === 'boolean' ? req.body.tasks : feed.show_tasks;
  save({ ...feed, calendars: ids, show_tasks: showTasks });
  // Read again now so the calendar shows the new choice straight away
  const f = feedOf(req.cal.me.id);
  if (!syncing.has(f.id)) {
    syncing.add(f.id);
    try { await syncGoogle(f); } finally { syncing.delete(f.id); }
  } else readSoon(req.cal.me.id, 1500);
  const fresh = feedOf(req.cal.me.id);
  notifyCompany(fresh.owner_id);
  const tasksNote = fresh.can_tasks ? (fresh.show_tasks !== false ? ' Your Google Tasks show too.' : '') : '';
  return ApiResponse.success(res, feedStatus(fresh), (ids.length ? `Saved. ${ids.length} calendar${ids.length === 1 ? '' : 's'} will show in the CRM.` : 'Saved. No Google calendar will show in the CRM; your CRM items still go to Google.') + tasksNote);
};

/** PUT /calendar/feed/settings { push: { entries, tasks, followups, leads } } */
const updateFeedSettings = async (req, res) => {
  const feed = feedOf(req.cal.me.id);
  if (!feed || feed.provider !== 'google_oauth') return ApiResponse.error(res, 'Sign in with Google first.', 400);
  const p = (req.body && req.body.push) || {};
  const push = { ...DEFAULT_PUSH, ...(feed.push || {}) };
  for (const k of Object.keys(DEFAULT_PUSH)) if (typeof p[k] === 'boolean') push[k] = p[k];
  const rec = save({ ...feed, push });
  pushSoon(req.cal.me.id, 500);
  return ApiResponse.success(res, feedStatus(rec), 'Saved. Google Calendar will be updated in a moment.');
};

/* ------------------------------------------------------------------ */
/* Background refresh                                                  */
/* ------------------------------------------------------------------ */

let timer = null;
const refreshAll = async (now = Date.now()) => {
  const feeds = all().filter((r) => r.kind === 'cal_feed');
  let done = 0;
  for (const feed of feeds) {
    // A removed staff login takes its connected calendar with it
    if (dataStore.users.length && !dataStore.users.some((u) => u.id === feed.user_id)) {
      if (feed.provider === 'google_oauth') gcal.revoke(decryptSecret(feed.token_enc)).catch(() => {});
      remove(feed.id);
      continue;
    }
    if (syncing.has(feed.id)) continue;
    const last = Date.parse(feed.last_try || feed.last_sync || 0) || 0;
    const every = feed.provider === 'google_oauth' ? GOOGLE_REFRESH_MS : FEED_REFRESH_MS;
    if (now - last < every - 30000) {
      // Between reads, two-way calendars still send CRM changes (task done, follow-up moved…)
      if (feed.provider === 'google_oauth' && !feed.last_error) {
        syncing.add(feed.id);
        try { await pushGoogle(feed, now); } catch (e) { const f = feedOf(feed.user_id); if (f) save({ ...f, last_error: e.message }); } finally { syncing.delete(feed.id); }
      }
      continue;
    }
    syncing.add(feed.id);
    try { await syncFeed(feed, now); done += 1; } finally { syncing.delete(feed.id); }
  }
  return done;
};
const startCalendarSync = () => {
  if (timer) return;
  // First run a minute after start, then every 5 minutes (each feed itself is refreshed every 15)
  setTimeout(() => refreshAll().catch(() => {}), 60000).unref();
  timer = setInterval(() => refreshAll().catch(() => {}), 5 * 60000);
  timer.unref();
};

module.exports = {
  requireCompany,
  getCalendar,
  createEvent,
  updateEvent,
  deleteEvent,
  getFeed,
  connectFeed,
  syncNow,
  disconnectFeed,
  startGoogle,
  googleCallback,
  googleNotify,
  liveCalendar,
  getGoogleCalendars,
  setGoogleCalendars,
  updateFeedSettings,
  startCalendarSync,
  // for tests
  _internal: { checkFeedUrl, buildItems, normTime, dayOf, refreshAll, fetchFeed, pushGoogle, desiredPushes, makeState, ensureWatches, liveStreams },
};
