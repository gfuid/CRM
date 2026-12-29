import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plug, Loader2, X, CheckCircle2, AlertCircle, Copy, RefreshCw, Link2, Send, BarChart3, History, Globe, ExternalLink,
  Inbox, Users, Zap, Clock, ChevronRight, Lock,
} from 'lucide-react';
import { api } from '../services/api';

/* Lead Sources (owner only): enquiries from IndiaMART, TradeIndia and any tool (webhook) become leads automatically. */

const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-card';
const input = 'w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:outline-none';
const label = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1';
const btn = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${btn} bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm`;
const secondary = `${btn} bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700`;
const quiet = `${btn} text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10`;
const ls = (path = '', method = 'GET', data) => api.request(`/lead-sources${path}`, { method, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });

const ago = (iso) => {
  if (!iso) return 'Never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const latest = (...isos) => isos.filter(Boolean).sort().pop() || null;

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function Notice({ type = 'info', children, onClose }) {
  const cls = type === 'error'
    ? 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300'
    : type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300'
      : 'bg-slate-50 border-slate-200 text-slate-600 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300';
  const Icon = type === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-xs ${cls}`}><Icon size={14} className="shrink-0 mt-px" /><div className="min-w-0 flex-1">{children}</div>{onClose && <button className="cursor-pointer" onClick={onClose} aria-label="Close message"><X size={13} /></button>}</div>;
}

function CopyField({ value, ariaLabel }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the field can still be selected by hand */ }
  };
  return (
    <div className="flex gap-1.5">
      <input readOnly value={value} aria-label={ariaLabel} className={`${input} font-mono text-[11px] bg-slate-50 dark:bg-slate-800/60`} onFocus={(e) => e.target.select()} />
      <button type="button" className={`${secondary} shrink-0`} onClick={copy}>{copied ? <CheckCircle2 size={14} className="text-emerald-600" /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

/** Coloured initials for each source (no third-party logos). */
const MARKS = {
  indiamart: { text: 'IM', cls: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300' },
  tradeindia: { text: 'TI', cls: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
  webhook: { icon: Globe, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
  exportersindia: { text: 'EI', cls: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' },
  meta: { text: 'FB', cls: 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500' },
};
function Mark({ id, size = 'md' }) {
  const m = MARKS[id];
  const dim = size === 'lg' ? 'w-11 h-11 text-sm rounded-xl' : 'w-9 h-9 text-[11px] rounded-lg';
  const Icon = m.icon;
  return <span className={`${dim} ${m.cls} shrink-0 inline-flex items-center justify-center font-bold tracking-wide`} aria-hidden="true">{Icon ? <Icon size={size === 'lg' ? 20 : 16} /> : m.text}</span>;
}

const STATE = {
  on: { text: 'Connected', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30' },
  retry: { text: 'Retrying', dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30' },
  stopped: { text: 'Stopped', dot: 'bg-rose-500', pill: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30' },
  ready: { text: 'Link ready', dot: 'bg-sky-500', pill: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30' },
  off: { text: 'Not connected', dot: 'bg-slate-300 dark:bg-slate-600', pill: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' },
  soon: { text: 'Coming soon', dot: 'bg-slate-300 dark:bg-slate-600', pill: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' },
};
const Pill = ({ state }) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${STATE[state].pill}`}>{STATE[state].text}</span>;

const pulledState = (p) => (p.paused_reason ? 'stopped' : p.enabled && p.last_error ? 'retry' : p.enabled ? 'on' : 'off');
/** IndiaMART counts as connected when either the key works or pushed enquiries arrive. */
const imState = (p) => { const st = pulledState(p); return st === 'off' && p.push_seen_at ? 'on' : st; };

/** Numbered setup step. */
function Step({ n, title, done, children }) {
  return (
    <li className="group relative pl-9 pb-5 last:pb-0">
      <span className="absolute left-[13px] top-7 bottom-0 w-px bg-slate-200 dark:bg-slate-700 group-last:hidden" aria-hidden="true" />
      <span className={`absolute left-0 top-0 w-7 h-7 rounded-full inline-flex items-center justify-center text-[11px] font-bold ${done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
        {done ? <CheckCircle2 size={14} /> : n}
      </span>
      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 pt-1.5">{title}</div>
      <div className="mt-2 space-y-2 text-[11px] text-slate-600 dark:text-slate-400">{children}</div>
    </li>
  );
}

function MiniStats({ items }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map(([l, v]) => (
        <div key={l} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
          <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{l}</div>
          <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">{v}</div>
        </div>
      ))}
    </div>
  );
}

function Segmented({ value, onChange, options, ariaLabel }) {
  return (
    <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700" role="tablist" aria-label={ariaLabel}>
      {options.map(([id, l]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`px-3 py-1.5 text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap ${value === id ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}>{l}</button>
      ))}
    </div>
  );
}

function PanelHead({ id, title, subtitle, state, badge }) {
  return (
    <div className="flex items-start gap-3">
      <Mark id={id} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
          {badge && <span className="px-1.5 py-0.5 text-[9px] font-semibold uppercase rounded-md bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:border-slate-700">{badge}</span>}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      <Pill state={state} />
    </div>
  );
}

const extLink = (href, text) => <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">{text}<ExternalLink size={11} /></a>;

/* ------------------------------------------------------------------ */
/* Source panels                                                       */
/* ------------------------------------------------------------------ */

function IndiaMartPanel({ s, run, busy }) {
  const p = s.indiamart;
  const [mode, setMode] = useState(p.mode === 'push' || (p.push_seen_at && !p.connected) ? 'push' : 'pull');
  const [key, setKey] = useState('');
  return (
    <div className="space-y-5">
      <PanelHead id="indiamart" title="IndiaMART" subtitle="Buyer enquiries from your IndiaMART Lead Manager. Needs a paid IndiaMART seller plan." state={imState(p)} />
      <MiniStats items={[['New leads', p.imported], ['Repeat enquiries', p.merged], ['Last enquiry', ago(latest(p.last_lead_at, p.push_seen_at))]]} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented ariaLabel="How to connect IndiaMART" value={mode} onChange={setMode} options={[['pull', 'CRM key (every 6 min)'], ['push', 'Instant link (Push)']]} />
        <span className="text-[11px] text-slate-500">You can use both.</span>
      </div>
      {mode === 'pull' ? (
        <ol>
          <Step n={1} title="Get your CRM key from IndiaMART" done={p.connected}>
            <p>Open {extLink('https://seller.indiamart.com/leadmanager/crmapi', 'IndiaMART Lead Manager → Pull API')} (or Lead Manager → ⋮ → Import/Export Leads → Pull API) and click <b>Generate Key</b>.</p>
          </Step>
          <Step n={2} title="Paste it here and connect" done={p.enabled}>
            <label className="sr-only" htmlFor="im-key">IndiaMART CRM key</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input id="im-key" type="password" autoComplete="off" className={input} value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.connected ? 'Key saved. Paste a new key only to change it' : 'Paste the CRM key'} />
              <button className={`${primary} shrink-0`} disabled={busy || (!key.trim() && !p.connected)} onClick={() => run(() => ls('/indiamart', 'PUT', { key: key.trim() || undefined, mode: 'pull', enabled: true }), () => setKey(''))}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} {p.enabled ? 'Save key' : 'Connect'}
              </button>
            </div>
          </Step>
          <Step n={3} title="Check that enquiries come in" done={Boolean(p.last_ok_at)}>
            <div className="flex flex-wrap items-center gap-2">
              <button className={secondary} disabled={busy || !p.connected} onClick={() => run(() => ls('/indiamart/check', 'POST'))}><RefreshCw size={14} /> Fetch now</button>
              <span>Last checked: {ago(p.last_pull_at)}. IndiaMART allows one check every 5 minutes.</span>
            </div>
          </Step>
        </ol>
      ) : (
        <ol>
          <Step n={1} title="Copy your private IndiaMART link" done={Boolean(p.push_seen_at)}>
            <CopyField value={p.push_url} ariaLabel="IndiaMART push link" />
          </Step>
          <Step n={2} title="Add it in IndiaMART" done={Boolean(p.push_seen_at)}>
            <p>Lead Manager → ⋮ → Import/Export Leads → <b>Push API</b> → choose “Other”, type “Travel-Trade CRM”, paste the link and confirm with the OTP on your mobile.</p>
          </Step>
          <Step n={3} title="Wait for the next enquiry" done={Boolean(p.push_seen_at)}>
            <p>New enquiries arrive within seconds. Last received: <b>{ago(p.push_seen_at)}</b>. Older enquiries only come with the CRM key.</p>
          </Step>
        </ol>
      )}
      {p.last_error && <Notice type="error">{p.paused_reason ? `Stopped: ${p.paused_reason} Paste a new key to start again.` : p.last_error}</Notice>}
      {p.connected && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
          <span className="text-[11px] text-slate-500">A key unused for 7 days stops working at IndiaMART; a new key replaces the old one.</span>
          <button className={quiet} disabled={busy} onClick={() => window.confirm('Disconnect IndiaMART? New enquiries will stop coming in.') && run(() => ls('/indiamart/disconnect', 'POST'))}>Disconnect</button>
        </div>
      )}
    </div>
  );
}

function TradeIndiaPanel({ s, run, busy }) {
  const p = s.tradeindia;
  const [link, setLink] = useState('');
  const [manual, setManual] = useState(false);
  const [f, setF] = useState({ userid: p.userid || '', profile_id: p.profile_id || '', key: '' });
  const ready = link.trim() || (f.userid && f.profile_id && (f.key || p.connected));
  const save = () => run(() => ls('/tradeindia', 'PUT', { link: link.trim() || undefined, userid: f.userid.trim(), profile_id: f.profile_id.trim(), key: f.key.trim() || undefined, enabled: true }), () => { setLink(''); setF((x) => ({ ...x, key: '' })); });
  return (
    <div className="space-y-5">
      <PanelHead id="tradeindia" title="TradeIndia" badge="Beta" subtitle="Enquiries from TradeIndia's My Inquiry API, checked every 15 minutes. Needs a paid seller account." state={pulledState(p)} />
      <MiniStats items={[['New leads', p.imported], ['Repeat enquiries', p.merged], ['Last enquiry', ago(p.last_lead_at)]]} />
      <ol>
        <Step n={1} title="Open My Inquiry API in TradeIndia" done={p.connected}>
          <p>Log in as admin → My Profile → Inquiries &amp; Contacts → <b>My Inquiry API</b>. Copy the API link shown there.</p>
        </Step>
        <Step n={2} title="Paste the link and connect" done={p.enabled}>
          {!manual ? (
            <>
              <label className="sr-only" htmlFor="ti-link">TradeIndia API link</label>
              <input id="ti-link" className={input} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.tradeindia.com/utils/my_inquiry.html?userid=…" />
              <button type="button" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer" onClick={() => setManual(true)}>No link? Type User ID, Profile ID and Key instead</button>
            </>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div><label className={label} htmlFor="ti-user">User ID</label><input id="ti-user" className={input} value={f.userid} onChange={(e) => setF({ ...f, userid: e.target.value })} /></div>
              <div><label className={label} htmlFor="ti-prof">Profile ID</label><input id="ti-prof" className={input} value={f.profile_id} onChange={(e) => setF({ ...f, profile_id: e.target.value })} /></div>
              <div><label className={label} htmlFor="ti-key">Key</label><input id="ti-key" type="password" autoComplete="off" className={input} value={f.key} placeholder={p.connected ? 'Saved' : ''} onChange={(e) => setF({ ...f, key: e.target.value })} /></div>
            </div>
          )}
          <button className={primary} disabled={busy || !ready} onClick={save}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} {p.enabled ? 'Save' : 'Connect'}</button>
        </Step>
        <Step n={3} title="Check that enquiries come in" done={Boolean(p.last_ok_at)}>
          <div className="flex flex-wrap items-center gap-2">
            <button className={secondary} disabled={busy || !p.connected} onClick={() => run(() => ls('/tradeindia/check', 'POST'))}><RefreshCw size={14} /> Fetch now</button>
            <span>Last checked: {ago(p.last_pull_at)}.</span>
          </div>
        </Step>
      </ol>
      {p.last_error && <Notice type="error">{p.paused_reason ? `Stopped: ${p.paused_reason}` : p.last_error}</Notice>}
      {p.connected && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button className={quiet} disabled={busy} onClick={() => window.confirm('Disconnect TradeIndia?') && run(() => ls('/tradeindia/disconnect', 'POST'))}>Disconnect</button>
        </div>
      )}
    </div>
  );
}

function WebhookPanel({ s, run, busy }) {
  const w = s.webhook;
  const [tool, setTool] = useState('website');
  const how = {
    website: 'Ask your web developer to send each form entry as a POST to this link (JSON or normal form fields).',
    pabbly: 'In Pabbly Connect or Zapier, add a “Webhook / HTTP POST” action after your trigger and paste this link. Map name, phone, email, company, product and message.',
    google: 'Google Ads lead form → Webhook integration: paste this link as the Webhook URL. Any key works; the form fields are read automatically.',
  };
  return (
    <div className="space-y-5">
      <PanelHead id="webhook" title="Website & other tools" subtitle="Website forms, Google Ads lead forms, Pabbly, Zapier, Justdial and other portals send new leads to your private link." state={w.last_seen_at ? 'on' : 'ready'} />
      <MiniStats items={[['Received', w.received], ['New leads', w.imported], ['Last lead', ago(w.last_seen_at)]]} />
      <ol>
        <Step n={1} title="Copy your private lead link" done={Boolean(w.last_seen_at)}>
          <CopyField value={s.webhook_url} ariaLabel="Private lead link" />
          <p>Add <code className="px-1 rounded bg-slate-100 dark:bg-slate-800">?source=Website</code> (or Justdial, Expo…) at the end to label where the lead came from.</p>
        </Step>
        <Step n={2} title="Paste it in your tool" done={Boolean(w.last_seen_at)}>
          <Segmented ariaLabel="Tool" value={tool} onChange={setTool} options={[['website', 'Website'], ['pabbly', 'Pabbly / Zapier'], ['google', 'Google Ads']]} />
          <p>{how[tool]}</p>
          <p className="text-slate-500">Fields we read: name, company, phone, email, country, city, product, message (and common variations).</p>
        </Step>
        <Step n={3} title="Send a test lead" done={w.imported > 0}>
          <button className={secondary} disabled={busy} onClick={() => run(() => ls('/webhook/test', 'POST'))}><Send size={14} /> Send a test lead</button>
        </Step>
      </ol>
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2">
        <span className="text-[11px] text-slate-500">Keep this link private: anyone who has it can add leads.</span>
        <button className={secondary} disabled={busy} onClick={() => window.confirm('Make a new link? The old link and the IndiaMART push link stop working, so you must paste the new ones in every tool.') && run(() => ls('/webhook/rotate', 'POST'))}><Link2 size={14} /> Make a new link</button>
      </div>
    </div>
  );
}

function ExportersIndiaPanel({ s }) {
  return (
    <div className="space-y-5">
      <PanelHead id="exportersindia" title="ExportersIndia" subtitle="ExportersIndia does not publish its lead API, so it connects through your private link." state="off" />
      <ol>
        <Step n={1} title="If your ExportersIndia plan can send enquiries to a link">
          <CopyField value={`${s.webhook_url}?source=ExportersIndia`} ariaLabel="ExportersIndia link" />
          <p>Paste this link in ExportersIndia's CRM / webhook setting.</p>
        </Step>
        <Step n={2} title="If it cannot">
          <p>Ask ExportersIndia support for the “CRM API” details of your account and send them to us from Help &amp; Support → raise a ticket. We will connect it for you.</p>
        </Step>
      </ol>
    </div>
  );
}

function MetaPanel() {
  return (
    <div className="space-y-4">
      <PanelHead id="meta" title="Facebook & Instagram Lead Ads" subtitle="Leads from your Facebook and Instagram ad forms, straight into the CRM." state="soon" />
      <Notice>Coming soon. This needs Meta's approval of our app, which is in progress. Until then, Google Ads and other forms work through the private link.</Notice>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

function AssignBox({ s, run, busy }) {
  const [mode, setMode] = useState(s.assign.mode);
  const [userId, setUserId] = useState(s.assign.user_id || (s.team[1] ? s.team[1].id : s.team[0].id));
  const staffCount = s.team.length - 1;
  const changed = mode !== s.assign.mode || (mode === 'user' && userId !== s.assign.user_id);
  return (
    <div className={`${card} p-4 space-y-2.5`}>
      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5"><Users size={14} /> New leads go to</div>
      <select aria-label="Give every new lead to" className={input} value={mode} onChange={(e) => setMode(e.target.value)}>
        <option value="owner">Me (the owner)</option>
        <option value="user">One team member</option>
        <option value="round_robin" disabled={!staffCount}>Staff, taking turns{staffCount ? '' : ' (add staff first)'}</option>
      </select>
      {mode === 'user' && (
        <select aria-label="Team member" className={input} value={userId} onChange={(e) => setUserId(e.target.value)}>
          {s.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      )}
      {changed && <button className={`${primary} w-full`} disabled={busy} onClick={() => run(() => ls('/assign', 'PUT', { mode, user_id: userId }))}>Save</button>}
      <p className="text-[10px] text-slate-500 leading-relaxed">Each new lead gets a follow-up for today and a bell notification. Repeat buyers get a remark on their existing lead.</p>
    </div>
  );
}

function Report({ refresh }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  useEffect(() => { ls(`/report?days=${days}`).then((r) => setData(r.data)).catch(() => setData({ rows: [] })); }, [days, refresh]);
  const max = Math.max(1, ...((data && data.rows) || []).map((r) => r.leads));
  return (
    <div className={`${card} p-4 sm:p-5 space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 whitespace-nowrap"><BarChart3 size={15} /> Leads by source</h2>
        <Segmented ariaLabel="Period" value={days} onChange={setDays} options={[[30, '30 days'], [90, '90 days'], [365, '1 year']]} />
      </div>
      {!data ? <div className="text-xs text-slate-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div> : !data.rows.length ? (
        <p className="text-xs text-slate-500 py-6 text-center">No leads in this period yet.</p>
      ) : (
        <div className="space-y-1">
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-3 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            <span>Source</span><span className="w-10 text-right">Leads</span><span className="w-10 text-right">Won</span><span className="w-12 text-right">Won %</span>
          </div>
          {data.rows.map((r) => (
            <div key={r.source} className="grid grid-cols-[1fr_auto_auto_auto] gap-3 items-center px-1 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{r.source}</div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${(r.leads / max) * 100}%` }} /></div>
              </div>
              <span className="w-10 text-right text-xs tabular-nums font-semibold text-slate-800 dark:text-slate-100">{r.leads}</span>
              <span className="w-10 text-right text-xs tabular-nums text-emerald-700 dark:text-emerald-400">{r.won}</span>
              <span className="w-12 text-right text-xs tabular-nums text-slate-600 dark:text-slate-300">{r.conversion}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const PROVIDER_NAMES = { indiamart: 'IndiaMART', tradeindia: 'TradeIndia', webhook: 'Website & tools' };
function Recent({ items }) {
  return (
    <div className={`${card} p-4 sm:p-5 space-y-2`}>
      <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5"><History size={15} /> Recent</h2>
      {!items.length ? <p className="text-xs text-slate-500 py-6 text-center">New leads will show here as they arrive.</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.slice(0, 8).map((e, i) => (
            <li key={i} className="py-2 flex items-start gap-2.5 text-xs">
              <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${e.result === 'error' ? 'bg-rose-500' : e.result === 'merged' ? 'bg-sky-500' : 'bg-emerald-500'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold text-slate-800 dark:text-slate-100">{e.name || (e.result === 'error' ? 'Problem' : 'Lead')}</span>
                <span className="block text-[11px] text-slate-500 truncate">
                  {e.result === 'created' ? 'New lead' : e.result === 'merged' ? 'Repeat enquiry' : 'Problem'} · {PROVIDER_NAMES[e.provider] || e.provider}{e.reason ? ` · ${e.reason}` : ''}
                </span>
              </span>
              <span className="text-[11px] text-slate-400 shrink-0">{ago(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function LeadSources() {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [sel, setSel] = useState(null);
  const [month, setMonth] = useState(null);
  const panelRef = useRef(null);
  /** Pick a source; on a phone the setup is below the list, so bring it into view. */
  const choose = (id) => {
    setSel(id);
    if (window.innerWidth < 1024) setTimeout(() => panelRef.current && panelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const load = useCallback(() => ls().then((r) => { setS(r.data); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { ls('/report?days=30').then((r) => setMonth(r.data)).catch(() => {}); }, [refresh]);

  /** Run an action, show its message, refresh the page data. */
  const run = async (fn, after) => {
    setBusy(true);
    try {
      const r = await fn();
      const next = r.data && r.data.status ? r.data.status : r.data;
      if (next && next.webhook_url) setS(next); else load();
      setBanner({ type: 'success', text: r.message || 'Saved' });
      setRefresh((k) => k + 1);
      if (after) after();
    } catch (e) {
      setBanner({ type: 'error', text: e.message });
      load();
    } finally {
      setBusy(false);
    }
  };

  const sources = s ? [
    { id: 'indiamart', name: 'IndiaMART', state: imState(s.indiamart), count: s.indiamart.imported },
    { id: 'tradeindia', name: 'TradeIndia', state: pulledState(s.tradeindia), count: s.tradeindia.imported },
    { id: 'webhook', name: 'Website & other tools', state: s.webhook.last_seen_at ? 'on' : 'ready', count: s.webhook.imported },
    { id: 'exportersindia', name: 'ExportersIndia', state: 'off', count: null },
    { id: 'meta', name: 'Facebook & Instagram ads', state: 'soon', count: null },
  ] : [];
  const current = sel || (sources.find((x) => x.state === 'on' || x.state === 'retry' || x.state === 'stopped') || sources[0] || {}).id;
  const connected = sources.filter((x) => ['on', 'retry'].includes(x.state)).length;
  const autoMonth = month ? month.rows.reduce((a, r) => a + (r.auto || 0), 0) : null;
  const lastLead = s ? latest(s.indiamart.last_lead_at, s.indiamart.push_seen_at, s.tradeindia.last_lead_at, s.webhook.last_seen_at) : null;
  const goesTo = s ? (s.assign.mode === 'round_robin' ? 'Staff in turns' : s.assign.mode === 'user' ? ((s.team.find((m) => m.id === s.assign.user_id) || {}).name || 'Team member') : 'You') : '';

  return (
    <div className="w-full space-y-5 pb-12">
      {/* Header + numbers */}
      <div className={`${card} p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400 inline-flex items-center justify-center shrink-0"><Inbox size={22} /></span>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">Lead Sources</h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">Connect your B2B portals and website once. Every new enquiry becomes a lead by itself, with a follow-up for today.</p>
          </div>
        </div>
        {s && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
            {[
              [Zap, 'Automatic leads, 30 days', autoMonth == null ? '…' : autoMonth],
              [Plug, 'Sources connected', `${connected} of 4`],
              [Clock, 'Last enquiry', ago(lastLead)],
              [Users, 'New leads go to', goesTo],
            ].map(([Icon, l, v]) => (
              <div key={l} className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400"><Icon size={13} /> {l}</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white mt-1 truncate">{v}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {banner && <Notice type={banner.type} onClose={() => setBanner(null)}>{banner.text}</Notice>}
      {error && <Notice type="error">{error}</Notice>}

      {!s ? (
        !error && <div className={`${card} p-5 text-xs text-slate-400 flex items-center gap-2`}><Loader2 size={14} className="animate-spin" /> Loading…</div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-5 items-start" data-lead-sources>
            {/* Left: sources + who gets the leads */}
            <div className="space-y-4">
              <nav className={`${card} p-2`} aria-label="Lead sources">
                <div className="px-2.5 pt-1.5 pb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Sources</div>
                {sources.map((x) => {
                  const active = current === x.id;
                  return (
                    <button
                      key={x.id}
                      onClick={() => choose(x.id)}
                      aria-current={active ? 'true' : undefined}
                      className={`relative w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-left cursor-pointer transition-colors ${active ? 'bg-slate-100 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                    >
                      {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-emerald-500" />}
                      <Mark id={x.id} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-xs font-semibold truncate ${x.state === 'soon' ? 'text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>{x.name}</span>
                        <span className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${STATE[x.state].dot}`} aria-hidden="true" />
                          {STATE[x.state].text}{x.count ? ` · ${x.count} lead${x.count === 1 ? '' : 's'}` : ''}
                        </span>
                      </span>
                      {x.state === 'soon' ? <Lock size={13} className="text-slate-300" /> : <ChevronRight size={14} className="text-slate-300" />}
                    </button>
                  );
                })}
              </nav>
              <AssignBox key={`a-${s.assign.mode}-${s.assign.user_id}`} s={s} run={run} busy={busy} />
            </div>

            {/* Right: the chosen source */}
            <section ref={panelRef} className={`${card} p-5 sm:p-6 scroll-mt-20`} aria-live="polite">
              {current === 'indiamart' && <IndiaMartPanel s={s} run={run} busy={busy} />}
              {current === 'tradeindia' && <TradeIndiaPanel s={s} run={run} busy={busy} />}
              {current === 'webhook' && <WebhookPanel s={s} run={run} busy={busy} />}
              {current === 'exportersindia' && <ExportersIndiaPanel s={s} />}
              {current === 'meta' && <MetaPanel />}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Report refresh={refresh} />
            <Recent items={s.log || []} />
          </div>
        </>
      )}
    </div>
  );
}
