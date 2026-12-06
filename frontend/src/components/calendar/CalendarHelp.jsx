import React from 'react';
import { ArrowRight, ArrowLeftRight, CalendarDays, Check, Copy, Settings, Plus, Lock, X, Monitor, Smartphone } from 'lucide-react';

/*
 * Help pieces for the Calendar page:
 *  - CalendarFlow       the one-way picture: Google -> CRM (read only), CRM entries stay in the CRM
 *  - GoogleSetupSteps   four illustrated steps to copy the "Secret address in iCal format"
 *  - NoGoogleCalendarYet  how a normal user starts using Google Calendar and adds an event
 * The drawings are simple sketches of the screens (not screenshots), so they stay correct when Google
 * changes colours. The same pieces are photographed for the PDF guide (tools/help-videos/make-calendar-guide.mjs).
 */

const frame = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden';
const bar = 'flex items-center gap-1.5 px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60';
const dots = (
  <span className="flex gap-1 mr-1" aria-hidden="true">
    <span className="w-1.5 h-1.5 rounded-full bg-rose-300" /><span className="w-1.5 h-1.5 rounded-full bg-amber-300" /><span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
  </span>
);
const Url = ({ children }) => <span className="flex-1 truncate rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] text-slate-500">{children}</span>;
const Line = ({ w = 'w-24', dark }) => <span className={`block h-1.5 rounded-full ${dark ? 'bg-slate-300 dark:bg-slate-600' : 'bg-slate-200 dark:bg-slate-700'} ${w}`} />;
const Pointer = ({ className = '' }) => (
  <span className={`absolute pointer-events-none ${className}`} aria-hidden="true">
    <svg width="18" height="22" viewBox="0 0 18 22"><path d="M2 1 L2 17 L6.5 13 L9.5 20 L12 19 L9 12 L15 12 Z" fill="#0f172a" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" /></svg>
  </span>
);
const Ring = ({ className = '' }) => <span className={`absolute rounded-lg ring-2 ring-rose-500 ring-offset-1 pointer-events-none ${className}`} aria-hidden="true" />;

/* ------------------------------------------------------------------ */
/* One-way picture                                                     */
/* ------------------------------------------------------------------ */

export function CalendarFlow({ compact = false, twoWay = false, oauthAvailable = false }) {
  // With Sign in with Google on offer the picture shows how it works after connecting (both ways)
  const both = twoWay || oauthAvailable;
  return (
    <div className={`grid ${compact ? 'gap-2' : 'gap-3'} text-[11px] text-slate-600 dark:text-slate-300`} data-cal-flow>
      <div className="flex items-stretch gap-2">
        <div className="flex-1 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 p-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-sky-800 dark:text-sky-200"><CalendarDays size={13} /> Google Calendar</div>
          <div className="mt-0.5">Events you add in Google (on phone or computer)</div>
        </div>
        <div className="flex flex-col items-center justify-center px-1 text-emerald-700 dark:text-emerald-300 shrink-0">
          {both ? <ArrowLeftRight size={20} /> : <ArrowRight size={20} />}
          <span className="text-[9.5px] font-semibold whitespace-nowrap">{both ? 'both ways' : 'every 15 min'}</span>
        </div>
        <div className="flex-1 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-200"><CalendarDays size={13} /> CRM Calendar</div>
          <div className="mt-0.5">Your tasks, follow-ups, lead calls and entries</div>
        </div>
      </div>
      <ul className="space-y-1">
        <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" /><span><b>Google → CRM.</b> Add a meeting in Google Calendar and it shows up here by itself.</span></li>
        {both ? (
          <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" /><span><b>CRM → Google.</b> Your CRM tasks, follow-ups, lead calls and entries are added to your Google Calendar (you choose which), so your phone reminds you. Your own Google events are never changed.</span></li>
        ) : oauthAvailable ? (
          <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" /><span><b>CRM → Google.</b> After <b>Sign in with Google</b>, your CRM tasks, follow-ups and entries also go to your Google Calendar, so your phone reminds you.</span></li>
        ) : (
          <li className="flex gap-1.5"><X size={13} className="text-rose-500 shrink-0 mt-px" /><span><b>CRM → Google does not.</b> Entries you add in the CRM stay in the CRM. The CRM can only read your Google Calendar, never change or add to it.</span></li>
        )}
        <li className="flex gap-1.5"><Check size={13} className="text-emerald-600 shrink-0 mt-px" /><span>No Google Calendar? No problem: use <b>+ Add entry</b> here. Your tasks and follow-ups show here anyway.</span></li>
        <li className="flex gap-1.5"><AlertDot /><span>In Google, add things as an <b>Event</b>. Google “Tasks” (the ones with a tick box) are not shared by Google, so they do not come here.</span></li>
      </ul>
    </div>
  );
}
function AlertDot() {
  return <span className="w-[13px] h-[13px] shrink-0 mt-px rounded-full bg-amber-400 text-white text-[9px] font-bold leading-[13px] text-center" aria-hidden="true">!</span>;
}

/* ------------------------------------------------------------------ */
/* Drawings of the four Google steps                                   */
/* ------------------------------------------------------------------ */

function Art1() {
  return (
    <div className={frame}>
      <div className={bar}>{dots}<Url>calendar.google.com</Url></div>
      <div className="relative p-2.5 h-[116px]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5"><span className="w-5 h-5 rounded bg-sky-500 text-white text-[9px] font-bold flex items-center justify-center">31</span><span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Calendar</span></div>
          <div className="relative flex items-center gap-2 text-slate-500">
            <span className="text-[10px]">Today</span>
            <span className="relative w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center"><Settings size={13} /></span>
            <Ring className="-inset-0 left-[30px] w-6 h-6" />
            <span className="w-5 h-5 rounded-full bg-violet-400" />
          </div>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-0.5">{Array.from({ length: 14 }, (_, i) => <span key={i} className="h-5 rounded-sm bg-slate-50 dark:bg-slate-800" />)}</div>
        <Pointer className="right-[34px] top-[26px]" />
        <div className="absolute right-2 top-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow px-2 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200">Settings</div>
      </div>
    </div>
  );
}

function Art2() {
  return (
    <div className={frame}>
      <div className={bar}>{dots}<Url>calendar.google.com/…/settings</Url></div>
      <div className="relative p-2.5 h-[116px] flex gap-3">
        <div className="w-[46%] space-y-1.5">
          <span className="block text-[10px] font-semibold text-slate-700 dark:text-slate-200">General</span>
          <Line w="w-16" />
          <span className="block text-[10px] font-semibold text-slate-700 dark:text-slate-200 pt-0.5">Settings for my calendars</span>
          <span className="relative flex items-center gap-1.5 rounded-md bg-sky-50 dark:bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200">
            <span className="w-2 h-2 rounded-full bg-sky-500" /> Your name
            <Ring className="-inset-0.5" />
          </span>
          <Line w="w-14" />
        </div>
        <div className="flex-1 space-y-1.5 pt-1"><Line w="w-full" dark /><Line w="w-3/4" /><Line w="w-5/6" /><Line w="w-2/3" /></div>
        <Pointer className="left-[86px] top-[60px]" />
      </div>
    </div>
  );
}

function Art3() {
  return (
    <div className={frame}>
      <div className={bar}>{dots}<Url>calendar.google.com/…/settings</Url></div>
      <div className="relative p-2.5 h-[116px] flex gap-3">
        <div className="w-[38%] space-y-1.5">
          <Line w="w-16" />
          <span className="block text-[9.5px] text-slate-400">Your name</span>
          <span className="block text-[9.5px] text-slate-500 pl-1.5">Access permissions</span>
          <span className="relative block text-[9.5px] font-semibold text-slate-800 dark:text-slate-100 pl-1.5">Integrate calendar<Ring className="-inset-0.5" /></span>
          <span className="block text-[9.5px] text-slate-500 pl-1.5">Remove calendar</span>
        </div>
        <div className="flex-1 space-y-1.5">
          <span className="block text-[10px] font-semibold text-slate-700 dark:text-slate-200">Integrate calendar</span>
          <span className="block text-[9px] text-slate-400">Calendar ID</span><Line w="w-full" />
          <span className="block text-[9px] text-slate-400">Public address in iCal format</span><Line w="w-full" />
          <span className="block text-[9px] text-slate-400">↓ scroll down</span>
        </div>
        <Pointer className="left-[92px] top-[66px]" />
      </div>
    </div>
  );
}

function Art4() {
  return (
    <div className={frame}>
      <div className={bar}>{dots}<Url>calendar.google.com/…/settings</Url></div>
      <div className="relative p-2.5 h-[116px] space-y-1">
        <span className="block text-[9px] text-slate-400 line-through decoration-rose-400">Public address in iCal format (not this one)</span>
        <Line w="w-4/5" />
        <span className="block text-[10px] font-semibold text-slate-800 dark:text-slate-100 pt-1">Secret address in iCal format</span>
        <div className="relative flex items-center gap-1.5">
          <span className="flex-1 flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10px] text-slate-500"><Lock size={10} /> ••••••••••••••••••••••••••••</span>
          <span className="relative w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"><Copy size={12} /><Ring className="-inset-0.5" /></span>
        </div>
        <span className="block text-[9px] text-slate-400">Warning: Only share this address with others you trust…</span>
        <Pointer className="right-[16px] top-[66px]" />
      </div>
    </div>
  );
}

function Art5() {
  return (
    <div className={frame}>
      <div className={bar}>{dots}<Url>crm.travel-trade.co.in</Url></div>
      <div className="relative p-2.5 h-[116px] space-y-1.5">
        <span className="block text-[10.5px] font-semibold text-slate-800 dark:text-slate-100">Connect my Google Calendar</span>
        <span className="block text-[9px] text-slate-400">Secret address in iCal format</span>
        <div className="flex items-center gap-1.5">
          <span className="relative flex-1 rounded-md border border-emerald-400 px-2 py-1 text-[10px] text-slate-500">https://calendar.google.com/…/basic.ics<Ring className="-inset-0.5 ring-emerald-500" /></span>
          <span className="rounded-md bg-emerald-600 text-white px-2 py-1 text-[10px] font-semibold">Connect</span>
        </div>
        <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"><Check size={12} /> Connected. 24 events found.</span>
      </div>
    </div>
  );
}

export const GOOGLE_STEPS = [
  { art: Art1, title: 'Open Google Calendar on a computer', text: <>Go to <b>calendar.google.com</b> and sign in with your Gmail. Click the <b>gear</b> (top right), then <b>Settings</b>.</> },
  { art: Art2, title: 'Click your calendar', text: <>On the left, under <b>Settings for my calendars</b>, click <b>your name</b>.</> },
  { art: Art3, title: 'Open “Integrate calendar”', text: <>Click <b>Integrate calendar</b> on the left, or scroll down to it.</> },
  { art: Art4, title: 'Copy the secret address', text: <>Scroll to <b>Secret address in iCal format</b> and click the <b>copy</b> button next to it. Not the “Public address”.</> },
  { art: Art5, title: 'Paste it in the CRM', text: <>Back in the CRM: <b>Calendar → Connect Google Calendar</b>, paste, press <b>Connect</b>. Done.</> },
];

export function GoogleSetupSteps({ columns = 1 }) {
  return (
    <ol className={`grid gap-3 ${columns === 2 ? 'sm:grid-cols-2' : ''}`} data-cal-steps>
      {GOOGLE_STEPS.map((s, i) => {
        const Art = s.art;
        return (
          <li key={s.title} className="rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 bg-slate-50/60 dark:bg-slate-800/40" data-cal-step={i + 1}>
            <div className="flex items-start gap-2 mb-2">
              <span className="w-5 h-5 shrink-0 rounded-full bg-emerald-600 text-white text-[10.5px] font-bold flex items-center justify-center">{i + 1}</span>
              <div className="text-[11.5px] leading-snug text-slate-600 dark:text-slate-300"><div className="font-semibold text-slate-800 dark:text-slate-100">{s.title}</div>{s.text}</div>
            </div>
            <Art />
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Starting with Google Calendar                                       */
/* ------------------------------------------------------------------ */

export function NoGoogleCalendarYet({ oauthAvailable = false }) {
  return (
    <div className="space-y-2 text-[11.5px] text-slate-600 dark:text-slate-300" data-cal-start>
      <p><b>Every Gmail account already has a Google Calendar.</b> There is nothing to create. If you have a Gmail address, you have a calendar.</p>
      <ol className="list-decimal pl-4 space-y-1">
        <li>On your phone, install <b>Google Calendar</b> from the Play Store / App Store (on Android it is often already there). On a computer, open <b>calendar.google.com</b>.</li>
        <li>Sign in with your Gmail.</li>
        <li>Press <b className="inline-flex items-center gap-0.5"><Plus size={11} /> Create</b> (on the phone: the big <b>+</b> button) → <b>Event</b>.</li>
        <li>Type what it is, pick the date and time, and <b>Save</b>.</li>
      </ol>
      <p>After you connect it once ({oauthAvailable ? 'Sign in with Google above' : 'steps above'}), every event you add like this also shows in your CRM calendar.</p>
      {!oauthAvailable && (
      <div className="grid sm:grid-cols-2 gap-2 pt-1">
        <div className="flex gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-2"><Monitor size={15} className="shrink-0 text-slate-400" /><span><b>Connecting needs a computer</b> (once). The secret address is only in Google Calendar on the web, not in the phone app.</span></div>
        <div className="flex gap-2 rounded-lg border border-slate-200 dark:border-slate-700 p-2"><Smartphone size={15} className="shrink-0 text-slate-400" /><span><b>Only a phone?</b> Open Chrome → calendar.google.com → menu <b>⋮</b> → tick <b>Desktop site</b>, then follow the steps.</span></div>
      </div>
      )}
    </div>
  );
}
