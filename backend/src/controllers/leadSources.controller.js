/**
 * Lead Sources: buyer enquiries from B2B portals and other tools land in the CRM as leads automatically.
 *
 * - IndiaMART Pull API: we ask IndiaMART for new enquiries every few minutes with the seller's CRM key
 *   (IndiaMART rules: at most one call per 5 minutes, window up to 7 days, dedupe on UNIQUE_QUERY_ID).
 * - IndiaMART Push API: IndiaMART posts each new enquiry to the company's private link (no polling).
 * - TradeIndia "My Inquiry API" (beta: TradeIndia publishes no reference, field names are read loosely).
 * - Webhook: one private link per company. Any tool (website form, Pabbly, Zapier, Google Ads lead form,
 *   ExportersIndia where its plan can push, ...) posts a lead to it.
 *
 * A new enquiry becomes a lead (source = the portal), assigned by the company's rule, with a follow-up today.
 * The same phone / email as an existing lead adds a remark to that lead instead of a duplicate.
 * Settings live in the waRecords collection (kind = 'lead_sources'), secrets encrypted.
 */
const crypto = require('crypto');
const ApiResponse = require('../utils/apiResponse');
const config = require('../config/env');
const { dataStore, generateId, dbSync } = require('../repositories/dataStore');
const { isOwnerUser, isSuperAdmin, staffBelongsToOwner } = require('../utils/access');
const { usedBytes, storageLimitMb } = require('../utils/usage');
const mailer = require('../services/mailer.service');

const PROVIDERS = {
  indiamart: { label: 'IndiaMART', everyMs: 6 * 60000 },
  tradeindia: { label: 'TradeIndia', everyMs: 15 * 60000 },
};
const WEBHOOK_SOURCE = 'Webhook';
const MAX_LOG = 40;
const DAILY_CAP = Number(process.env.LEAD_SOURCES_DAILY_CAP) || 1000; // new leads per company per day (flood guard)

const nowIso = () => new Date().toISOString();
const str = (v, max = 200) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim().slice(0, max);
const longStr = (v, max = 2000) => (v == null ? '' : String(v)).replace(/\\n/g, '\n').replace(/\r/g, '').trim().slice(0, max);
const digits = (v) => String(v || '').replace(/[^0-9]/g, '');
const IST_MS = 5.5 * 3600 * 1000;
const istDate = (ms = Date.now()) => new Date(ms + IST_MS).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

const all = () => dataStore.waRecords || (dataStore.waRecords = []);
const save = (rec) => {
  rec.updated_at = nowIso();
  const list = all();
  const i = list.findIndex((r) => r.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  dbSync.saveWaRecord(rec);
  return rec;
};
const recordOf = (owner) => all().find((r) => r.kind === 'lead_sources' && r.owner_id === owner) || null;
const ensureRecord = (owner) => recordOf(owner) || save({
  id: generateId('lsrc'),
  kind: 'lead_sources',
  owner_id: owner,
  webhook_key: crypto.randomBytes(18).toString('base64url'),
  providers: {},
  assign: { mode: 'owner', user_id: '', rr: 0 },
  log: [],
  created_at: nowIso(),
});
const recordByKey = (key) => (key ? all().find((r) => r.kind === 'lead_sources' && r.webhook_key === key) : null);
const prov = (rec, name) => (rec.providers[name] = rec.providers[name] || {});

const inboundUrl = (rec) => `${config.apiPublicUrl}/api/v1/lead-sources/in/${rec.webhook_key}`;
const indiamartPushUrl = (rec) => `${config.apiPublicUrl}/api/v1/lead-sources/push/indiamart/${rec.webhook_key}`;

const addLog = (rec, entry) => {
  rec.log = [{ at: nowIso(), ...entry }, ...(rec.log || [])].slice(0, MAX_LOG);
};

/* ------------------------------------------------------------------ */
/* Who gets the new lead                                               */
/* ------------------------------------------------------------------ */

const ownerUser = (owner) => dataStore.users.find((u) => u.id === owner) || null;
const activeStaff = (owner) => {
  const o = ownerUser(owner);
  if (!o) return [];
  return dataStore.users.filter((u) => staffBelongsToOwner(u, o) && u.is_active !== false && !u.deleted && !u.is_deleted && !u.deleted_at);
};
const pickAssignee = (rec) => {
  const a = rec.assign || {};
  const staff = activeStaff(rec.owner_id);
  if (a.mode === 'user' && a.user_id && (a.user_id === rec.owner_id || staff.some((s) => s.id === a.user_id))) return a.user_id;
  if (a.mode === 'round_robin' && staff.length) {
    const i = (Number(a.rr) || 0) % staff.length;
    rec.assign = { ...a, rr: i + 1 };
    return staff[i].id;
  }
  return rec.owner_id;
};

/* ------------------------------------------------------------------ */
/* Turning an enquiry into a lead                                      */
/* ------------------------------------------------------------------ */

const companyLeads = (owner) => {
  const o = ownerUser(owner);
  const staffIds = new Set([owner, ...activeStaff(owner).map((s) => s.id)]);
  const companyId = o && o.company_id;
  return dataStore.leads.filter((l) =>
    l.owner_id === owner ||
    (companyId && l.company_id === companyId && !['comp_1', 'comp_traveltrade_1', 'comp_stellarsync_1', 'comp_default'].includes(companyId)) ||
    staffIds.has(l.created_by_id) || staffIds.has(l.assigned_to));
};

/** Same phone, with or without the country code / leading 0 (compares the last 8-10 digits). */
const samePhone = (a, b) => {
  const da = digits(a); const db = digits(b);
  if (da.length < 8 || db.length < 8) return false;
  const n = Math.min(10, da.length, db.length);
  return da.slice(-n) === db.slice(-n);
};

const notify = (userId, owner, title, message, leadId) => {
  const u = dataStore.users.find((x) => x.id === userId);
  const notif = {
    id: generateId('notif'),
    target: 'specific_user',
    target_user_id: userId,
    target_name: u ? u.name : '',
    owner_id: owner,
    title,
    message,
    type: 'info',
    priority: 'normal',
    kind: 'new_lead',
    lead_id: leadId,
    created_at: nowIso(),
    created_by: 'Lead Sources',
    read_by: [],
  };
  dataStore.notifications.unshift(notif);
  dbSync.saveNotification(notif);
  try { require('../services/push.service').sendToUser(userId, { title, body: message, tab: 'leads', tag: `lead-${leadId}` }).catch(() => {}); } catch { /* push is optional */ }
};

/**
 * One enquiry → a new lead, a remark on an existing lead, or nothing (already imported).
 * e = { source, external_id, name, company, phone, email, city, state, country, address, pincode,
 *       product, subject, message, at, extra }
 */
const ingest = (rec, e) => {
  const owner = rec.owner_id;
  const source = str(e.source, 60) || WEBHOOK_SOURCE;
  const externalRef = e.external_id ? `${source.toLowerCase()}:${str(e.external_id, 120)}` : '';
  const leads = companyLeads(owner);

  if (externalRef && leads.some((l) => l.external_ref === externalRef || (Array.isArray(l.external_refs) && l.external_refs.includes(externalRef)))) {
    return { result: 'duplicate' };
  }

  const name = str(e.name, 120);
  const company = str(e.company, 160);
  const phone = str(e.phone, 40);
  const email = str(e.email, 160).toLowerCase();
  if (!name && !company && !phone && !email) return { result: 'skipped', reason: 'No name, phone or email' };

  const product = str(e.product, 160);
  const subject = str(e.subject, 200);
  const message = longStr(e.message, 1500);
  const summary = [subject, product && !subject.includes(product) ? `Product: ${product}` : '', message].filter(Boolean).join(' | ').slice(0, 1500);
  const today = istDate();
  const author = `${source} (auto)`;

  // Same buyer already in the CRM: add the new enquiry to that lead
  const existing = leads.find((l) => (phone && [l.phone, l.whatsapp, ...((l.contacts || []).map((c) => c && c.phone))].some((p) => samePhone(p, phone)))
    || (email && [l.email, ...((l.contacts || []).map((c) => c && c.email))].some((m) => String(m || '').toLowerCase() === email)));
  if (existing) {
    const remark = {
      today_remark: `New enquiry from ${source}${summary ? `: ${summary}` : ''}`,
      planned_action: 'Reply to the new enquiry',
      remark: `New enquiry from ${source}${summary ? `: ${summary}` : ''}`,
      follow_up_date: today,
      date: nowIso(),
      author,
    };
    existing.previous_remarks = [...(existing.previous_remarks || []), remark];
    existing.today_remarks = remark.today_remark;
    existing.next_follow_up_action = remark.planned_action;
    existing.follow_up_date = today;
    if (externalRef) existing.external_refs = [...(existing.external_refs || []), externalRef].slice(-50);
    existing.updated_at = nowIso();
    dbSync.saveLead(existing);
    const act = {
      id: generateId('act'), type: 'note', system: true, title: `New ${source} enquiry`,
      description: `Repeat enquiry from ${existing.name}${product ? ` (${product})` : ''}`,
      lead_id: existing.id, user_id: 'system', duration_minutes: null, timestamp: nowIso(),
    };
    dataStore.activities.unshift(act);
    dbSync.saveActivity(act);
    if (existing.assigned_to) notify(existing.assigned_to, owner, `Repeat enquiry from ${source}`, `${existing.name}${product ? ` · ${product}` : ''}`, existing.id);
    return { result: 'merged', lead_id: existing.id, name: existing.name };
  }

  // Flood / storage guards
  const o = ownerUser(owner);
  if (o && usedBytes(o) > storageLimitMb(o) * 1024 * 1024) return { result: 'error', reason: 'Storage limit reached' };
  const createdToday = leads.filter((l) => l.auto_source && String(l.created_at || '').slice(0, 10) === new Date().toISOString().slice(0, 10)).length;
  if (createdToday >= DAILY_CAP) return { result: 'error', reason: `Daily limit of ${DAILY_CAP} automatic leads reached` };

  const assignee = pickAssignee(rec);
  const assigneeUser = dataStore.users.find((u) => u.id === assignee);
  const leadName = company || name || phone || email;
  const country = str(e.country, 60);
  const remark = `Enquiry received from ${source}${summary ? `: ${summary}` : ''}`;
  const lead = {
    id: generateId('lead'),
    company_id: (o && o.company_id) || `comp_${owner}`,
    owner_id: owner,
    name: leadName,
    company_name: leadName,
    type: 'Export',
    contacts: name || phone || email ? [{ name, phone, email }] : [],
    contact_person: name,
    email,
    phone,
    whatsapp: '',
    extra_whatsapp: [],
    website: '',
    country,
    source,
    address: str(e.address, 300),
    state: str(e.state, 80),
    city: str(e.city, 80),
    pincode: str(e.pincode, 12),
    credit_rating: 'Not Rated',
    products: product ? [product] : [],
    product,
    quantity: 0,
    quantity_unit: 'MT',
    price: 0,
    value: 0,
    stage: 'Lead Generation',
    priority: '',
    export_requirements: message ? { product_notes: message.slice(0, 1000) } : {},
    assigned_to: assignee,
    agent_name: assigneeUser ? assigneeUser.name : '',
    created_by_id: owner,
    created_by_name: author,
    follow_up_date: today,
    follow_up_time: '10:00',
    today_remarks: remark,
    next_follow_up_action: 'Call the buyer and understand the requirement',
    previous_remarks: [{
      today_remark: remark,
      planned_action: 'Call the buyer and understand the requirement',
      remark,
      follow_up_date: today,
      date: nowIso(),
      author,
    }],
    notes: message,
    tags: [source.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')].filter(Boolean),
    email_unsubscribed: false,
    auto_source: true,
    external_ref: externalRef,
    enquiry_at: str(e.at, 40),
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  dataStore.leads.unshift(lead);
  dbSync.saveLead(lead);
  const act = {
    id: generateId('act'), type: 'note', system: true, title: 'Lead added automatically',
    description: `New ${source} enquiry from ${leadName}${product ? ` (${product})` : ''}`,
    lead_id: lead.id, user_id: 'system', duration_minutes: null, timestamp: nowIso(),
  };
  dataStore.activities.unshift(act);
  dbSync.saveActivity(act);
  notify(assignee, owner, `New lead from ${source}`, `${leadName}${product ? ` · ${product}` : ''}${country ? ` · ${country}` : ''}`, lead.id);
  return { result: 'created', lead_id: lead.id, name: leadName };
};

const ingestMany = (rec, items, provider) => {
  const counts = { created: 0, merged: 0, duplicate: 0, skipped: 0, error: 0 };
  for (const e of items) {
    let r;
    try { r = ingest(rec, e); } catch (err) { r = { result: 'error', reason: err.message }; }
    counts[r.result] = (counts[r.result] || 0) + 1;
    if (r.result === 'created' || r.result === 'merged' || r.result === 'error') {
      addLog(rec, { provider, result: r.result, name: r.name || str(e.company || e.name || e.phone, 80), lead_id: r.lead_id || '', reason: r.reason || '' });
    }
  }
  if (provider && rec.providers[provider]) {
    const p = rec.providers[provider];
    p.imported = (Number(p.imported) || 0) + counts.created;
    p.merged = (Number(p.merged) || 0) + counts.merged;
    p.last_lead_at = counts.created || counts.merged ? nowIso() : p.last_lead_at || null;
  }
  save(rec);
  return counts;
};

/* ------------------------------------------------------------------ */
/* Mapping portal / tool fields                                        */
/* ------------------------------------------------------------------ */

let regionNames = null;
try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* old runtime: keep codes */ }
/** "AE" → "United Arab Emirates"; full names pass through unchanged. */
const countryName = (v) => {
  const c = str(v, 60);
  if (/^[A-Za-z]{2}$/.test(c) && regionNames) {
    try { const n = regionNames.of(c.toUpperCase()); if (n && n !== c.toUpperCase()) return n; } catch { /* unknown code */ }
  }
  return c;
};

const fromIndiaMart = (q) => ({
  source: 'IndiaMART',
  external_id: q.UNIQUE_QUERY_ID,
  name: q.SENDER_NAME && q.SENDER_NAME !== 'IndiaMART Buyer' ? q.SENDER_NAME : '',
  company: q.SENDER_COMPANY,
  phone: q.SENDER_MOBILE || q.SENDER_PHONE || q.SENDER_MOBILE_ALT || q.SENDER_PHONE_ALT,
  email: q.SENDER_EMAIL || q.SENDER_EMAIL_ALT,
  address: q.SENDER_ADDRESS,
  city: q.SENDER_CITY,
  state: q.SENDER_STATE,
  pincode: q.SENDER_PINCODE,
  country: countryName(q.SENDER_COUNTRY_ISO),
  product: q.QUERY_PRODUCT_NAME || q.QUERY_MCAT_NAME,
  subject: q.SUBJECT,
  message: q.QUERY_MESSAGE,
  at: q.QUERY_TIME,
});

const pick = (o, keys) => { for (const k of keys) { if (o[k] != null && String(o[k]).trim() !== '') return o[k]; } return ''; };
const fromTradeIndia = (q) => ({
  source: 'TradeIndia',
  external_id: pick(q, ['rfi_id', 'inquiry_id', 'enquiry_id', 'id']),
  name: pick(q, ['sender_name', 'name', 'buyer_name']),
  company: pick(q, ['sender_co', 'sender_company', 'company', 'company_name']),
  phone: pick(q, ['sender_mobile', 'mobile', 'sender_phone', 'phone']),
  email: pick(q, ['sender_email', 'email']),
  city: pick(q, ['sender_city', 'city']),
  state: pick(q, ['sender_state', 'state']),
  country: pick(q, ['sender_country', 'country']),
  product: pick(q, ['product_name', 'product']),
  subject: pick(q, ['subject']),
  message: pick(q, ['message', 'inquiry_message', 'description']),
  at: [pick(q, ['generated_date', 'date']), pick(q, ['generated_time', 'time'])].filter(Boolean).join(' '),
});

/** Any tool: flat JSON or form fields with common names, or Facebook-style field_data. */
const flattenFieldData = (body) => {
  const out = { ...body };
  const fd = Array.isArray(body.field_data) ? body.field_data : null;
  if (fd) fd.forEach((f) => { if (f && f.name) out[String(f.name).toLowerCase()] = Array.isArray(f.values) ? f.values[0] : f.value; });
  Object.keys(body).forEach((k) => { out[k.toLowerCase().replace(/[\s-]+/g, '_')] = body[k]; });
  return out;
};
const fromGeneric = (raw, defaultSource) => {
  const b = flattenFieldData(raw || {});
  const first = pick(b, ['first_name', 'firstname']);
  const last = pick(b, ['last_name', 'lastname']);
  return {
    source: str(pick(b, ['source', 'lead_source', 'platform']), 60) || defaultSource,
    external_id: pick(b, ['external_id', 'lead_id', 'leadgen_id', 'enquiry_id', 'inquiry_id', 'id']),
    name: pick(b, ['name', 'full_name', 'contact_name', 'contact_person', 'buyer_name', 'sender_name']) || [first, last].filter(Boolean).join(' '),
    company: pick(b, ['company', 'company_name', 'organization', 'organisation', 'business', 'business_name', 'firm']),
    phone: pick(b, ['phone', 'mobile', 'phone_number', 'mobile_number', 'contact_number', 'whatsapp', 'whatsapp_number', 'tel']),
    email: pick(b, ['email', 'email_address', 'mail']),
    city: pick(b, ['city', 'town']),
    state: pick(b, ['state', 'region', 'province']),
    country: countryName(pick(b, ['country', 'country_name', 'country_code'])),
    address: pick(b, ['address', 'street']),
    pincode: pick(b, ['pincode', 'zip', 'postal_code']),
    product: pick(b, ['product', 'products', 'product_name', 'requirement', 'service', 'interest']),
    subject: pick(b, ['subject', 'title']),
    message: pick(b, ['message', 'notes', 'note', 'comments', 'comment', 'enquiry', 'inquiry', 'description', 'details']),
    at: pick(b, ['created_time', 'created_at', 'date', 'time']),
  };
};

/* ------------------------------------------------------------------ */
/* Pulling from the portals                                            */
/* ------------------------------------------------------------------ */

const fetchJson = async (url) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json', 'User-Agent': 'TravelTradeCRM/1.0' } });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  } finally { clearTimeout(t); }
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** IndiaMART time format (IST): DD-Mon-YYYYHH:MM:SS */
const imTime = (ms) => {
  const d = new Date(ms + IST_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
};

class PullError extends Error {
  constructor(message, { retryAfterMs = 0, fatal = false } = {}) { super(message); this.retryAfterMs = retryAfterMs; this.fatal = fatal; }
}

const pullIndiaMart = async (p) => {
  const key = p.key_enc ? mailer.decryptSecret(p.key_enc) : '';
  if (!key) throw new PullError('CRM key missing', { fatal: true });
  const end = Date.now();
  const lastEnd = p.cursor_ms ? Number(p.cursor_ms) : end - 24 * 3600 * 1000;
  // Start 5 minutes before the last window ended (IndiaMART's advice); never more than 7 days back
  const start = Math.max(lastEnd - 5 * 60000, end - 7 * 24 * 3600 * 1000 + 60000);
  const url = `${process.env.INDIAMART_API_BASE || 'https://mapi.indiamart.com'}/wservce/crm/crmListing/v2/?glusr_crm_key=${encodeURIComponent(key)}&start_time=${encodeURIComponent(imTime(start))}&end_time=${encodeURIComponent(imTime(end))}`;
  const { status, data } = await fetchJson(url);
  const code = Number((data && data.CODE) || status);
  const msg = str((data && data.MESSAGE) || '', 200);
  if (code === 204) return { items: [], cursorMs: end };
  if (code === 429) throw new PullError(msg || 'IndiaMART asked us to wait', { retryAfterMs: /too many/i.test(msg) ? 16 * 60000 : 6 * 60000 });
  if (code === 401) throw new PullError(msg || 'IndiaMART did not accept the CRM key. It may be wrong, regenerated, or unused for 7 days.', { fatal: true });
  if (code !== 200 || !data || !Array.isArray(data.RESPONSE)) throw new PullError(msg || `IndiaMART answered ${code}`, { retryAfterMs: 10 * 60000 });
  return { items: data.RESPONSE.map(fromIndiaMart), cursorMs: end };
};

const pullTradeIndia = async (p) => {
  const key = p.key_enc ? mailer.decryptSecret(p.key_enc) : '';
  if (!p.userid || !p.profile_id || !key) throw new PullError('User ID, Profile ID or Key missing', { fatal: true });
  const from = istDate(Date.now() - (p.cursor_ms ? 24 : 72) * 3600 * 1000);
  const to = istDate();
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const url = `${process.env.TRADEINDIA_API_BASE || 'https://www.tradeindia.com'}/utils/my_inquiry.html?userid=${encodeURIComponent(p.userid)}&profile_id=${encodeURIComponent(p.profile_id)}&key=${encodeURIComponent(key)}&from_date=${from}&to_date=${to}&limit=100&page_no=${page}`;
    const { status, data } = await fetchJson(url);
    if (status === 429) throw new PullError('TradeIndia asked us to wait', { retryAfterMs: 30 * 60000 });
    if (status === 401 || status === 403) throw new PullError('TradeIndia did not accept the User ID / Profile ID / Key', { fatal: true });
    if (status >= 500) throw new PullError(`TradeIndia answered ${status}`, { retryAfterMs: 20 * 60000 });
    if (typeof data === 'string') {
      if (/^\s*no\b/i.test(data) || !data.trim()) break;
      if (/invalid|unauthori|wrong/i.test(data)) throw new PullError(str(data, 160), { fatal: true });
      throw new PullError(`TradeIndia answered something we could not read: ${str(data, 120)}`, { retryAfterMs: 30 * 60000 });
    }
    const list = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : Array.isArray(data && data.inquiries) ? data.inquiries : [];
    if (!Array.isArray(data) && data && (data.status === 'error' || data.error)) throw new PullError(str(data.message || data.error, 160) || 'TradeIndia returned an error', { fatal: /key|auth|invalid/i.test(String(data.message || data.error)) });
    items.push(...list.map(fromTradeIndia));
    if (list.length < 100) break;
  }
  return { items, cursorMs: Date.now() };
};

const PULLERS = { indiamart: pullIndiaMart, tradeindia: pullTradeIndia };
const running = new Set();

const pullNow = async (rec, name) => {
  const p = prov(rec, name);
  const lockKey = `${rec.owner_id}:${name}`;
  if (running.has(lockKey)) return { busy: true };
  running.add(lockKey);
  p.last_pull_at = nowIso();
  try {
    const { items, cursorMs } = await PULLERS[name](p);
    p.cursor_ms = cursorMs;
    p.last_ok_at = nowIso();
    p.last_error = '';
    p.next_pull_ms = Date.now() + PROVIDERS[name].everyMs;
    const counts = ingestMany(rec, items, name);
    return { ok: true, found: items.length, ...counts };
  } catch (err) {
    p.last_error = err.message || 'Could not fetch enquiries';
    p.next_pull_ms = Date.now() + (err.retryAfterMs || PROVIDERS[name].everyMs);
    if (err.fatal) { p.enabled = false; p.paused_reason = p.last_error; }
    addLog(rec, { provider: name, result: 'error', reason: p.last_error });
    save(rec);
    return { ok: false, error: p.last_error, paused: Boolean(err.fatal) };
  } finally {
    running.delete(lockKey);
  }
};

let timer = null;
const tick = async () => {
  const due = all().filter((r) => r.kind === 'lead_sources');
  for (const rec of due) {
    for (const name of Object.keys(PULLERS)) {
      const p = rec.providers && rec.providers[name];
      if (!p || !p.enabled || p.mode === 'push') continue;
      if (Number(p.next_pull_ms) > Date.now()) continue;
      await pullNow(rec, name); // one at a time: gentle on the portals and on our memory
    }
  }
};
const startLeadSourcesPoller = () => {
  if (timer) return;
  timer = setInterval(() => tick().catch((e) => console.warn('[Lead sources]', e.message)), Number(process.env.LEAD_SOURCES_TICK_MS) || 60000);
  if (timer.unref) timer.unref();
};

/* ------------------------------------------------------------------ */
/* Public endpoints (no login): the company's private links            */
/* ------------------------------------------------------------------ */

const hits = new Map(); // key -> { minute, n }
const tooMany = (key, limit = 120) => {
  const minute = Math.floor(Date.now() / 60000);
  const h = hits.get(key);
  if (!h || h.minute !== minute) { hits.set(key, { minute, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  h.n += 1;
  return h.n > limit;
};

/** Any tool posts one lead (or a list of up to 50) as JSON or a form. */
const receiveWebhook = async (req, res) => {
  const rec = recordByKey(req.params.key);
  if (!rec) return res.status(404).json({ success: false, message: 'Unknown link' });
  if (tooMany(rec.webhook_key)) return res.status(429).json({ success: false, message: 'Too many requests, slow down' });
  const body = req.body;
  const list = Array.isArray(body) ? body : Array.isArray(body && body.leads) ? body.leads : [body || {}];
  // An IndiaMART push sent to the general link still works
  const items = list.slice(0, 50).map((b) => {
    const im = b && (b.RESPONSE || (b.body && b.body.RESPONSE));
    if (im && im.UNIQUE_QUERY_ID) return fromIndiaMart(im);
    return fromGeneric(b, str(req.query.source, 60) || WEBHOOK_SOURCE);
  });
  rec.webhook_seen_at = nowIso();
  const counts = ingestMany(rec, items, 'webhook');
  const w = prov(rec, 'webhook');
  w.received = (Number(w.received) || 0) + items.length;
  w.imported = (Number(w.imported) || 0) + counts.created;
  save(rec);
  return res.status(200).json({ success: true, ...counts });
};

/** IndiaMART Push API: one enquiry per POST. Always answer 200 quickly (IndiaMART stops pushing after 48 h of failures). */
const receiveIndiaMartPush = async (req, res) => {
  const rec = recordByKey(req.params.key);
  if (!rec) return res.status(404).json({ CODE: 404, STATUS: 'FAILURE' });
  if (tooMany(rec.webhook_key)) return res.status(429).json({ CODE: 429, STATUS: 'FAILURE' });
  const b = req.body || {};
  const raw = b.RESPONSE || (b.body && b.body.RESPONSE) || (b.UNIQUE_QUERY_ID ? b : null);
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const p = prov(rec, 'indiamart');
  p.push_seen_at = nowIso();
  if (list.length) ingestMany(rec, list.slice(0, 50).map(fromIndiaMart), 'indiamart'); else save(rec);
  return res.status(200).json({ CODE: 200, STATUS: 'SUCCESS' });
};

/* ------------------------------------------------------------------ */
/* Owner screens                                                       */
/* ------------------------------------------------------------------ */

const requireOwner = (req, res, next) => {
  if (!isOwnerUser(req.user) && !isSuperAdmin(req.user)) {
    return res.status(403).json({ success: false, code: 'OWNER_ONLY', message: 'Only the company owner can set up lead sources.' });
  }
  return next();
};

const view = (rec) => {
  const p = (n) => rec.providers[n] || {};
  const pulled = (n) => ({
    enabled: Boolean(p(n).enabled),
    connected: Boolean(p(n).key_enc),
    mode: p(n).mode || 'pull',
    imported: Number(p(n).imported) || 0,
    merged: Number(p(n).merged) || 0,
    last_pull_at: p(n).last_pull_at || null,
    last_ok_at: p(n).last_ok_at || null,
    last_lead_at: p(n).last_lead_at || null,
    last_error: p(n).last_error || '',
    paused_reason: p(n).paused_reason || '',
    next_pull_at: p(n).next_pull_ms ? new Date(Number(p(n).next_pull_ms)).toISOString() : null,
  });
  const staff = activeStaff(rec.owner_id).map((s) => ({ id: s.id, name: s.name || s.full_name || s.email }));
  const owner = ownerUser(rec.owner_id);
  return {
    webhook_url: inboundUrl(rec),
    webhook: { received: Number(p('webhook').received) || 0, imported: Number(p('webhook').imported) || 0, last_seen_at: rec.webhook_seen_at || null },
    indiamart: { ...pulled('indiamart'), push_url: indiamartPushUrl(rec), push_seen_at: p('indiamart').push_seen_at || null },
    tradeindia: { ...pulled('tradeindia'), userid: p('tradeindia').userid || '', profile_id: p('tradeindia').profile_id || '' },
    assign: { mode: (rec.assign && rec.assign.mode) || 'owner', user_id: (rec.assign && rec.assign.user_id) || '' },
    team: [{ id: rec.owner_id, name: owner ? `${owner.name || 'Owner'} (you)` : 'Owner (you)' }, ...staff],
    log: (rec.log || []).slice(0, 25),
  };
};

const ownerIdOfReq = (req) => (isSuperAdmin(req.user) && req.query.owner ? String(req.query.owner) : req.user.id);

const getStatus = async (req, res) => ApiResponse.success(res, view(ensureRecord(ownerIdOfReq(req))));

/** Save a portal's keys and switch it on (or off). */
const saveProvider = async (req, res) => {
  const name = req.params.provider;
  if (!PROVIDERS[name]) return ApiResponse.error(res, 'Unknown lead source', 404);
  const rec = ensureRecord(ownerIdOfReq(req));
  const p = prov(rec, name);
  const b = req.body || {};
  if (name === 'indiamart') {
    const key = str(b.key, 200);
    if (key) {
      if (!/^[A-Za-z0-9+/=_\-.]{16,200}$/.test(key)) return ApiResponse.error(res, 'That does not look like an IndiaMART CRM key. Copy it again from IndiaMART Lead Manager → Import/Export Leads → Pull API.', 400);
      p.key_enc = mailer.encryptSecret(key);
      p.cursor_ms = null; // first pull: the last 24 hours
    }
    if (b.mode === 'push' || b.mode === 'pull') p.mode = b.mode;
  }
  if (name === 'tradeindia') {
    // The seller may paste TradeIndia's whole API link; read the three values from it
    let userid = str(b.userid, 60);
    let profileId = str(b.profile_id, 60);
    let key = str(b.key, 200);
    const link = str(b.link, 600);
    if (link) {
      try {
        const u = new URL(link);
        userid = userid || str(u.searchParams.get('userid'), 60);
        profileId = profileId || str(u.searchParams.get('profile_id'), 60);
        key = key || str(u.searchParams.get('key'), 200);
      } catch { return ApiResponse.error(res, 'That link could not be read. Paste the full API link from TradeIndia, or fill the three boxes.', 400); }
    }
    if (userid) p.userid = userid;
    if (profileId) p.profile_id = profileId;
    if (key) { p.key_enc = mailer.encryptSecret(key); p.cursor_ms = null; }
  }
  if (typeof b.enabled === 'boolean') p.enabled = b.enabled;
  const usable = name === 'indiamart' ? (p.mode === 'push' || Boolean(p.key_enc)) : Boolean(p.userid && p.profile_id && p.key_enc);
  if (p.enabled && !usable) return ApiResponse.error(res, name === 'indiamart' ? 'Paste your IndiaMART CRM key first.' : 'Fill User ID, Profile ID and Key first.', 400);
  if (p.enabled) { p.paused_reason = ''; p.last_error = ''; p.next_pull_ms = Date.now(); }
  save(rec);
  return ApiResponse.success(res, view(rec), p.enabled ? `${PROVIDERS[name].label} connected` : `${PROVIDERS[name].label} saved`);
};

/** "Fetch now" button (also checks the key). IndiaMART allows one call per 5 minutes. */
const testProvider = async (req, res) => {
  const name = req.params.provider;
  if (!PULLERS[name]) return ApiResponse.error(res, 'Unknown lead source', 404);
  const rec = ensureRecord(ownerIdOfReq(req));
  const p = prov(rec, name);
  if (name === 'indiamart' && p.last_pull_at && Date.now() - new Date(p.last_pull_at).getTime() < 5 * 60000) {
    const mins = Math.ceil((5 * 60000 - (Date.now() - new Date(p.last_pull_at).getTime())) / 60000);
    return ApiResponse.error(res, `IndiaMART allows one check every 5 minutes. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, 429);
  }
  const wasEnabled = p.enabled;
  const r = await pullNow(rec, name);
  if (r.busy) return ApiResponse.error(res, 'Already checking, please wait a moment.', 409);
  if (!r.ok) {
    if (wasEnabled && r.paused) p.enabled = false;
    save(rec);
    return ApiResponse.error(res, r.error, 400);
  }
  return ApiResponse.success(res, { result: r, status: view(rec) }, r.found ? `Found ${r.found} enquiries: ${r.created} new lead${r.created === 1 ? '' : 's'}, ${r.merged} added to existing leads` : 'Connected. No new enquiries right now.');
};

const disconnectProvider = async (req, res) => {
  const name = req.params.provider;
  if (!PROVIDERS[name]) return ApiResponse.error(res, 'Unknown lead source', 404);
  const rec = ensureRecord(ownerIdOfReq(req));
  const p = prov(rec, name);
  Object.assign(p, { enabled: false, key_enc: '', userid: '', profile_id: '', cursor_ms: null, last_error: '', paused_reason: '' });
  save(rec);
  return ApiResponse.success(res, view(rec), `${PROVIDERS[name].label} disconnected`);
};

const saveAssign = async (req, res) => {
  const rec = ensureRecord(ownerIdOfReq(req));
  const mode = ['owner', 'user', 'round_robin'].includes(req.body && req.body.mode) ? req.body.mode : 'owner';
  const userId = str(req.body && req.body.user_id, 80);
  if (mode === 'user' && userId !== rec.owner_id && !activeStaff(rec.owner_id).some((s) => s.id === userId)) {
    return ApiResponse.error(res, 'Pick a member of your team', 400);
  }
  rec.assign = { mode, user_id: mode === 'user' ? userId : '', rr: (rec.assign && rec.assign.rr) || 0 };
  save(rec);
  return ApiResponse.success(res, view(rec), 'Saved');
};

const rotateWebhook = async (req, res) => {
  const rec = ensureRecord(ownerIdOfReq(req));
  rec.webhook_key = crypto.randomBytes(18).toString('base64url');
  rec.webhook_seen_at = null;
  save(rec);
  return ApiResponse.success(res, view(rec), 'New links created. Update them in every tool that used the old ones.');
};

/** Send one sample lead through the webhook path, so the owner sees it work. */
const sendTestLead = async (req, res) => {
  const rec = ensureRecord(ownerIdOfReq(req));
  const n = Math.floor(1000 + Math.random() * 9000);
  const counts = ingestMany(rec, [{
    source: 'Test lead',
    external_id: `test-${Date.now()}`,
    name: 'Sample Buyer',
    company: `Sample Imports ${n} (test)`,
    phone: '',
    email: `sample.buyer.${n}@example.com`,
    country: 'India',
    product: 'Sample product',
    message: 'This is a test lead from Lead Sources. You can delete it.',
  }], 'webhook');
  return ApiResponse.success(res, { result: counts, status: view(rec) }, counts.created ? 'Test lead added. Open Leads to see it.' : 'Test lead could not be added');
};

/** Leads and won deals per source, for a period (default: last 90 days). */
const report = async (req, res) => {
  const owner = ownerIdOfReq(req);
  const days = Math.min(730, Math.max(1, Number(req.query.days) || 90));
  const since = Date.now() - days * 24 * 3600 * 1000;
  const rows = new Map();
  companyLeads(owner).forEach((l) => {
    const t = new Date(l.created_at || 0).getTime();
    if (!(t >= since)) return;
    const s = str(l.source, 60) || 'Direct';
    const r = rows.get(s) || { source: s, leads: 0, won: 0, lost: 0, open: 0, won_value: 0, auto: 0 };
    r.leads += 1;
    if (l.auto_source) r.auto += 1;
    const stage = l.stage || l.status;
    if (stage === 'Closed Won') { r.won += 1; r.won_value += Number(l.value) || 0; } else if (stage === 'Closed Lost') r.lost += 1; else r.open += 1;
    rows.set(s, r);
  });
  const list = [...rows.values()].map((r) => ({ ...r, conversion: r.leads ? Math.round((r.won / r.leads) * 1000) / 10 : 0 })).sort((a, b) => b.leads - a.leads);
  return ApiResponse.success(res, { days, rows: list, total: list.reduce((a, r) => a + r.leads, 0) });
};

module.exports = {
  requireOwner,
  getStatus,
  saveProvider,
  testProvider,
  disconnectProvider,
  saveAssign,
  rotateWebhook,
  sendTestLead,
  report,
  receiveWebhook,
  receiveIndiaMartPush,
  startLeadSourcesPoller,
  // for tests
  _internal: { ingest, ingestMany, fromIndiaMart, fromTradeIndia, fromGeneric, imTime, ensureRecord, tick, pullNow },
};
