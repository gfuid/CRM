/**
 * Google Calendar API (two-way calendar sync, "Sign in with Google").
 *
 * Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (Google Cloud → APIs & Services → Credentials → OAuth client, "Web application").
 * Scope: calendar.events (read the person's events, and add / change / delete the events the CRM itself made) + email.
 * Instant updates: events.watch sends a web hook to the CRM when the person's calendar changes.
 * GOOGLE_OAUTH_DIALOG / GOOGLE_TOKEN_URL / GOOGLE_CAL_API / GOOGLE_USERINFO_URL / GOOGLE_REVOKE_URL can point to a fake server in tests.
 */

// calendarlist.readonly: the names of the person's calendars, so they can choose which ones the CRM reads
const LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events', LIST_SCOPE];
// tasks.readonly: the person's Google Tasks (with a due date) shown in the CRM calendar. Asked only when the person
// presses "Show my Google Tasks" (an extra Google permission), so the normal calendar sign-in never changes.
const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks.readonly';
/** Private marker on every event the CRM creates, so they are never read back as the person's own events. */
const CRM_MARK = 'ttcrm';

const clientId = () => String(process.env.GOOGLE_CLIENT_ID || '').trim();
const clientSecret = () => String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
const dialogUrl = () => process.env.GOOGLE_OAUTH_DIALOG || 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenUrl = () => process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const apiBase = () => (process.env.GOOGLE_CAL_API || 'https://www.googleapis.com/calendar/v3').replace(/\/$/, '');
const tasksBase = () => (process.env.GOOGLE_TASKS_API || 'https://tasks.googleapis.com/tasks/v1').replace(/\/$/, '');
const userinfoUrl = () => process.env.GOOGLE_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';
const revokeUrl = () => process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';

const ready = () => Boolean(clientId() && clientSecret());

const fail = (message, code, status) => { const e = new Error(message); e.code = code; e.status = status; return e; };

const readJson = async (res) => { try { return await res.json(); } catch { return {}; } };

/** The Google sign-in page. */
const loginUrl = (redirectUri, state, { tasks = false } = {}) => {
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (tasks ? [...SCOPES, TASKS_SCOPE] : SCOPES).join(' '),
    access_type: 'offline', // a refresh token, so the CRM keeps working after the hour-long access token ends
    prompt: 'consent', // always return a refresh token, also when the person connected before
    include_granted_scopes: 'true',
    state,
  });
  return `${dialogUrl()}?${q.toString()}`;
};

const tokenCall = async (params) => {
  let res;
  try {
    res = await fetch(tokenUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }).toString(),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw fail('Could not reach Google. Please try again in a minute.', 'NETWORK');
  }
  const j = await readJson(res);
  if (!res.ok) {
    if (j.error === 'invalid_grant') throw fail('Google access was removed or has expired. Please connect Google Calendar again.', 'REVOKED', 401);
    throw fail(`Google refused the request (${j.error_description || j.error || res.status}).`, 'GOOGLE', res.status);
  }
  return j;
};

/** Code from the sign-in page -> { refresh_token, access_token, expires_in, scope }. */
const exchangeCode = async (code, redirectUri) => {
  const j = await tokenCall({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  if (!j.refresh_token) throw fail('Google did not give long-term access. Please connect again and allow access.', 'NO_REFRESH');
  const granted = String(j.scope || '').split(/\s+/);
  if (!granted.includes('https://www.googleapis.com/auth/calendar.events')) {
    throw fail('Calendar access was not allowed. Connect again and tick "See, edit, share and permanently delete … calendars" (or the events box).', 'NO_SCOPE');
  }
  return j;
};

/** Refresh token -> short-lived access token. */
const accessToken = async (refreshToken) => {
  const j = await tokenCall({ refresh_token: refreshToken, grant_type: 'refresh_token' });
  return j.access_token;
};

const emailOf = async (token) => {
  try {
    const res = await fetch(userinfoUrl(), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    const j = await readJson(res);
    return res.ok ? String(j.email || '') : '';
  } catch { return ''; }
};

const api = async (token, method, path, body, base = apiBase()) => {
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw fail('Could not reach Google Calendar. Will try again.', 'NETWORK');
  }
  if (res.status === 204) return {};
  const j = await readJson(res);
  if (!res.ok) {
    const msg = (j.error && (j.error.message || j.error.status)) || `HTTP ${res.status}`;
    if (res.status === 401) throw fail('Google access has expired. Please connect Google Calendar again.', 'REVOKED', 401);
    if (res.status === 403 && /insufficient|scope/i.test(msg)) throw fail('Calendar access was not allowed. Please connect Google Calendar again.', 'NO_SCOPE', 403);
    throw fail(`Google Calendar error: ${msg}`, 'GOOGLE', res.status);
  }
  return j;
};

/**
 * The person's own events on their main calendar between two instants (repeats expanded by Google),
 * in the same shape as the iCal reader: { uid, title, location, all_day, start, end }.
 * Events the CRM made are left out.
 */
const listEvents = async (token, fromIso, toIso, max = 1500, calendarId = 'primary') => {
  const out = [];
  let pageToken = '';
  for (let page = 0; page < 10 && out.length < max; page += 1) {
    const q = new URLSearchParams({ timeMin: fromIso, timeMax: toIso, singleEvents: 'true', orderBy: 'startTime', maxResults: '500', showDeleted: 'false' });
    if (pageToken) q.set('pageToken', pageToken);
    const j = await api(token, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${q.toString()}`);
    for (const ev of j.items || []) {
      if (ev.status === 'cancelled') continue;
      if (ev.extendedProperties && ev.extendedProperties.private && ev.extendedProperties.private[CRM_MARK]) continue;
      if (ev.eventType === 'workingLocation') continue;
      const s = ev.start || {};
      const e = ev.end || {};
      const allDay = Boolean(s.date && !s.dateTime);
      const start = allDay ? `${s.date}T00:00:00.000Z` : new Date(s.dateTime).toISOString();
      const end = allDay ? `${e.date || s.date}T00:00:00.000Z` : new Date(e.dateTime || s.dateTime).toISOString();
      out.push({ uid: String(ev.id || ev.iCalUID || '').slice(0, 200), title: String(ev.summary || '(No title)').slice(0, 200), location: String(ev.location || '').slice(0, 200), all_day: allDay, start, end });
      if (out.length >= max) break;
    }
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
};

const insertEvent = async (token, body) => api(token, 'POST', '/calendars/primary/events', body);
const patchEvent = async (token, id, body) => api(token, 'PATCH', `/calendars/primary/events/${encodeURIComponent(id)}`, body);
/** Delete one CRM-made event; an event the person already deleted is fine. */
const deleteEvent = async (token, id) => {
  try {
    await api(token, 'DELETE', `/calendars/primary/events/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404 || e.status === 410) return;
    throw e;
  }
};

/**
 * Ask Google to tell the CRM (a POST to `address`) whenever the person's main calendar changes.
 * Google sends the channel id and our secret token back as X-Goog-Channel-ID / X-Goog-Channel-Token headers.
 * Returns { resourceId, expiration } (expiration in ms since 1970, as a string).
 */
const watchEvents = async (token, { id, address, secret, ttlSec, calendarId = 'primary' }) => api(token, 'POST', `/calendars/${encodeURIComponent(calendarId)}/events/watch`, {
  id, type: 'web_hook', address, token: secret, params: { ttl: String(ttlSec) },
});
/** Stop a watch channel (never throws: an expired or unknown channel is fine). */
const stopChannel = async (token, id, resourceId) => {
  try { await api(token, 'POST', '/channels/stop', { id, resourceId }); } catch { /* already gone */ }
};

/**
 * The calendars the person made themselves (needs LIST_SCOPE): [{ id, name, primary, color }].
 * Calendars they only follow (public holidays, someone else's shared calendar) are left out.
 * The main calendar has id 'primary'.
 */
const listCalendars = async (token) => {
  const out = [];
  let pageToken = '';
  for (let page = 0; page < 5; page += 1) {
    const q = new URLSearchParams({ minAccessRole: 'owner', maxResults: '250' });
    if (pageToken) q.set('pageToken', pageToken);
    const j = await api(token, 'GET', `/users/me/calendarList?${q.toString()}`);
    for (const c of j.items || []) {
      if (c.deleted || c.hidden) continue;
      if (!c.primary && c.accessRole !== 'owner') continue;
      out.push({ id: c.primary ? 'primary' : String(c.id || '').slice(0, 300), name: String(c.summaryOverride || c.summary || c.id || 'Calendar').slice(0, 120), primary: Boolean(c.primary), color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor || '') ? c.backgroundColor : '' });
    }
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
  }
  out.sort((a, b) => (b.primary - a.primary) || a.name.localeCompare(b.name));
  return out;
};

/**
 * Google Tasks with a due date between two days (needs TASKS_SCOPE), from every task list:
 * [{ uid, title, all_day: true, start, end, done }]. Google keeps only the day of a task, not a time.
 */
const listTasks = async (token, fromDay, toDay, max = 500) => {
  const out = [];
  const lists = await api(token, 'GET', '/users/@me/lists?maxResults=100', undefined, tasksBase());
  for (const l of (lists.items || []).slice(0, 20)) {
    let pageToken = '';
    for (let page = 0; page < 5 && out.length < max; page += 1) {
      const q = new URLSearchParams({ dueMin: `${fromDay}T00:00:00.000Z`, dueMax: `${toDay}T00:00:00.000Z`, showCompleted: 'true', showHidden: 'true', maxResults: '100' });
      if (pageToken) q.set('pageToken', pageToken);
      const j = await api(token, 'GET', `/lists/${encodeURIComponent(l.id)}/tasks?${q.toString()}`, undefined, tasksBase());
      for (const t of j.items || []) {
        if (t.deleted || !t.due) continue;
        const day = String(t.due).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        const next = new Date(Date.parse(`${day}T00:00:00Z`) + 864e5).toISOString();
        const done = t.status === 'completed';
        out.push({ uid: `gtask|${String(t.id || '').slice(0, 200)}`, title: `${done ? 'Task done' : 'Task'}: ${String(t.title || '(No title)').slice(0, 180)}`, location: '', all_day: true, start: `${day}T00:00:00.000Z`, end: next, done });
        if (out.length >= max) break;
      }
      pageToken = j.nextPageToken || '';
      if (!pageToken) break;
    }
  }
  return out;
};

const revoke = async (refreshToken) => {
  try {
    await fetch(revokeUrl(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: refreshToken }).toString(), signal: AbortSignal.timeout(10000) });
  } catch { /* the token is deleted on our side anyway */ }
};

module.exports = { ready, loginUrl, exchangeCode, accessToken, emailOf, listEvents, insertEvent, patchEvent, deleteEvent, watchEvents, stopChannel, listCalendars, listTasks, revoke, CRM_MARK, SCOPES, LIST_SCOPE, TASKS_SCOPE };
