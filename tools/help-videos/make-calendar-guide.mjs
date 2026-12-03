/**
 * Makes frontend/public/guides/calendar-google-setup-guide.pdf (Calendar + connecting Google Calendar).
 * 1. Starts the fake Google (sign-in + Calendar API) on :5096 (fake-google.mjs)
 * 2. Seeds a demo company on the LOCAL backend: owner, two staff, tasks, follow-ups, calendar entries,
 *    and one staff member connected with "Sign in with Google"
 * 3. Screenshots the CRM Calendar screens and prints tools/help-videos/guides/calendar/*.html to PDF
 *
 *   PWCORE=<playwright-core> SERVE_URL=http://localhost:5192 node tools/help-videos/make-calendar-guide.mjs
 * Needs: crm-backend-local on :5000 with the GOOGLE_* fake settings (see fake-google.mjs), and the built CRM on SERVE_URL.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startFakeGoogle } from './fake-google.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PWCORE);
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const API = process.env.API || 'http://localhost:5000/api/v1';
const APP = process.env.SERVE_URL || 'http://localhost:5192';
const OUT = path.join(ROOT, 'frontend/public/guides');
const SHOTS = path.join(here, '__rec/guide-shots');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

// ---- Dates in India time ----
const today = new Date(Date.now() + 330 * 6e4).toISOString().slice(0, 10);
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ymd = (d) => d.replace(/-/g, '');
const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
const wk = (n) => day(n - dow); // day n of this week (0 = Monday)

// ---- Fake Google (its sample events are dated from today) ----
const fakeGoogle = startFakeGoogle(Number(process.env.FAKE_GOOGLE_PORT || 5096));

// ---- Seed ----
const call = async (m, p, t, b) => {
  const r = await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${j && j.message}`);
  return j.data;
};
const u = Date.now();
const pw = `Guide#${u}`;
const owner = await call('POST', '/auth/register', null, { name: 'Ravi Kumar', email: `ravi${u}@example.test`, password: pw, company_name: 'Nova Agro Exports' });
const T = owner.token;
const s1 = await call('POST', '/admin/users', T, { name: 'Priya Sharma', email: `priya${u}@example.test`, password: pw });
const s2 = await call('POST', '/admin/users', T, { name: 'Arjun Mehta', email: `arjun${u}@example.test`, password: pw });
for (const s of [s1, s2]) await call('PATCH', `/admin/users/${s.id}`, T, { permissions: { view_tasks: true, view_followup: true, view_leads: true } });
const S1 = (await call('POST', '/auth/login', null, { email: `priya${u}@example.test`, password: pw })).token;
const S2 = (await call('POST', '/auth/login', null, { email: `arjun${u}@example.test`, password: pw })).token;
await call('POST', '/tasks', T, { title: 'Book 2 containers – Jebel Ali', assigned_to: s1.id, due_date: wk(2), deadline_time: '15:00', priority: 'High' });
await call('POST', '/tasks', T, { title: 'Send rice samples to Lagos', assigned_to: s2.id, due_date: wk(1), deadline_time: '12:00' });
await call('POST', '/tasks', T, { title: 'Phytosanitary certificate', assigned_to: s2.id, due_date: wk(4), deadline_time: '11:00' });
await call('POST', '/followup', T, { client_name: 'Lagos Agro Mills', scheduled_date: wk(2), scheduled_time: '4:30 PM', assigned_to: s2.id, agenda: 'Price follow-up' });
await call('POST', '/leads', S1, { company_name: 'Al Noor Foods', country: 'United Arab Emirates', contacts: [{ name: 'Ahmed', phone: '+971 50 111 2222' }], follow_up_date: wk(3), follow_up_time: '10:30', next_follow_up_action: 'Send CIF price', today_remarks: 'Asked for turmeric price' });
await call('POST', '/calendar/events', S1, { title: 'Visit cold store', date: wk(0), start_time: '11:00', end_time: '12:00', location: 'Kochi' });
await call('POST', '/calendar/events', S2, { title: 'Bank visit for LC', date: wk(1), start_time: '10:00', end_time: '11:00' });
await call('POST', '/calendar/events', S2, { title: 'Buyer call – Hanoi', date: wk(4), start_time: '17:00' });
await call('POST', '/calendar/events', T, { title: 'Gulfood trip', date: wk(14), end_date: wk(16), all_day: true });
await call('POST', '/calendar/events', T, { title: 'Monthly review with Arjun', date: wk(4), start_time: '16:00', user_id: s2.id });
// Priya: Sign in with Google (fake sign-in page -> CRM callback)
{
  const { url } = await call('POST', '/calendar/google/start', S1);
  const signIn = await fetch(url, { redirect: 'manual' });
  const back = await fetch(signIn.headers.get('location'), { redirect: 'manual' });
  if (!/gcal=connected/.test(back.headers.get('location') || '')) throw new Error(`Google sign-in failed: ${back.headers.get('location')}`);
  await new Promise((r) => setTimeout(r, 4000)); // CRM items reach the fake Google
}

// ---- Screenshots ----
const browser = await chromium.launch({ channel: 'chrome' });
const shots = {};
const errors = [];
async function session(token) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5 });
  await ctx.addInitScript((t) => { try { localStorage.setItem('crm_token', t); localStorage.setItem('crm_tour_skip', '1'); localStorage.setItem('crm_active_tab', 'calendar'); localStorage.removeItem('crm_cal_help'); localStorage.setItem('crm_push_banner_hidden_at', String(Date.now())); } catch {} }, token);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP);
  await page.waitForSelector('[data-calendar-page]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  // A guided tour may still pop up on a first login
  for (const name of [/Skip tour/i]) await page.getByRole('button', { name }).click({ timeout: 1500 }).catch(() => {});
  // The "What's new" popup comes ~2.5 s after login: close it
  await page.locator('[data-whats-new-ok]').click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { ctx, page };
}
async function shot(page, name, locator, opts = {}) {
  const file = path.join(SHOTS, `${name}.jpg`);
  try {
    const el = locator ? page.locator(locator).first() : null;
    if (el) { await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: file, type: 'jpeg', quality: 82, ...opts }); }
    else await page.screenshot({ path: file, type: 'jpeg', quality: 82, ...opts });
    shots[name] = `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch (e) { errors.push(`${name}: ${e.message.split('\n')[0]}`); }
}
const week = async (page) => { await page.getByRole('tab', { name: 'Week' }).click(); await page.waitForTimeout(1200); };

{ // Owner: team calendar (week view, everyone)
  const { ctx, page } = await session(T);
  await page.locator('[data-cal-help]').getByRole('button', { name: /Hide/ }).click();
  await week(page);
  await shot(page, 'cal-owner', '[data-calendar-page]');
  await ctx.close();
}
{ // Staff with Google connected
  const { ctx, page } = await session(S1);
  await page.locator('[data-cal-help]').getByRole('button', { name: /Hide/ }).click();
  await week(page);
  await shot(page, 'cal-staff', '[data-calendar-page]');
  await page.locator('[data-cal-connect]').click();
  await page.waitForSelector('[data-cal-google]');
  await page.waitForTimeout(800);
  await shot(page, 'cal-twoway', '[data-cal-connected]');
  await page.keyboard.press('Escape');
  await page.locator('[data-cal-add]').click();
  await page.waitForSelector('[data-cal-form]');
  await page.locator('#cal-title').fill('Meeting with Al Noor Foods');
  await page.locator('#cal-loc').fill('Dubai office');
  await page.waitForTimeout(400);
  await shot(page, 'cal-add', '[role="dialog"]');
  await ctx.close();
}
{ // Staff not connected yet: the steps and the paste box
  const { ctx, page } = await session(S2);
  await page.locator('[data-cal-connect]').click();
  await page.waitForSelector('[data-cal-oauth]');
  await page.waitForTimeout(800);
  await shot(page, 'cal-oauth', '[data-cal-oauth]');
  await page.locator('[data-cal-secret] > summary').click();
  await page.waitForSelector('[data-cal-steps]');
  // The window's sticky title would cover the top of the steps in the screenshot
  await page.addStyleTag({ content: '[role="dialog"] > .sticky { position: static !important; }' });
  await page.waitForTimeout(600);
  await shot(page, 'cal-steps', '[data-cal-steps]');
  await page.locator('#cal-feed-url').fill('https://calendar.google.com/calendar/ical/arjun%40gmail.com/private-1a2b3c/basic.ics');
  await page.getByRole('button', { name: 'Show address' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'cal-paste', '[data-cal-google] form');
  await ctx.close();
}

// ---- Fill the HTML and print ----
const css = fs.readFileSync(path.join(here, 'guides/guide.css'), 'utf8');
const made = [];
const dir = path.join(here, 'guides/calendar');
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.html'))) {
  let html = fs.readFileSync(path.join(dir, file), 'utf8');
  html = html.replace('/*CSS*/', css).replace(/\{\{shot:([a-z0-9-]+)\}\}/g, (m, name) => {
    if (!shots[name]) { errors.push(`${file}: missing screenshot ${name}`); return ''; }
    return shots[name];
  });
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  const pdf = path.join(OUT, file.replace(/\.html$/, '.pdf'));
  await page.pdf({ path: pdf, format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '16mm', left: '13mm', right: '13mm' },
    displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: '<div style="font-size:8px;color:#94a3b8;width:100%;text-align:center;font-family:Segoe UI,Arial">Travel-Trade CRM · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>' });
  const pages = (fs.readFileSync(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  made.push(`${path.basename(pdf)}: ${pages} pages, ${Math.round(fs.statSync(pdf).size / 1024)} KB`);
  await page.close();
}
await browser.close();
fakeGoogle.close();
console.log(made.join('\n'));
if (errors.length) { console.log('PROBLEMS:\n' + [...new Set(errors)].join('\n')); process.exitCode = 1; }
