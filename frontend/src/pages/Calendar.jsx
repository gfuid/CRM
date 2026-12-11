import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, CalendarDays, Plus, Loader2, X, Trash2, Save, RefreshCw, Link2, Unlink, ListTodo, CalendarClock,
  Phone, StickyNote, MapPin, Users, AlertCircle, CheckCircle2, ExternalLink, Eye, EyeOff, FileDown, Check,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { CalendarFlow, GoogleSetupSteps, NoGoogleCalendarYet } from '../components/calendar/CalendarHelp';

const CALENDAR_GUIDE_PDF = '/guides/calendar-google-setup-guide.pdf';

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-card';
const input = 'w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:outline-none';
const label = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1';
const btn = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${btn} bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm`;
const secondary = `${btn} bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700`;
const cal = (path = '', method = 'GET', data) => api.request(`/calendar${path}`, { method, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });

// One colour per person (owner first). Chips use a light tint + a solid left bar.
const PALETTE = [
  { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200', dot: 'bg-emerald-500' },
  { bar: 'bg-sky-500', chip: 'bg-sky-50 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200', dot: 'bg-sky-500' },
  { bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200', dot: 'bg-amber-500' },
  { bar: 'bg-rose-500', chip: 'bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200', dot: 'bg-rose-500' },
  { bar: 'bg-violet-500', chip: 'bg-violet-50 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200', dot: 'bg-violet-500' },
  { bar: 'bg-teal-500', chip: 'bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200', dot: 'bg-teal-500' },
  { bar: 'bg-orange-500', chip: 'bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-200', dot: 'bg-orange-500' },
  { bar: 'bg-fuchsia-500', chip: 'bg-fuchsia-50 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-200', dot: 'bg-fuchsia-500' },
  { bar: 'bg-lime-600', chip: 'bg-lime-50 text-lime-800 dark:bg-lime-500/15 dark:text-lime-200', dot: 'bg-lime-600' },
  { bar: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200', dot: 'bg-indigo-500' },
];

const SOURCES = {
  event: { label: 'Calendar entry', short: 'Entries', icon: StickyNote },
  task: { label: 'Task', short: 'Tasks', icon: ListTodo, tab: 'tasks' },
  followup: { label: 'Follow-up', short: 'Follow-ups', icon: CalendarClock, tab: 'followup' },
  lead: { label: 'Lead follow-up', short: 'Lead calls', icon: Phone, tab: 'leads' },
  google: { label: 'Google Calendar', short: 'Google', icon: CalendarDays },
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const mondayOf = (iso) => { const d = dateOf(iso); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return isoOf(d); };
const fmtDay = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => dateOf(iso).toLocaleDateString('en-IN', opts);
const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
const timeLabel = (it) => (it.all_day ? 'All day' : `${fmtTime(it.time)}${it.end_time && !it.end_date ? ` – ${fmtTime(it.end_time)}` : ''}`);
const isDone = (it) => ['Completed', 'Cancelled'].includes(it.status);
const ago = (iso) => {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

function Notice({ type = 'info', children, onClose }) {
  const cls = type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200' : type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200' : 'bg-slate-50 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300';
  const Icon = type === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-xs ${cls}`}><Icon size={14} className="shrink-0 mt-px" /><div className="min-w-0 flex-1">{children}</div>{onClose && <button className="cursor-pointer" onClick={onClose} aria-label="Close message"><X size={13} /></button>}</div>;
}

function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 dark:bg-slate-950/70" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl`}>
        <div className="sticky top-0 bg-white dark:bg-slate-900 flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2>
          <button onClick={onClose} className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit an entry                                                 */
/* ------------------------------------------------------------------ */

function EntryForm({ initial, members, isOwner, me, onClose, onSaved }) {
  const editing = Boolean(initial && initial.ref_id);
  const [f, setF] = useState(() => ({
    title: initial?.title || '',
    date: initial?.date || isoOf(new Date()),
    end_date: initial?.end_date || '',
    all_day: Boolean(initial?.all_day),
    start_time: initial?.time || '10:00',
    end_time: initial?.end_time || '',
    user_id: initial?.user_id || me,
    location: initial?.location || '',
    note: initial?.detail || '',
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (patch) => setF((p) => ({ ...p, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = { ...f, end_date: f.end_date || '' };
      if (editing) await cal(`/events/${initial.ref_id}`, 'PUT', body);
      else await cal('/events', 'POST', body);
      onSaved(editing ? 'Entry updated' : 'Added to the calendar');
    } catch (ex) {
      setErr(ex.message || 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? 'Edit calendar entry' : 'Add to calendar'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" data-cal-form>
        {err && <Notice type="error">{err}</Notice>}
        <div>
          <label className={label} htmlFor="cal-title">What</label>
          <input id="cal-title" className={input} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Meeting with Al Noor Foods" maxLength={160} autoFocus required />
        </div>
        {isOwner && members.length > 1 && (
          <div>
            <label className={label} htmlFor="cal-user">Whose calendar</label>
            <select id="cal-user" className={input} value={f.user_id} onChange={(e) => set({ user_id: e.target.value })}>
              {members.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (me)` : m.name}</option>)}
            </select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="cal-date">Date</label>
            <input id="cal-date" type="date" className={input} value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </div>
          <div>
            <label className={label} htmlFor="cal-end-date">Until (optional)</label>
            <input id="cal-end-date" type="date" className={input} value={f.end_date} min={f.date} onChange={(e) => set({ end_date: e.target.value })} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
          <input type="checkbox" className="accent-emerald-600" checked={f.all_day} onChange={(e) => set({ all_day: e.target.checked })} /> All day
        </label>
        {!f.all_day && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="cal-start">Start</label>
              <input id="cal-start" type="time" className={input} value={f.start_time} onChange={(e) => set({ start_time: e.target.value })} required />
            </div>
            <div>
              <label className={label} htmlFor="cal-end">End (optional)</label>
              <input id="cal-end" type="time" className={input} value={f.end_time} onChange={(e) => set({ end_time: e.target.value })} />
            </div>
          </div>
        )}
        <div>
          <label className={label} htmlFor="cal-loc">Where (optional)</label>
          <input id="cal-loc" className={input} value={f.location} onChange={(e) => set({ location: e.target.value })} placeholder="Office, Zoom, buyer's warehouse…" maxLength={200} />
        </div>
        <div>
          <label className={label} htmlFor="cal-note">Notes (optional)</label>
          <textarea id="cal-note" rows={3} className={input} value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={1000} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={secondary} onClick={onClose}>Cancel</button>
          <button type="submit" className={primary} disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {editing ? 'Save changes' : 'Add'}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Connect my Google calendar                                          */
/* ------------------------------------------------------------------ */

const PUSH_OPTIONS = [
  { key: 'entries', label: 'Calendar entries', hint: 'Meetings, visits, leave you add here' },
  { key: 'tasks', label: 'Tasks', hint: 'Open tasks with their deadline' },
  { key: 'followups', label: 'Follow-ups', hint: 'From the Follow up page' },
  { key: 'leads', label: 'Lead calls', hint: 'Next follow-up date of your leads' },
];

function GoogleLogo({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function SecretAddressForm({ busy, url, setUrl, show, setShow, onSubmit }) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-2 rounded-xl border-2 border-emerald-200 dark:border-emerald-500/30 p-3">
      <label className={label} htmlFor="cal-feed-url">Paste the secret address here</label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input id="cal-feed-url" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} className={`${input} pr-8`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" required />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer" aria-label={show ? 'Hide address' : 'Show address'}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>
        </div>
        <button type="submit" className={primary} disabled={Boolean(busy) || !url.trim()}>{busy === 'connect' ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Connect</button>
      </div>
      <p className="text-[11px] text-slate-500">Outlook works too: Outlook on the web → Settings → Calendar → Shared calendars → Publish a calendar → copy the <b>ICS</b> link.</p>
    </form>
  );
}

function SecretAddressSteps({ connected }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="font-semibold text-slate-800 dark:text-slate-100">{connected ? 'Connect a different calendar' : 'Step by step (about 2 minutes, once, on a computer)'}</div>
        <a className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold hover:underline" href={CALENDAR_GUIDE_PDF} target="_blank" rel="noreferrer" data-cal-pdf><FileDown size={13} /> PDF guide</a>
      </div>
      <GoogleSetupSteps columns={2} />
      <p className="mt-2">
        Shortcut: <a className="text-emerald-700 dark:text-emerald-300 underline" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">open Google Calendar settings <ExternalLink size={11} className="inline" /></a> (opens in a new tab, then do steps 2 to 4).
      </p>
    </div>
  );
}

/** Which of my Google calendars show in the CRM (each person chooses; the main one until they do). */
function GoogleCalendarPicker({ isOwner, onSignIn, onAllowTasks, onSaved, busy: outerBusy }) {
  const [list, setList] = useState(null);
  const [canList, setCanList] = useState(true);
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  // Google Tasks: allowed by the person (an extra Google permission) and switched on
  const [canTasks, setCanTasks] = useState(false);
  const [savedTasks, setSavedTasks] = useState(false);
  const [tasksOn, setTasksOn] = useState(false);
  const [tasksAvailable, setTasksAvailable] = useState(false);

  useEffect(() => {
    let live = true;
    cal('/feed/calendars')
      .then((r) => {
        if (!live) return;
        setList(r.data.calendars); setCanList(r.data.can_list); setPicked(r.data.calendars.filter((c) => c.selected).map((c) => c.id));
        setTasksAvailable(Boolean(r.data.tasks_available)); setCanTasks(Boolean(r.data.can_tasks)); setSavedTasks(Boolean(r.data.show_tasks)); setTasksOn(Boolean(r.data.show_tasks));
      })
      .catch((e) => live && setMsg({ type: 'error', text: e.message }));
    return () => { live = false; };
  }, []);

  const saved = list ? list.filter((c) => c.selected).map((c) => c.id).sort().join(',') : '';
  const dirty = list && ([...picked].sort().join(',') !== saved || (canTasks && tasksOn !== savedTasks));
  const toggle = (id, on) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      const r = await cal('/feed/calendars', 'PUT', canTasks ? { ids: picked, tasks: tasksOn } : { ids: picked });
      setList((l) => l.map((c) => ({ ...c, selected: picked.includes(c.id) })));
      setSavedTasks(tasksOn);
      setMsg({ type: 'success', text: r.message });
      onSaved(r.data);
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-100 dark:border-emerald-500/20 p-3" data-cal-pick>
      <div className="font-semibold text-slate-800 dark:text-slate-100 mb-0.5">Which Google calendars show in the CRM</div>
      <p className="text-[11px] text-slate-500 mb-2">{isOwner ? 'Only the calendars you tick are read.' : 'Only the calendars you tick are read. Your company owner sees only these, so keep personal calendars unticked.'}</p>
      {msg && <div className="mb-2"><Notice type={msg.type} onClose={() => setMsg(null)}>{msg.text}</Notice></div>}
      {!list ? (
        !msg && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={14} className="animate-spin" /> Loading your calendars…</div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {list.map((c) => (
              <label key={c.id} className="flex items-center gap-2 cursor-pointer select-none min-w-0" data-cal-pick-item={c.primary ? 'primary' : 'other'}>
                <input type="checkbox" className="accent-emerald-600" checked={picked.includes(c.id)} disabled={saving || Boolean(outerBusy)} onChange={(e) => toggle(c.id, e.target.checked)} />
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c.color || '#4285F4' }} />
                <span className="truncate font-medium text-slate-800 dark:text-slate-100" title={c.name}>{c.name}</span>
                {c.primary && <span className="text-[10px] text-slate-500 shrink-0">main</span>}
              </label>
            ))}
          </div>
          {tasksAvailable && <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800" data-cal-pick-tasks>
            {canTasks ? (
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" className="accent-emerald-600" checked={tasksOn} disabled={saving || Boolean(outerBusy)} onChange={(e) => setTasksOn(e.target.checked)} />
                <ListTodo size={13} className="text-blue-600 shrink-0" />
                <span className="font-medium text-slate-800 dark:text-slate-100">Google Tasks</span>
                <span className="text-[10px] text-slate-500">tasks with a date, on their day</span>
              </label>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>Want your Google Tasks in the CRM calendar too?</span>
                <button className={`${secondary} !py-1`} onClick={onAllowTasks} disabled={Boolean(outerBusy)} data-cal-allow-tasks><GoogleLogo size={13} /> Show my Google Tasks</button>
              </div>
            )}
          </div>}
          {!canList && (
            <div className="mt-2 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-2 text-[11px] text-amber-900 dark:text-amber-100" data-cal-pick-signin>
              To choose your other calendars (for example a work or holidays calendar), sign in with Google again and allow the CRM to see your calendar list.
              <button className={`${secondary} mt-1.5 !py-1`} onClick={onSignIn} disabled={Boolean(outerBusy)}><GoogleLogo size={13} /> Sign in with Google again</button>
            </div>
          )}
          {dirty && (
            <div className="mt-2 flex items-center gap-2">
              <button className={primary} onClick={save} disabled={saving} data-cal-pick-save>{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button>
              {picked.length === 0 && <span className="text-[11px] text-slate-500">No Google events will show; your CRM items still go to Google.</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function GoogleConnect({ isOwner, onClose, onChanged }) {
  const [status, setStatus] = useState(null);
  const [url, setUrl] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => cal('/feed').then((r) => setStatus(r.data)).catch((e) => setMsg({ type: 'error', text: e.message })), []);
  useEffect(() => { load(); }, [load]);

  const run = async (what, fn) => {
    setBusy(what); setMsg(null);
    try {
      const r = await fn();
      setStatus(r.data);
      setMsg({ type: 'success', text: r.message });
      setUrl('');
      onChanged();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
      load();
    } finally {
      setBusy('');
    }
  };
  const signIn = async (opts) => {
    setBusy('google'); setMsg(null);
    try {
      const r = await cal('/google/start', 'POST', opts && opts.tasks ? { tasks: true } : undefined);
      window.location.assign(r.data.url);
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
      setBusy('');
    }
  };
  const setPush = (key, value) => run(`push-${key}`, () => cal('/feed/settings', 'PUT', { push: { [key]: value } }));
  const disconnect = () => {
    const twoWay = status && status.two_way;
    const text = twoWay
      ? 'Disconnect Google Calendar?\n\nThe CRM items it added to your Google Calendar will be removed from Google, and your Google events will be removed from the CRM. Your own Google events are not touched.'
      : 'Disconnect your Google Calendar? Its events will be removed from the CRM.';
    if (window.confirm(text)) run('off', () => cal('/feed', 'DELETE'));
  };

  const oauth = Boolean(status && status.oauth_available);
  const twoWay = Boolean(status && status.connected && status.two_way);
  const secretForm = <SecretAddressForm busy={busy} url={url} setUrl={setUrl} show={show} setShow={setShow} onSubmit={() => run('connect', () => cal('/feed', 'POST', { url }))} />;

  return (
    <Modal title="Connect my Google Calendar" onClose={onClose} wide>
      <div className="space-y-4 text-xs text-slate-600 dark:text-slate-300" data-cal-google>
        {msg && <Notice type={msg.type} onClose={() => setMsg(null)}>{msg.text}</Notice>}
        {!status ? (
          <div className="flex items-center gap-2 text-slate-500"><Loader2 size={14} className="animate-spin" /> Loading…</div>
        ) : status.connected ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 p-4 space-y-2" data-cal-connected>
            <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
              {twoWay ? <GoogleLogo size={15} /> : <CheckCircle2 size={15} />}
              {twoWay ? <>Connected to Google as {status.google_email || 'your Google account'} · both ways</> : <>{status.label || 'Google Calendar'} is connected · read only</>}
            </div>
            <div>
              {status.events} Google event{status.events === 1 ? '' : 's'} shown in the CRM. Last refreshed {ago(status.last_sync)}.
              {twoWay ? ` ${status.pushed || 0} CRM item${status.pushed === 1 ? ' is' : 's are'} in your Google Calendar.` : ' It refreshes by itself every 15 minutes.'}
              {twoWay && status.instant && ' Changes you make in Google Calendar show here within seconds.'}
            </div>
            {status.last_error && <Notice type="error">Last refresh failed: {status.last_error}</Notice>}
            {twoWay && (
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-100 dark:border-emerald-500/20 p-3" data-cal-push>
                <div className="font-semibold text-slate-800 dark:text-slate-100 mb-1.5">Send to my Google Calendar</div>
                <div className="grid sm:grid-cols-2 gap-1.5">
                  {PUSH_OPTIONS.map((o) => {
                    const on = status.push ? status.push[o.key] !== false : true;
                    return (
                      <label key={o.key} className="flex items-start gap-2 cursor-pointer select-none">
                        <input type="checkbox" className="accent-emerald-600 mt-0.5" checked={on} disabled={Boolean(busy)} onChange={(e) => setPush(o.key, e.target.checked)} />
                        <span><span className="font-medium text-slate-800 dark:text-slate-100">{o.label}</span><span className="block text-[11px] text-slate-500">{o.hint}</span></span>
                      </label>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-slate-500">They show in Google with “From Travel-Trade CRM”. Changes in the CRM update them within a few minutes; a finished task or deleted entry is removed. Change them in the CRM, not in Google.</p>
              </div>
            )}
            {twoWay && <GoogleCalendarPicker isOwner={isOwner} busy={busy} onSignIn={() => signIn()} onAllowTasks={() => signIn({ tasks: true })} onSaved={(s) => { setStatus(s); onChanged(); }} />}
            <div className="flex flex-wrap gap-2 pt-1">
              <button className={secondary} disabled={Boolean(busy)} onClick={() => run('sync', () => cal('/feed/sync', 'POST'))}>{busy === 'sync' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh now</button>
              <button className={`${secondary} !text-rose-600`} disabled={Boolean(busy)} onClick={disconnect}>{busy === 'off' ? <Loader2 size={14} className="animate-spin" /> : <Unlink size={14} />} Disconnect</button>
              {!twoWay && oauth && <button className={primary} disabled={Boolean(busy)} onClick={signIn}><GoogleLogo size={14} /> Switch to Sign in with Google (both ways)</button>}
            </div>
          </div>
        ) : null}

        {status && !twoWay && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
            <div className="font-semibold text-slate-800 dark:text-slate-100 mb-2">How it works</div>
            <CalendarFlow compact oauthAvailable={oauth} />
          </div>
        )}

        {status && !status.connected && oauth && (
          <div className="rounded-xl border-2 border-sky-200 dark:border-sky-500/30 bg-sky-50/50 dark:bg-sky-500/5 p-4 space-y-2" data-cal-oauth>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">Sign in with Google <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200">Recommended</span></div>
            <ul className="space-y-1">
              <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" />Your Google events show here.</li>
              <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" />Your CRM tasks, follow-ups and entries go to your Google Calendar, so your phone reminds you.</li>
              <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" />Works on a phone too. No address to copy.</li>
            </ul>
            <button className={`${btn} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 !py-2.5 !px-4 text-[13px]`} onClick={signIn} disabled={Boolean(busy)} data-cal-signin>
              {busy === 'google' ? <Loader2 size={16} className="animate-spin" /> : <GoogleLogo size={18} />} Sign in with Google
            </button>
            <p className="text-[11px] text-slate-500">Google asks you to allow “See, edit, share and delete … calendars”. The CRM only reads your events and adds / changes / deletes the events it made itself. It never changes or deletes your own events.</p>
          </div>
        )}

        {/* With Sign in with Google available it is the only way to connect; the secret address is the
            fallback only on a server without Google keys (people already on it keep working). */}
        {status && !twoWay && !oauth && (
          <>
            <SecretAddressSteps connected={status.connected} />
            {secretForm}
          </>
        )}

        {status && !status.connected && (
          <details className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 group" data-cal-start-help>
            <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-100 list-none flex items-center justify-between">
              Never used Google Calendar? Start here
              <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
            </summary>
            <div className="pt-2"><NoGoogleCalendarYet oauthAvailable={oauth} /></div>
          </details>
        )}

        <div className="rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 space-y-1">
          <div className="font-semibold text-slate-700 dark:text-slate-200">Good to know</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {twoWay || (oauth && !status?.connected)
              ? <li>The CRM reads your Google events and keeps its own items in your Google Calendar. It never changes or deletes your own Google events.</li>
              : <li>With the secret address the CRM only <b>reads</b> your Google Calendar. Entries you add in the CRM stay in the CRM.</li>}
            {isOwner
              ? <li>Your staff cannot see your Google events. Only you can.</li>
              : <li>Your Google events show on <b>your</b> CRM calendar and on your company owner's team calendar{twoWay ? ' (only the calendars you tick above)' : ''}. Other staff cannot see them.</li>}
            <li>Access is saved encrypted. You can disconnect at any time here, or remove “Travel-Trade CRM” in your Google Account → Security → Third-party connections.</li>
          </ul>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Item details                                                        */
/* ------------------------------------------------------------------ */

function ItemDetails({ item, person, color, onClose, onEdit, onDeleted }) {
  const src = SOURCES[item.source] || SOURCES.event;
  const Icon = src.icon;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = () => { onClose(); window.dispatchEvent(new CustomEvent('crm_navigate', { detail: { tab: src.tab } })); };
  const del = async () => {
    if (!window.confirm('Delete this calendar entry?')) return;
    setBusy(true); setErr('');
    try { await cal(`/events/${item.ref_id}`, 'DELETE'); onDeleted(); } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <Modal title={src.label} onClose={onClose}>
      <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300" data-cal-details>
        {err && <Notice type="error">{err}</Notice>}
        <div className="flex items-start gap-2.5">
          <span className={`mt-0.5 w-1 self-stretch rounded-full ${color.bar}`} />
          <div className="min-w-0">
            <div className={`text-sm font-bold text-slate-900 dark:text-white break-words ${isDone(item) ? 'line-through opacity-70' : ''}`}>{item.title}</div>
            <div className="mt-0.5">{fmtDay(item.date)}{item.end_date ? ` – ${fmtDay(item.end_date)}` : ''} · {timeLabel(item)}</div>
          </div>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
          <span className="text-slate-400">Person</span><span className="font-medium text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${color.dot}`} />{person?.name || 'Team member'}</span>
          <span className="text-slate-400">From</span><span className="flex items-center gap-1.5"><Icon size={12} /> {src.label}{item.source === 'event' && item.created_by_name && item.created_by !== item.user_id ? ` · added by ${item.created_by_name}` : ''}</span>
          {item.status && <><span className="text-slate-400">Status</span><span>{item.status}{item.priority ? ` · ${item.priority} priority` : ''}</span></>}
          {item.location && <><span className="text-slate-400">Where</span><span className="flex items-center gap-1"><MapPin size={12} /> {item.location}</span></>}
          {item.detail && <><span className="text-slate-400">Notes</span><span className="whitespace-pre-wrap break-words">{item.detail}</span></>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {src.tab && <button className={secondary} onClick={open}><ExternalLink size={14} /> Open in {src.short}</button>}
          {item.source === 'event' && item.editable && (
            <>
              <button className={`${secondary} !text-rose-600`} onClick={del} disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete</button>
              <button className={primary} onClick={onEdit}><StickyNote size={14} /> Edit</button>
            </>
          )}
        </div>
        {item.source === 'event' && !item.editable && <p className="text-slate-400 text-[11px]">Your company owner added this entry, so only they can change it.</p>}
        {item.source === 'google' && <p className="text-slate-400 text-[11px]">Change this event in Google Calendar. The CRM picks up the change within 15 minutes.</p>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function Chip({ item, color, onClick, compact }) {
  const Icon = (SOURCES[item.source] || SOURCES.event).icon;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(item); }}
      title={`${item.all_day ? 'All day' : fmtTime(item.time)} · ${item.title}`}
      className={`w-full flex ${compact ? 'items-center' : 'items-start'} gap-1 rounded-md pl-0 pr-1.5 ${compact ? 'py-0.5 text-[10.5px]' : 'py-1 text-[11px] leading-tight'} text-left overflow-hidden cursor-pointer hover:brightness-95 ${color.chip} ${isDone(item) ? 'opacity-60 line-through' : ''}`}
      data-cal-item={item.source}
    >
      <span className={`self-stretch w-[3px] shrink-0 rounded-l-md ${color.bar}`} />
      <Icon size={11} className={`shrink-0 opacity-70 ${compact ? '' : 'mt-px'}`} />
      {compact ? (
        <>
          {!item.all_day && item.time && <span className="shrink-0 font-semibold tabular-nums">{fmtTime(item.time).replace(':00', '').replace(' ', '').toLowerCase()}</span>}
          <span className="truncate">{item.title}</span>
        </>
      ) : (
        <span className="min-w-0">
          {!item.all_day && item.time && <span className="block font-semibold tabular-nums">{fmtTime(item.time)}</span>}
          <span className="block break-words line-clamp-2">{item.title}</span>
        </span>
      )}
    </button>
  );
}

export default function Calendar() {
  const { isOwner } = useAuth();
  const [view, setView] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'week' : 'month'));
  const [anchor, setAnchor] = useState(() => isoOf(new Date()));
  const [selected, setSelected] = useState(() => isoOf(new Date()));
  const [person, setPerson] = useState('all');
  const [hidden, setHidden] = useState(() => new Set());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [flash, setFlash] = useState('');
  const [modal, setModal] = useState(null); // { type: 'add' | 'edit' | 'item' | 'google', item }
  const [reload, setReload] = useState(0);
  const [helpOpen, setHelpOpen] = useState(() => { try { return localStorage.getItem('crm_cal_help_v2') === 'shown'; } catch { return false; } });
  const toggleHelp = (open) => { setHelpOpen(open); try { localStorage.setItem('crm_cal_help_v2', open ? 'shown' : 'hidden'); } catch { /* private mode */ } };

  // Visible range
  const range = useMemo(() => {
    if (view === 'month') {
      const first = `${anchor.slice(0, 7)}-01`;
      const start = mondayOf(first);
      return { from: start, to: addDays(start, 41) };
    }
    const start = mondayOf(anchor);
    return { from: start, to: addDays(start, 6) };
  }, [view, anchor]);

  useEffect(() => {
    let live = true;
    setLoading(true); setErr('');
    const q = new URLSearchParams({ from: range.from, to: range.to });
    if (person !== 'all') q.set('user', person);
    cal(`?${q.toString()}`)
      .then((r) => { if (live) setData(r.data); })
      .catch((e) => { if (live) setErr(e.message || 'Could not load the calendar'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [range.from, range.to, person, reload]);

  // Live: the server tells this page when the calendar changed (an event made in Google, a teammate's entry),
  // and the page loads again within a second. The stream is closed while the tab is hidden.
  useEffect(() => {
    let ctl = null;
    let retry = null;
    let wait = 3000;
    let pending = null;
    const stop = () => { clearTimeout(retry); retry = null; if (ctl) { ctl.abort(); ctl = null; } };
    const changed = () => { clearTimeout(pending); pending = setTimeout(() => setReload((n) => n + 1), 250); };
    const open = async () => {
      stop();
      if (document.visibilityState !== 'visible') return;
      const mine = new AbortController();
      ctl = mine;
      try {
        const headers = { ...api.getHeaders(), Accept: 'text/event-stream' };
        delete headers['Content-Type'];
        const res = await fetch(`${api.baseUrl}/calendar/live`, { headers, signal: mine.signal, cache: 'no-store' });
        if (!res.ok || !res.body) { wait = res.status >= 400 && res.status < 500 ? 60000 : Math.min(wait * 2, 30000); throw new Error('live'); }
        wait = 3000;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const msg = buf.slice(0, i);
            buf = buf.slice(i + 2);
            if (/^data:/m.test(msg)) changed();
          }
        }
      } catch { /* closed, offline or asleep: try again below */ }
      if (ctl === mine && !mine.signal.aborted && document.visibilityState === 'visible') {
        ctl = null;
        retry = setTimeout(open, wait);
      }
    };
    // Back on this tab: load once (changes may have happened while hidden) and listen again
    const onVis = () => { if (document.visibilityState === 'visible') { if (!ctl && !retry) { changed(); open(); } } else stop(); };
    open();
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); stop(); clearTimeout(pending); };
  }, []);

  // Back from Google sign-in: /?tab=calendar&gcal=connected|error&msg=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const g = q.get('gcal');
    if (!g) return;
    if (g === 'connected') setFlash(`Google Calendar is connected both ways. ${q.get('n') || 0} Google event${q.get('n') === '1' ? '' : 's'} found; your CRM items are being added to Google.`);
    else setErr(`Google Calendar was not connected: ${q.get('msg') || 'please try again.'}`);
    ['gcal', 'msg', 'n', 'tab'].forEach((k) => q.delete(k));
    const rest = q.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
  }, []);

  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(''), 3500); return () => clearTimeout(t); }, [flash]);

  const members = data?.members || [];
  const me = data?.me;
  const today = data?.today || isoOf(new Date());
  const colorOf = useMemo(() => {
    const map = new Map(members.map((m, i) => [m.id, PALETTE[i % PALETTE.length]]));
    return (uid) => map.get(uid) || PALETTE[0];
  }, [members]);
  const personOf = useCallback((uid) => members.find((m) => m.id === uid), [members]);

  // Items per day (multi-day entries show on every day they cover)
  const byDay = useMemo(() => {
    const map = new Map();
    for (const it of data?.items || []) {
      if (hidden.has(it.source)) continue;
      let d = it.date < range.from ? range.from : it.date;
      const last = it.end_date && it.end_date > it.date ? it.end_date : it.date;
      for (let i = 0; d <= last && d <= range.to && i < 45; i += 1, d = addDays(d, 1)) {
        if (!map.has(d)) map.set(d, []);
        map.get(d).push(it);
      }
    }
    for (const list of map.values()) list.sort((a, b) => (a.all_day === b.all_day ? (a.time || '99').localeCompare(b.time || '99') : a.all_day ? -1 : 1));
    return map;
  }, [data, hidden, range.from, range.to]);

  const counts = useMemo(() => {
    const c = {};
    for (const it of data?.items || []) c[it.source] = (c[it.source] || 0) + 1;
    return c;
  }, [data]);

  const move = (dir) => {
    if (view === 'month') {
      const d = dateOf(`${anchor.slice(0, 7)}-01`);
      d.setMonth(d.getMonth() + dir);
      setAnchor(isoOf(d));
    } else {
      setAnchor(addDays(anchor, dir * 7));
    }
  };
  const goToday = () => { const t = isoOf(new Date()); setAnchor(t); setSelected(t); };
  const pick = (d) => { setSelected(d); };
  const toggleSource = (s) => setHidden((h) => { const n = new Set(h); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const refresh = (message) => { setModal(null); if (message) setFlash(message); setReload((n) => n + 1); };

  const title = view === 'month'
    ? dateOf(`${anchor.slice(0, 7)}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : `${fmtDay(range.from, { day: 'numeric', month: 'short' })} – ${fmtDay(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const myFeed = me && data?.feeds?.[me];
  const selectedItems = byDay.get(selected) || [];
  // Not connected yet and Sign in with Google is set up: a big banner instead of a small button
  const showConnectBanner = Boolean(data && data.google_signin && me && !myFeed);
  const [signingIn, setSigningIn] = useState(false);
  const startGoogle = async () => {
    setSigningIn(true); setErr('');
    try {
      const r = await cal('/google/start', 'POST');
      window.location.assign(r.data.url);
    } catch (e) {
      setErr(e.message);
      setSigningIn(false);
    }
  };

  const monthDays = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(range.from, i)), [range.from]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(range.from, i)), [range.from]);
  const curMonth = anchor.slice(0, 7);

  return (
    <div className="space-y-4" data-calendar-page>
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><CalendarDays size={20} className="text-emerald-600" /> {isOwner ? 'Team Calendar' : 'My Calendar'}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isOwner ? 'Everyone’s tasks, follow-ups and meetings in one place.' : 'Your tasks, follow-ups and meetings in one place.'}
            {' '}<button type="button" onClick={() => toggleHelp(!helpOpen)} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer" data-cal-help-open>{helpOpen ? 'Hide help' : 'How it works'}</button>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {myFeed ? (
            <button className={`${secondary} ${myFeed.last_error ? '' : '!border-emerald-300 dark:!border-emerald-500/40 !text-emerald-700 dark:!text-emerald-300'}`} onClick={() => setModal({ type: 'google' })} data-cal-connect title="Google Calendar settings">
              <GoogleLogo size={14} /> {myFeed.last_error ? 'Google Calendar: needs a look' : 'Google Calendar connected'}
              <span className={`w-1.5 h-1.5 rounded-full ${myFeed.last_error ? 'bg-rose-500' : 'bg-emerald-500'}`} />
            </button>
          ) : !showConnectBanner && (
            <button className={secondary} onClick={() => setModal({ type: 'google' })} data-cal-connect>
              <CalendarDays size={14} /> Connect Google Calendar
            </button>
          )}
          <button className={primary} onClick={() => setModal({ type: 'add', item: { date: selected } })} data-cal-add><Plus size={14} /> Add entry</button>
        </div>
      </div>

      {helpOpen && (
        <div className={`${card} p-4`} data-cal-help>
          <CalendarFlow compact twoWay={Boolean(myFeed && myFeed.two_way)} oauthAvailable={Boolean(data?.google_signin)} />
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>{isOwner ? 'Each person connects their own Google Calendar from their own login; you then see everyone here.' : 'Step-by-step help with pictures:'}</span>
            <span className="flex items-center gap-3">
              <a className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline" href={CALENDAR_GUIDE_PDF} target="_blank" rel="noreferrer" data-cal-pdf-page><FileDown size={13} /> PDF guide</a>
              <button type="button" onClick={() => toggleHelp(false)} className="font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer" aria-label="Hide how it works">Hide</button>
            </span>
          </div>
        </div>
      )}

      {flash && <Notice type="success" onClose={() => setFlash('')}>{flash}</Notice>}
      {err && <Notice type="error" onClose={() => setErr('')}>{err}</Notice>}

      {showConnectBanner && (
        <div className="rounded-2xl border-2 border-sky-200 dark:border-sky-500/30 bg-gradient-to-r from-sky-50 via-white to-emerald-50 dark:from-sky-500/10 dark:via-slate-900 dark:to-emerald-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4" data-cal-connect-banner>
          <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-800 shadow-sm border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"><GoogleLogo size={26} /></div>
          <div className="flex-1 min-w-0">
            <div className="text-base font-bold text-slate-900 dark:text-white">Connect your Google Calendar</div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">See your Google events here, and get your CRM tasks and follow-ups on your phone as Google reminders. One click, no setup.</p>
            <button type="button" onClick={() => setModal({ type: 'google' })} className="mt-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">How it works</button>
          </div>
          <button className={`${btn} bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm !py-3 !px-5 text-sm font-semibold shrink-0`} onClick={startGoogle} disabled={signingIn} data-cal-banner-signin>
            {signingIn ? <Loader2 size={18} className="animate-spin" /> : <GoogleLogo size={20} />} Sign in with Google
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className={`${card} p-3 flex flex-col xl:flex-row xl:items-center gap-3 justify-between`}>
        <div className="flex items-center gap-2">
          <button className={`${secondary} !px-2`} onClick={() => move(-1)} aria-label="Previous"><ChevronLeft size={16} /></button>
          <button className={secondary} onClick={goToday}>Today</button>
          <button className={`${secondary} !px-2`} onClick={() => move(1)} aria-label="Next"><ChevronRight size={16} /></button>
          <div className="ml-1 text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">{title}</div>
          {loading && <Loader2 size={14} className="animate-spin text-slate-400" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isOwner && members.length > 1 && (
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              <Users size={14} />
              <select className={`${input} !w-auto !py-1.5`} value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Show calendar of" data-cal-person>
                <option value="all">Everyone</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.id === me ? `${m.name} (me)` : m.name}</option>)}
              </select>
            </label>
          )}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="tablist" aria-label="Calendar view">
            {['month', 'week'].map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${view === v ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'}`}>{v === 'month' ? 'Month' : 'Week'}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Filters: people legend (owner) + kinds */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px]">
        {isOwner && person === 'all' && members.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {members.map((m) => (
              <button key={m.id} onClick={() => setPerson(m.id)} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer" title={`Show only ${m.name}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${colorOf(m.id).dot}`} />{m.id === me ? `${m.name} (me)` : m.name}
                {data?.feeds?.[m.id] && <CalendarDays size={11} className="text-slate-400" aria-label="Google Calendar connected" />}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(SOURCES).map(([key, s]) => {
            const Icon = s.icon;
            const off = hidden.has(key);
            return (
              <button key={key} onClick={() => toggleSource(key)} aria-pressed={!off} className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border cursor-pointer ${off ? 'border-slate-200 dark:border-slate-700 text-slate-400 line-through' : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800'}`}>
                <Icon size={11} /> {s.short}{counts[key] ? ` · ${counts[key]}` : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        {/* Grid */}
        <div className={`${card} overflow-hidden`}>
          {view === 'month' ? (
            <div data-cal-month>
              <div className="grid grid-cols-7 border-b border-slate-100 dark:border-slate-800">
                {WEEKDAYS.map((w) => <div key={w} className="px-2 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 text-center sm:text-left">{w}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {monthDays.map((d) => {
                  const list = byDay.get(d) || [];
                  const inMonth = d.slice(0, 7) === curMonth;
                  const isToday = d === today;
                  const isSel = d === selected;
                  return (
                    <div
                      key={d}
                      role="button"
                      tabIndex={0}
                      onClick={() => pick(d)}
                      onDoubleClick={() => setModal({ type: 'add', item: { date: d } })}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(d); } }}
                      aria-label={`${fmtDay(d)}: ${list.length} item${list.length === 1 ? '' : 's'}`}
                      className={`min-h-[64px] sm:min-h-[108px] p-1 sm:p-1.5 border-b border-r border-slate-100 dark:border-slate-800 cursor-pointer transition-colors ${inMonth ? '' : 'bg-slate-50/70 dark:bg-slate-950/40'} ${isSel ? 'ring-2 ring-inset ring-emerald-500/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={`text-[11px] font-semibold w-6 h-6 inline-flex items-center justify-center rounded-full ${isToday ? 'bg-emerald-600 text-white' : inMonth ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>{Number(d.slice(8))}</span>
                      </div>
                      {/* Phones: dots; bigger screens: chips */}
                      <div className="sm:hidden flex flex-wrap gap-0.5 px-0.5">
                        {list.slice(0, 6).map((it) => <span key={`${it.id}-${d}`} className={`w-1.5 h-1.5 rounded-full ${colorOf(it.user_id).dot}`} />)}
                      </div>
                      <div className="hidden sm:block space-y-0.5">
                        {list.slice(0, 3).map((it) => <Chip key={`${it.id}-${d}`} item={it} color={colorOf(it.user_id)} compact onClick={(x) => setModal({ type: 'item', item: x })} />)}
                        {list.length > 3 && <div className="text-[10.5px] font-semibold text-slate-500 px-1">+{list.length - 3} more</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800" data-cal-week>
              {weekDays.map((d, i) => {
                const list = byDay.get(d) || [];
                const isToday = d === today;
                return (
                  <div key={d} className={`min-h-[80px] sm:min-h-[420px] p-2 ${d === selected ? 'bg-emerald-50/40 dark:bg-emerald-500/5' : ''}`} onClick={() => pick(d)}>
                    <div className="flex items-center gap-1.5 mb-2">
                      <span className="text-[10px] font-bold uppercase text-slate-400">{WEEKDAYS[i]}</span>
                      <span className={`text-xs font-bold w-6 h-6 inline-flex items-center justify-center rounded-full ${isToday ? 'bg-emerald-600 text-white' : 'text-slate-700 dark:text-slate-200'}`}>{Number(d.slice(8))}</span>
                      <button className="ml-auto text-slate-300 hover:text-emerald-600 cursor-pointer" onClick={(e) => { e.stopPropagation(); setModal({ type: 'add', item: { date: d } }); }} aria-label={`Add entry on ${fmtDay(d)}`}><Plus size={14} /></button>
                    </div>
                    <div className="space-y-1">
                      {list.map((it) => <Chip key={`${it.id}-${d}`} item={it} color={colorOf(it.user_id)} onClick={(x) => setModal({ type: 'item', item: x })} />)}
                      {!list.length && <div className="text-[11px] text-slate-300 dark:text-slate-600 sm:pt-2">—</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected day */}
        <aside className={`${card} p-4 h-fit lg:sticky lg:top-20`} data-cal-day>
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">{selected === today ? 'Today' : fmtDay(selected, { weekday: 'long' })}</div>
              <div className="text-[11px] text-slate-500">{fmtDay(selected, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
            </div>
            <button className={`${secondary} !px-2 !py-1.5`} onClick={() => setModal({ type: 'add', item: { date: selected } })} aria-label="Add entry on this day"><Plus size={14} /></button>
          </div>
          {!selectedItems.length ? (
            <div className="text-xs text-slate-400 py-6 text-center">Nothing planned.</div>
          ) : (
            <ul className="space-y-2">
              {selectedItems.map((it) => {
                const c = colorOf(it.user_id);
                const Icon = (SOURCES[it.source] || SOURCES.event).icon;
                const p = personOf(it.user_id);
                return (
                  <li key={it.id}>
                    <button className="w-full text-left flex gap-2.5 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" onClick={() => setModal({ type: 'item', item: it })}>
                      <span className={`w-1 rounded-full shrink-0 ${c.bar}`} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums"><Icon size={11} /> {timeLabel(it)}</span>
                        <span className={`block text-xs font-semibold text-slate-800 dark:text-slate-100 truncate ${isDone(it) ? 'line-through opacity-60' : ''}`}>{it.title}</span>
                        {isOwner && <span className="block text-[11px] text-slate-500 truncate">{p?.name || 'Team member'}{it.location ? ` · ${it.location}` : ''}</span>}
                        {!isOwner && it.location && <span className="block text-[11px] text-slate-500 truncate">{it.location}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!myFeed && (
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
              Use Google Calendar? <button className="font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer" onClick={() => setModal({ type: 'google' })}>Connect it</button> to see those events here too.
            </div>
          )}
        </aside>
      </div>

      {modal?.type === 'add' && <EntryForm initial={modal.item} members={members} isOwner={isOwner} me={me} onClose={() => setModal(null)} onSaved={refresh} />}
      {modal?.type === 'edit' && <EntryForm initial={modal.item} members={members} isOwner={isOwner} me={me} onClose={() => setModal(null)} onSaved={refresh} />}
      {modal?.type === 'item' && (
        <ItemDetails
          item={modal.item}
          person={personOf(modal.item.user_id)}
          color={colorOf(modal.item.user_id)}
          onClose={() => setModal(null)}
          onEdit={() => setModal({ type: 'edit', item: modal.item })}
          onDeleted={() => refresh('Entry deleted')}
        />
      )}
      {modal?.type === 'google' && <GoogleConnect isOwner={isOwner} onClose={() => setModal(null)} onChanged={() => setReload((n) => n + 1)} />}
    </div>
  );
}
