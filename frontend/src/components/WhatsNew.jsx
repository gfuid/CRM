import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, X, ArrowRight, Check } from 'lucide-react';
import { api } from '../services/api';
import { RELEASES, releasesFor, pointsFor, unseenReleases } from '../data/releases';

const MAX_IN_POPUP = 3;
const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const go = (tab) => window.dispatchEvent(new CustomEvent('crm_navigate', { detail: { tab } }));
const rel = (path, method = 'GET', data) => api.request(`/notifications/releases${path}`, { method, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });

function ReleaseCard({ r, isOwner, onOpen, compact = false }) {
  const points = pointsFor(r, isOwner);
  return (
    <div className={`rounded-xl border border-slate-200 dark:border-slate-700 ${compact ? 'p-3' : 'p-4'} bg-white dark:bg-slate-900`} data-release={r.id}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">{fmt(r.date)}</div>
      <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{r.title}</div>
      {r.summary && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{r.summary}</p>}
      {points.length > 0 && (
        <ul className="mt-2 space-y-1">
          {points.map((p) => <li key={p} className="flex gap-1.5 text-xs text-slate-600 dark:text-slate-300"><Check size={13} className="text-emerald-600 shrink-0 mt-px" /><span>{p}</span></li>)}
        </ul>
      )}
      {r.video && (
        <video className="mt-3 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-black" controls preload="none" playsInline
          poster={`/videos/help/${r.video}.jpg`} src={`/videos/help/${r.video}.mp4`} aria-label={`How-to video: ${r.title}`} />
      )}
      {r.tab && r.cta && onOpen && (
        <button onClick={() => onOpen(r)} className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer">
          {r.cta} <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
}

/**
 * Popup after login with the release notes this person has not seen yet (once, on every device).
 * Waits until the first-login tour is over, and never shows to someone who joined after the release.
 */
export default function WhatsNew({ userId, isOwner, canSee }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!userId) return undefined;
    let live = true;
    const t = setTimeout(() => {
      rel('').then((r) => {
        if (!live) return;
        const pending = unseenReleases({ isOwner, canSee, seen: r.data?.seen || [], joinedAt: r.data?.joined_at });
        if (pending.length) { setList(pending); setOpen(true); }
      }).catch(() => {});
    }, 2500); // after the page and any welcome tour have settled
    return () => { live = false; clearTimeout(t); };
    // canSee changes identity with permissions; userId/isOwner are enough to decide when to look
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isOwner]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const markSeen = () => rel('/seen', 'POST', { ids: list.map((r) => r.id) }).catch(() => {});
  const close = () => { setOpen(false); markSeen(); };
  const openFeature = (r) => { close(); go(r.tab); };

  // The welcome tour (z-90) stays on top of this popup if both ever show at once
  if (!open || !list.length) return null;
  const shown = list.slice(0, MAX_IN_POPUP);

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 dark:bg-slate-950/70" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} data-whats-new>
      <div role="dialog" aria-modal="true" aria-label="What's new" className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-slate-50 dark:bg-slate-950 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-gradient-to-r from-emerald-700 to-emerald-500 text-white">
          <div className="flex items-center gap-2 text-sm font-bold"><Sparkles size={16} /> What’s new in Travel-Trade CRM</div>
          <button onClick={close} className="p-1 rounded-md hover:bg-white/15 cursor-pointer" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">
          {shown.map((r) => <ReleaseCard key={r.id} r={r} isOwner={isOwner} onOpen={openFeature} />)}
          {list.length > shown.length && <p className="text-[11px] text-slate-500 text-center">More updates in Help &amp; Support → What’s new.</p>}
        </div>
        <div className="sticky bottom-0 flex justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button onClick={close} className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer" data-whats-new-ok>Got it</button>
        </div>
      </div>
    </div>
  );
}

/** Full list for Help & Support. */
export function WhatsNewList({ isOwner, canSee }) {
  const list = useMemo(() => releasesFor({ isOwner, canSee }), [isOwner, canSee]);
  if (!list.length) return null;
  return (
    <div className="space-y-2" data-whats-new-list>
      {list.map((r) => <ReleaseCard key={r.id} r={r} isOwner={isOwner} compact onOpen={(x) => go(x.tab)} />)}
    </div>
  );
}

export { RELEASES };
