import React, { useCallback, useEffect, useState } from 'react';
import {
  Plug, Loader2, X, CheckCircle2, AlertCircle, Copy, RefreshCw, Link2, Send, ChevronDown, BarChart3, Users, History, Globe,
} from 'lucide-react';
import { api } from '../services/api';

/* Lead Sources (owner only): enquiries from IndiaMART, TradeIndia and any tool (webhook) become leads automatically. */

const card = 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-card';
const input = 'w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:outline-none';
const label = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1';
const btn = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primary = `${btn} bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm`;
const secondary = `${btn} bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700`;
const ls = (path = '', method = 'GET', data) => api.request(`/lead-sources${path}`, { method, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });

const ago = (iso) => {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function Notice({ type = 'info', children, onClose }) {
  const cls = type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-600 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300';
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
      <input readOnly value={value} aria-label={ariaLabel} className={`${input} font-mono text-[11px]`} onFocus={(e) => e.target.select()} />
      <button type="button" className={secondary} onClick={copy}>{copied ? <CheckCircle2 size={14} className="text-emerald-600" /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

function StatusPill({ on, error, paused }) {
  if (paused) return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">Stopped</span>;
  if (on && error) return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">Retrying</span>;
  if (on) return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">Connected</span>;
  return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:border-slate-700">Not connected</span>;
}

function Steps({ title = 'How to set it up', items }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
        {title} <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <ol className="px-3 pb-3 pl-7 space-y-1 text-[11px] text-slate-600 dark:text-slate-400 list-decimal">{items.map((s, i) => <li key={i}>{s}</li>)}</ol>}
    </div>
  );
}

function Counts({ p }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      {[['New leads', p.imported], ['Repeat enquiries', p.merged], ['Last enquiry', ago(p.last_lead_at)]].map(([l, v]) => (
        <div key={l} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2 py-1.5">
          <div className="text-sm font-bold text-slate-800 dark:text-slate-100">{v ?? 0}</div>
          <div className="text-[10px] text-slate-500">{l}</div>
        </div>
      ))}
    </div>
  );
}

function SourceCard({ title, badge, subtitle, pill, children }) {
  return (
    <div className={`${card} p-4 sm:p-5 space-y-3`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">{title}{badge && <span className="px-1.5 py-0.5 text-[9px] font-semibold uppercase rounded-md bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:border-slate-700">{badge}</span>}</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
        {pill}
      </div>
      {children}
    </div>
  );
}

function IndiaMart({ s, run, busy }) {
  const p = s.indiamart;
  const [mode, setMode] = useState(p.mode || 'pull');
  const [key, setKey] = useState('');
  return (
    <SourceCard
      title="IndiaMART"
      subtitle="Buyer enquiries from your IndiaMART Lead Manager. Needs a paid IndiaMART seller plan."
      pill={<StatusPill on={p.enabled || (mode === 'push' && Boolean(p.push_seen_at))} error={p.last_error} paused={p.paused_reason} />}
    >
      <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700 w-fit" role="tablist">
        {[['pull', 'With CRM key (Pull)'], ['push', 'Instant (Push)']].map(([id, l]) => (
          <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={`px-3 py-1.5 text-[11px] font-semibold rounded-md cursor-pointer ${mode === id ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>
      {mode === 'pull' ? (
        <>
          <div>
            <label className={label} htmlFor="im-key">IndiaMART CRM key</label>
            <input id="im-key" type="password" autoComplete="off" className={input} value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.connected ? 'Saved. Paste a new key only to change it' : 'Paste the key from IndiaMART'} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={primary} disabled={busy || (!key.trim() && !p.connected)} onClick={() => run(() => ls('/indiamart', 'PUT', { key: key.trim() || undefined, mode: 'pull', enabled: true }), () => setKey(''))}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} {p.enabled ? 'Save' : 'Connect'}
            </button>
            {p.connected && <button className={secondary} disabled={busy} onClick={() => run(() => ls('/indiamart/check', 'POST'))}><RefreshCw size={14} /> Fetch now</button>}
            {p.connected && <button className={secondary} disabled={busy} onClick={() => window.confirm('Disconnect IndiaMART? New enquiries will stop coming in.') && run(() => ls('/indiamart/disconnect', 'POST'))}>Disconnect</button>}
          </div>
          <p className="text-[11px] text-slate-500">Checked every 6 minutes (IndiaMART allows one check per 5 minutes). Last checked: {ago(p.last_pull_at)}.</p>
          {p.last_error && <Notice type="error">{p.paused_reason ? `Stopped: ${p.paused_reason}` : p.last_error}</Notice>}
          <Steps items={[
            'Log in to seller.indiamart.com and open Lead Manager.',
            'Click the ⋮ menu → Import/Export Leads → Pull API → Generate Key.',
            'Copy the key, paste it above and click Connect.',
            'IndiaMART stops a key that is not used for 7 days, and a new key replaces the old one. If enquiries stop, generate a new key and paste it here.',
          ]} />
        </>
      ) : (
        <>
          <div>
            <span className={label}>Your IndiaMART push link</span>
            <CopyField value={p.push_url} ariaLabel="IndiaMART push link" />
          </div>
          <p className="text-[11px] text-slate-500">Each new enquiry arrives within seconds. Last enquiry received: {ago(p.push_seen_at)}.</p>
          <Steps items={[
            'Log in to seller.indiamart.com and open Lead Manager.',
            'Click the ⋮ menu → Import/Export Leads → Push API.',
            'Choose "Other", type "Travel-Trade CRM" as the CRM name and paste the link above.',
            'Confirm with the OTP IndiaMART sends to your mobile.',
            'Older enquiries (before today) only come with the CRM key (Pull). You can use both.',
          ]} />
        </>
      )}
      <Counts p={p} />
    </SourceCard>
  );
}

function TradeIndia({ s, run, busy }) {
  const p = s.tradeindia;
  const [link, setLink] = useState('');
  const [f, setF] = useState({ userid: p.userid || '', profile_id: p.profile_id || '', key: '' });
  const ready = link.trim() || (f.userid && f.profile_id && (f.key || p.connected));
  return (
    <SourceCard
      title="TradeIndia"
      badge="Beta"
      subtitle="Enquiries from TradeIndia's My Inquiry API. Needs a paid TradeIndia seller account."
      pill={<StatusPill on={p.enabled} error={p.last_error} paused={p.paused_reason} />}
    >
      <div>
        <label className={label} htmlFor="ti-link">Paste the API link from TradeIndia (easiest)</label>
        <input id="ti-link" className={input} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.tradeindia.com/utils/my_inquiry.html?userid=…&profile_id=…&key=…" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div><label className={label} htmlFor="ti-user">or User ID</label><input id="ti-user" className={input} value={f.userid} onChange={(e) => setF({ ...f, userid: e.target.value })} /></div>
        <div><label className={label} htmlFor="ti-prof">Profile ID</label><input id="ti-prof" className={input} value={f.profile_id} onChange={(e) => setF({ ...f, profile_id: e.target.value })} /></div>
        <div><label className={label} htmlFor="ti-key">Key</label><input id="ti-key" type="password" autoComplete="off" className={input} value={f.key} placeholder={p.connected ? 'Saved' : ''} onChange={(e) => setF({ ...f, key: e.target.value })} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || !ready} onClick={() => run(() => ls('/tradeindia', 'PUT', { link: link.trim() || undefined, userid: f.userid.trim(), profile_id: f.profile_id.trim(), key: f.key.trim() || undefined, enabled: true }), () => { setLink(''); setF((x) => ({ ...x, key: '' })); })}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />} {p.enabled ? 'Save' : 'Connect'}
        </button>
        {p.connected && <button className={secondary} disabled={busy} onClick={() => run(() => ls('/tradeindia/check', 'POST'))}><RefreshCw size={14} /> Fetch now</button>}
        {p.connected && <button className={secondary} disabled={busy} onClick={() => window.confirm('Disconnect TradeIndia?') && run(() => ls('/tradeindia/disconnect', 'POST'))}>Disconnect</button>}
      </div>
      <p className="text-[11px] text-slate-500">Checked every 15 minutes. Last checked: {ago(p.last_pull_at)}.</p>
      {p.last_error && <Notice type="error">{p.paused_reason ? `Stopped: ${p.paused_reason}` : p.last_error}</Notice>}
      <Steps items={[
        'Log in to your TradeIndia seller account (admin login).',
        'Go to My Profile → Inquiries & Contacts → My Inquiry API.',
        'Copy the API link shown there (or the User ID, Profile ID and Key) and paste it above.',
        'Click Connect, then Fetch now to check it works.',
      ]} />
      <Counts p={p} />
    </SourceCard>
  );
}

function Webhook({ s, run, busy }) {
  const w = s.webhook;
  return (
    <SourceCard
      title="Any other tool (webhook)"
      subtitle="Website forms, Google Ads lead forms, Pabbly, Zapier, Justdial and other portals: send new leads to this private link."
      pill={<StatusPill on={Boolean(w.last_seen_at)} />}
    >
      <div>
        <span className={label}>Your private lead link</span>
        <CopyField value={s.webhook_url} ariaLabel="Private lead link" />
      </div>
      <p className="text-[11px] text-slate-500">Received {w.received} · added {w.imported} new leads · last: {ago(w.last_seen_at)}. Keep this link private: anyone who has it can add leads.</p>
      <div className="flex flex-wrap gap-2">
        <button className={secondary} disabled={busy} onClick={() => run(() => ls('/webhook/test', 'POST'))}><Send size={14} /> Send a test lead</button>
        <button className={secondary} disabled={busy} onClick={() => window.confirm('Make a new link? The old link (and the IndiaMART push link) stop working, so you must paste the new ones in every tool.') && run(() => ls('/webhook/rotate', 'POST'))}><Link2 size={14} /> Make a new link</button>
      </div>
      <Steps title="Fields the link understands" items={[
        'Send a POST with JSON or form fields. One lead, or a list under "leads".',
        'name (or full_name, first_name + last_name), company, phone (or mobile), email, country, city, state, product (or requirement), message.',
        'Add ?source=Website (or Justdial, ExportersIndia…) at the end of the link to label where the lead came from. Or send a "source" field.',
        'Facebook-style "field_data" lists also work.',
        'A buyer whose phone or email is already in your CRM gets a new remark on the existing lead, not a duplicate.',
      ]} />
    </SourceCard>
  );
}

function ExportersIndia({ s }) {
  return (
    <SourceCard
      title="ExportersIndia"
      subtitle="ExportersIndia does not publish its lead API. There are two ways to connect it."
      pill={<StatusPill on={false} />}
    >
      <div>
        <span className={label}>If your ExportersIndia plan can send enquiries to a link, use this one</span>
        <CopyField value={`${s.webhook_url}?source=ExportersIndia`} ariaLabel="ExportersIndia link" />
      </div>
      <Notice>Otherwise ask ExportersIndia support for the "CRM API" details of your account, then send them to us from Help &amp; Support → raise a ticket. We will connect it for you.</Notice>
    </SourceCard>
  );
}

function Assign({ s, run, busy }) {
  const [mode, setMode] = useState(s.assign.mode);
  const [userId, setUserId] = useState(s.assign.user_id || (s.team[1] ? s.team[1].id : s.team[0].id));
  const staffCount = s.team.length - 1;
  return (
    <div className={`${card} p-4 sm:p-5 space-y-3`}>
      <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5"><Users size={15} /> Who gets the new leads</h2>
      <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
        <div className="sm:w-64">
          <label className={label} htmlFor="ls-assign">Give every new lead to</label>
          <select id="ls-assign" className={input} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="owner">Me (the owner)</option>
            <option value="user">One team member</option>
            <option value="round_robin" disabled={!staffCount}>Staff, taking turns{staffCount ? '' : ' (add staff first)'}</option>
          </select>
        </div>
        {mode === 'user' && (
          <div className="sm:w-64">
            <label className={label} htmlFor="ls-user">Team member</label>
            <select id="ls-user" className={input} value={userId} onChange={(e) => setUserId(e.target.value)}>
              {s.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        )}
        <button className={primary} disabled={busy} onClick={() => run(() => ls('/assign', 'PUT', { mode, user_id: userId }))}>Save</button>
      </div>
      <p className="text-[11px] text-slate-500">Every new lead gets a follow-up for today and a bell notification for the person it is given to.</p>
    </div>
  );
}

function Report() {
  const [days, setDays] = useState(90);
  const [data, setData] = useState(null);
  useEffect(() => { ls(`/report?days=${days}`).then((r) => setData(r.data)).catch(() => setData({ rows: [] })); }, [days]);
  return (
    <div className={`${card} p-4 sm:p-5 space-y-3`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 whitespace-nowrap"><BarChart3 size={15} /> Leads by source</h2>
        <select aria-label="Period" className={input.replace('w-full', 'w-auto shrink-0')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last 12 months</option>
        </select>
      </div>
      {!data ? <div className="text-xs text-slate-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div> : !data.rows.length ? (
        <p className="text-xs text-slate-500">No leads in this period yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-700">
              <th className="py-2 pr-3 font-semibold">Source</th><th className="py-2 px-2 font-semibold text-right">Leads</th><th className="py-2 px-2 font-semibold text-right">Open</th><th className="py-2 px-2 font-semibold text-right">Won</th><th className="py-2 px-2 font-semibold text-right">Lost</th><th className="py-2 pl-2 font-semibold text-right">Won %</th>
            </tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.source} className="border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <td className="py-2 pr-3 font-semibold text-slate-800 dark:text-slate-100">{r.source}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{r.leads}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{r.open}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">{r.won}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{r.lost}</td>
                  <td className="py-2 pl-2 text-right tabular-nums font-semibold">{r.conversion}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const PROVIDER_NAMES = { indiamart: 'IndiaMART', tradeindia: 'TradeIndia', webhook: 'Webhook' };
function Log({ items }) {
  if (!items.length) return null;
  return (
    <div className={`${card} p-4 sm:p-5 space-y-2`}>
      <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5"><History size={15} /> Recent</h2>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((e, i) => (
          <li key={i} className="py-1.5 flex items-start justify-between gap-3 text-xs">
            <span className="min-w-0">
              <span className={`font-semibold ${e.result === 'error' ? 'text-rose-600' : 'text-slate-800 dark:text-slate-100'}`}>
                {e.result === 'created' ? 'New lead' : e.result === 'merged' ? 'Repeat enquiry' : 'Problem'}
              </span>
              <span className="text-slate-500"> · {PROVIDER_NAMES[e.provider] || e.provider}{e.name ? ` · ${e.name}` : ''}{e.reason ? ` · ${e.reason}` : ''}</span>
            </span>
            <span className="text-[11px] text-slate-400 shrink-0">{ago(e.at)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function LeadSources() {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reportKey, setReportKey] = useState(0);

  const load = useCallback(() => ls().then((r) => { setS(r.data); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  /** Run an action, show its message, refresh the page data. */
  const run = async (fn, after) => {
    setBusy(true);
    try {
      const r = await fn();
      const next = r.data && r.data.status ? r.data.status : r.data;
      if (next && next.webhook_url) setS(next); else load();
      setBanner({ type: 'success', text: r.message || 'Saved' });
      setReportKey((k) => k + 1);
      if (after) after();
    } catch (e) {
      setBanner({ type: 'error', text: e.message });
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-12">
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-card">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2"><Globe size={24} className="text-emerald-600" /> Lead Sources</h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">Connect IndiaMART, TradeIndia, your website and other tools. Every new enquiry becomes a lead automatically, with a follow-up for today.</p>
      </div>
      {banner && <Notice type={banner.type} onClose={() => setBanner(null)}>{banner.text}</Notice>}
      {error && <Notice type="error">{error}</Notice>}
      {!s ? (
        !error && <div className={`${card} p-5 text-xs text-slate-400 flex items-center gap-2`}><Loader2 size={14} className="animate-spin" /> Loading…</div>
      ) : (
        <>
          <Assign key={`a-${s.assign.mode}-${s.assign.user_id}`} s={s} run={run} busy={busy} />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5" data-lead-sources>
            <IndiaMart s={s} run={run} busy={busy} />
            <TradeIndia s={s} run={run} busy={busy} />
            <Webhook s={s} run={run} busy={busy} />
            <ExportersIndia s={s} />
          </div>
          <Report key={reportKey} />
          <Log items={s.log || []} />
        </>
      )}
    </div>
  );
}
