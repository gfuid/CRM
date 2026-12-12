/**
 * WhatsApp marketing (premium, per company), on the official WhatsApp Business Cloud API (Meta).
 *
 * - Setup: the owner connects the company's own WhatsApp Business number (Phone number ID, WABA ID, access token).
 * - Templates: created here, approved by Meta; may have a picture, variables {{1}}, buttons.
 * - Broadcasts: a template to leads picked by tag / all / pasted numbers; per-number delivery log and an estimated cost.
 * - Webhook: Meta tells us sent / delivered / read / failed and sends the buyers' replies (chat inbox).
 * - Automation: welcome message, keyword auto-replies, and STOP = opt out.
 */
const crypto = require('crypto');
const ApiResponse = require('../utils/apiResponse');
const config = require('../config/env');
const { dataStore, generateId, dbSync } = require('../repositories/dataStore');
const { isSuperAdmin, isOwnerUser } = require('../utils/access');
const { isLeadInUserScope } = require('../utils/tenantScope');
const { ownerOf } = require('../utils/usage');
const mailer = require('../services/mailer.service');
const graph = require('../services/whatsappGraph.service');

const DAY = 24 * 3600 * 1000;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const digits = (v) => String(v || '').replace(/[^0-9]/g, '');
const nowIso = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

const all = () => dataStore.waRecords || (dataStore.waRecords = []);
const recs = (owner, kind) => all().filter((r) => r.owner_id === owner && r.kind === kind);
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
const settingsOf = (owner) => all().find((r) => r.kind === 'settings' && r.owner_id === owner) || null;

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

const featureOn = (user) => {
  if (isSuperAdmin(user)) return true;
  const rec = dataStore.users.find((u) => u.id === user.id) || user;
  return Boolean(rec.features && rec.features.whatsapp_marketing);
};

const requireFeature = (req, res, next) => {
  if (!isOwnerUser(req.user)) return res.status(403).json({ success: false, code: 'OWNER_ONLY', message: 'Only the company owner can use WhatsApp Marketing.' });
  if (!featureOn(req.user)) return res.status(403).json({ success: false, code: 'FEATURE_DISABLED', message: 'WhatsApp Marketing is a premium feature. Ask the platform admin to switch it on for your company.' });
  req.wa = { owner: req.user.id, isOwner: true, me: req.user };
  return next();
};

/** Staff the owner gave "WhatsApp chats" (permissions.whatsapp_inbox) answer buyers in the shared inbox. */
const staffInbox = (user) => {
  const fresh = dataStore.users.find((u) => u.id === user.id) || user;
  return Boolean(fresh.permissions && fresh.permissions.whatsapp_inbox === true && fresh.is_active !== false);
};
const companyOwner = (user) => (isOwnerUser(user) ? (dataStore.users.find((u) => u.id === user.id) || user) : ownerOf(user));
/** The chat inbox: the owner, or staff with WhatsApp chats access (the company must have the feature). */
const requireInbox = (req, res, next) => {
  if (isOwnerUser(req.user)) return requireFeature(req, res, next);
  const owner = companyOwner(req.user);
  if (!owner || !featureOn(owner)) return res.status(403).json({ success: false, code: 'FEATURE_DISABLED', message: 'WhatsApp Marketing is not switched on for your company.' });
  if (!staffInbox(req.user)) return res.status(403).json({ success: false, code: 'NO_PERMISSION', message: 'Your company owner has not given you access to WhatsApp chats.' });
  req.wa = { owner: owner.id, isOwner: false, me: req.user };
  return next();
};

const token = (s) => (s && s.token_enc ? mailer.decryptSecret(s.token_enc) : '');
const ready = (s) => Boolean(s && s.phone_number_id && s.waba_id && s.token_enc && s.connected_at);

/* ------------------------------------------------------------------ */
/* Cost (an estimate from the company's own rate table)                */
/* ------------------------------------------------------------------ */

// Starting values only: Meta's prices change and differ by country; the owner edits them in Setup.
const DEFAULT_RATES = {
  currency: 'USD',
  default: { marketing: 0.05, utility: 0.01 },
  countries: [{ prefix: '91', name: 'India', marketing: 0.0107, utility: 0.0014 }],
};
const ratesOf = (s) => (s && s.rates && s.rates.default ? s.rates : DEFAULT_RATES);
const costFor = (rates, to, category = 'marketing') => {
  const d = digits(to);
  const row = [...(rates.countries || [])].sort((a, b) => String(b.prefix).length - String(a.prefix).length).find((c) => c.prefix && d.startsWith(String(c.prefix)));
  const pick = row || rates.default || DEFAULT_RATES.default;
  const v = Number(pick[String(category).toLowerCase() === 'utility' ? 'utility' : 'marketing']);
  return Number.isFinite(v) ? v : 0;
};

// Meta's limit of new conversations a number may start in 24 hours
const TIER_LIMITS = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_10K: 10000, TIER_100K: 100000, TIER_UNLIMITED: Infinity };
const tierLimit = (s) => TIER_LIMITS[(s && s.tier) || 'TIER_250'] || 250;

/* ------------------------------------------------------------------ */
/* Settings / connection                                               */
/* ------------------------------------------------------------------ */

const webhookUrl = (s) => `${config.apiPublicUrl}/api/v1/whatsapp/webhook/${s.webhook_key}`;
const mask = (s) => (s ? {
  phone_number_id: s.phone_number_id || '',
  waba_id: s.waba_id || '',
  app_id: s.app_id || '',
  has_token: Boolean(s.token_enc),
  has_app_secret: Boolean(s.app_secret_enc),
  via: s.via || 'manual', // 'embedded' = connected with the one-click "Connect with Facebook"
  has_pin: Boolean(s.pin_enc),
  webhook_auto: Boolean(s.webhook_auto),
  display_phone: s.display_phone || '',
  verified_name: s.verified_name || '',
  quality: s.quality || '',
  tier: s.tier || '',
  tier_limit: Number.isFinite(tierLimit(s)) ? tierLimit(s) : null,
  connected_at: s.connected_at || null,
  webhook_url: webhookUrl(s),
  verify_token: s.verify_token,
  webhook_seen_at: s.webhook_seen_at || null,
  rates: ratesOf(s),
  opt_out_keywords: s.opt_out_keywords || ['STOP', 'UNSUBSCRIBE'],
} : null);

const ensureSettings = (owner) => {
  let s = settingsOf(owner);
  if (!s) {
    s = save({
      id: generateId('was'),
      kind: 'settings',
      owner_id: owner,
      webhook_key: crypto.randomBytes(18).toString('base64url'),
      verify_token: crypto.randomBytes(12).toString('hex'),
      created_at: nowIso(),
    });
  }
  return s;
};

const getStatus = async (req, res) => {
  const owner = isOwnerUser(req.user);
  const co = owner ? null : companyOwner(req.user);
  const inbox = !owner && Boolean(co) && featureOn(co) && staffInbox(req.user);
  const s = owner ? settingsOf(req.user.id) : inbox ? settingsOf(co.id) : null;
  return ApiResponse.success(res, {
    is_owner: owner,
    enabled: owner && featureOn(req.user),
    inbox_only: inbox, // staff with WhatsApp chats access: only the Chats tab
    connected: ready(s),
    display_phone: s ? s.display_phone || '' : '',
  });
};

const getSettings = async (req, res) => ApiResponse.success(res, mask(ensureSettings(req.user.id)));

const saveSettings = async (req, res) => {
  const b = req.body || {};
  const s = ensureSettings(req.user.id);
  const phoneId = str(b.phone_number_id, 40).replace(/\D/g, '') || s.phone_number_id;
  const wabaId = str(b.waba_id, 40).replace(/\D/g, '') || s.waba_id;
  const newToken = str(b.access_token, 1000).replace(/\s+/g, '');
  const tk = newToken || token(s);
  if (!phoneId || !wabaId || !tk) return ApiResponse.error(res, 'Phone number ID, WhatsApp Business Account ID and the access token are all needed.', 400);
  let info;
  try {
    info = await graph.getPhoneNumber(phoneId, tk);
  } catch (err) {
    return ApiResponse.error(res, `WhatsApp did not accept these details: ${err.message}`, 400);
  }
  Object.assign(s, {
    phone_number_id: phoneId,
    waba_id: wabaId,
    app_id: b.app_id !== undefined ? str(String(b.app_id), 40).replace(/\D/g, '') : s.app_id || '',
    token_enc: newToken ? mailer.encryptSecret(newToken) : s.token_enc,
    app_secret_enc: b.app_secret ? mailer.encryptSecret(str(b.app_secret, 200)) : s.app_secret_enc || '',
    display_phone: info.display_phone_number || '',
    verified_name: info.verified_name || '',
    quality: info.quality_rating || '',
    tier: info.messaging_limit_tier || s.tier || 'TIER_250',
    connected_at: nowIso(),
    updated_at: nowIso(),
  });
  save(s);
  return ApiResponse.success(res, mask(s), `Connected to ${s.display_phone || 'your WhatsApp number'}`);
};

/* ---- One-click setup: "Connect with Facebook" (Meta Embedded Signup) ----
 * Works once the platform's Meta app is a WhatsApp Tech Provider. Render env:
 *   WA_APP_ID (or META_APP_ID), WA_APP_SECRET (or META_APP_SECRET), WA_ES_CONFIG_ID (Facebook Login for Business configuration).
 * Without all three the button is hidden and companies connect by hand as before. */
const embedded = () => {
  const appId = String(process.env.WA_APP_ID || process.env.META_APP_ID || '').trim();
  const secret = String(process.env.WA_APP_SECRET || process.env.META_APP_SECRET || '').trim();
  const configId = String(process.env.WA_ES_CONFIG_ID || '').trim();
  return { appId, secret, configId, on: Boolean(appId && secret && configId) };
};

/** GET /embedded: what the browser needs to open Facebook's sign-up window (never the secret). */
const getEmbedded = async (req, res) => {
  const e = embedded();
  return ApiResponse.success(res, {
    available: e.on,
    app_id: e.on ? e.appId : '',
    config_id: e.on ? e.configId : '',
    graph_version: (graph.graphBase().match(/v\d+\.\d+/) || ['v21.0'])[0],
  });
};

/** POST /embedded/finish { code, waba_id, phone_number_id, pin? }: finish the one-click setup. */
const finishEmbedded = async (req, res) => {
  const e = embedded();
  if (!e.on) return ApiResponse.error(res, 'One-click setup is not switched on yet. Connect by hand below.', 400);
  const b = req.body || {};
  const code = str(b.code, 2000);
  const phoneId = digits(b.phone_number_id).slice(0, 40);
  const wabaId = digits(b.waba_id).slice(0, 40);
  if (!code || !phoneId || !wabaId) return ApiResponse.error(res, 'Facebook did not send the account details. Finish every step in the Facebook window and try again.', 400);
  let tk;
  try {
    tk = (await graph.exchangeCode(e.appId, e.secret, code)).access_token;
    if (!tk) throw new Error('no token');
  } catch (err) {
    return ApiResponse.error(res, `Facebook did not accept the sign-in: ${err.message}. Please try again.`, 400);
  }
  const s = ensureSettings(req.user.id);
  const notes = [];
  // A new number must be registered for the Cloud API; one already registered answers with an error we only note
  const pin = /^\d{6}$/.test(String(b.pin || '')) ? String(b.pin) : String(crypto.randomInt(100000, 1000000));
  let registered = false;
  try { await graph.registerPhone(phoneId, tk, pin); registered = true; } catch (err) { notes.push(`Number: ${err.message}`); }
  let info;
  try {
    info = await graph.getPhoneNumber(phoneId, tk);
  } catch (err) {
    return ApiResponse.error(res, `WhatsApp did not accept this number: ${err.message}`, 400);
  }
  // Ticks and replies for this account go straight to this company's webhook link
  let hooked = false;
  try { await graph.subscribeApp(wabaId, tk, webhookUrl(s), s.verify_token); hooked = true; } catch (err) { notes.push(`Webhook: ${err.message}`); }
  Object.assign(s, {
    via: 'embedded',
    phone_number_id: phoneId,
    waba_id: wabaId,
    app_id: e.appId,
    token_enc: mailer.encryptSecret(tk),
    app_secret_enc: '', // updates are signed with the platform app's secret (see receiveWebhook)
    pin_enc: registered ? mailer.encryptSecret(pin) : s.pin_enc || '',
    webhook_auto: hooked,
    display_phone: info.display_phone_number || '',
    verified_name: info.verified_name || '',
    quality: info.quality_rating || '',
    tier: info.messaging_limit_tier || s.tier || 'TIER_250',
    connected_at: nowIso(),
    updated_at: nowIso(),
  });
  save(s);
  const msg = `Connected to ${s.display_phone || 'your WhatsApp number'}.${hooked ? ' Delivery ticks and replies are set up too.' : ''}${notes.length ? ` Note: ${notes.join(' ')}` : ''}`;
  return ApiResponse.success(res, { ...mask(s), pin: registered && !b.pin ? pin : undefined, notes }, msg);
};

const saveRates = async (req, res) => {
  const b = req.body || {};
  const s = ensureSettings(req.user.id);
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.min(x, 10) : 0; };
  s.rates = {
    currency: str(b.currency, 6).toUpperCase() || 'USD',
    default: { marketing: n(b.default && b.default.marketing), utility: n(b.default && b.default.utility) },
    countries: (Array.isArray(b.countries) ? b.countries : []).slice(0, 100)
      .map((c) => ({ prefix: digits(c.prefix).slice(0, 5), name: str(c.name, 40), marketing: n(c.marketing), utility: n(c.utility) }))
      .filter((c) => c.prefix),
  };
  if (Array.isArray(b.opt_out_keywords)) s.opt_out_keywords = b.opt_out_keywords.map((k) => str(String(k), 30).toUpperCase()).filter(Boolean).slice(0, 10);
  s.updated_at = nowIso();
  save(s);
  return ApiResponse.success(res, mask(s), 'Saved');
};

const disconnect = async (req, res) => {
  const s = settingsOf(req.user.id);
  if (s) {
    Object.assign(s, { token_enc: '', app_secret_enc: '', connected_at: null, via: s.via, webhook_auto: false, updated_at: nowIso() });
    save(s);
  }
  return ApiResponse.success(res, mask(s), 'WhatsApp number disconnected');
};

/* ------------------------------------------------------------------ */
/* Pictures for templates (public link, so WhatsApp can fetch them)    */
/* ------------------------------------------------------------------ */

const MAX_MEDIA = 1024 * 1024;
const uploadMedia = async (req, res) => {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body && req.body.data_url) || ''));
  if (!m) return ApiResponse.error(res, 'Only JPG or PNG pictures can be used', 400);
  const buf = Buffer.from(m[2], 'base64');
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  if (!isJpg && !isPng) return ApiResponse.error(res, 'The file is not a real JPG or PNG picture', 400);
  if (buf.length > MAX_MEDIA) return ApiResponse.error(res, 'The picture is larger than 1 MB. Please use a smaller one.', 413);
  const rec = save({ id: `wam_${crypto.randomBytes(12).toString('hex')}`, kind: 'media', owner_id: req.user.id, mime: isPng ? 'image/png' : 'image/jpeg', size: buf.length, data: buf.toString('base64'), created_at: nowIso() });
  return ApiResponse.success(res, { id: rec.id, url: `${config.apiPublicUrl}/api/v1/whatsapp/media/${rec.id}` }, 'Picture uploaded', 201);
};

const getMedia = async (req, res) => {
  const rec = all().find((r) => r.kind === 'media' && r.id === req.params.id);
  if (!rec) return res.status(404).end();
  res.set({ 'Content-Type': rec.mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
  return res.end(Buffer.from(rec.data, 'base64'));
};

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

const varCount = (text) => {
  const nums = [...String(text || '').matchAll(/\{\{(\d+)\}\}/g)].map((x) => Number(x[1]));
  return nums.length ? Math.max(...nums) : 0;
};

/** The form of the CRM -> Meta's "components" list. */
const buildComponents = (t, headerHandle) => {
  const comps = [];
  if (t.header_type === 'text' && t.header_text) comps.push({ type: 'HEADER', format: 'TEXT', text: t.header_text });
  if (t.header_type === 'image') comps.push({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [headerHandle] } });
  const n = varCount(t.body);
  comps.push({ type: 'BODY', text: t.body, ...(n ? { example: { body_text: [Array.from({ length: n }, (_, i) => (t.body_examples || [])[i] || `sample ${i + 1}`)] } } : {}) });
  if (t.footer) comps.push({ type: 'FOOTER', text: t.footer });
  const buttons = (t.buttons || []).map((b) => (b.type === 'URL' ? { type: 'URL', text: b.text, url: b.url } : b.type === 'PHONE_NUMBER' ? { type: 'PHONE_NUMBER', text: b.text, phone_number: b.phone } : { type: 'QUICK_REPLY', text: b.text }));
  if (buttons.length) comps.push({ type: 'BUTTONS', buttons });
  return comps;
};

/** Meta's template -> what the CRM shows. */
const fromMeta = (owner, m, existing = {}) => {
  const c = m.components || [];
  const header = c.find((x) => x.type === 'HEADER');
  const body = c.find((x) => x.type === 'BODY');
  const footer = c.find((x) => x.type === 'FOOTER');
  const btns = (c.find((x) => x.type === 'BUTTONS') || {}).buttons || [];
  return {
    ...existing,
    id: existing.id || generateId('wat'),
    kind: 'template',
    owner_id: owner,
    meta_id: m.id || existing.meta_id || '',
    name: m.name,
    language: m.language,
    category: String(m.category || existing.category || 'MARKETING').toUpperCase(),
    status: String(m.status || existing.status || 'PENDING').toUpperCase(),
    rejected_reason: m.rejected_reason && m.rejected_reason !== 'NONE' ? m.rejected_reason : '',
    header_type: header ? (header.format === 'IMAGE' ? 'image' : header.format === 'TEXT' ? 'text' : 'none') : 'none',
    header_text: header && header.format === 'TEXT' ? header.text : '',
    header_media_id: existing.header_media_id || '',
    body: body ? body.text : existing.body || '',
    footer: footer ? footer.text : '',
    buttons: btns.map((b) => ({ type: b.type, text: b.text, url: b.url || '', phone: b.phone_number || '' })),
    variables: varCount(body ? body.text : ''),
    updated_at: nowIso(),
    created_at: existing.created_at || nowIso(),
  };
};

const listTemplates = async (req, res) => {
  const list = recs(req.wa.owner, 'template').sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  // Staff in the inbox only need the approved ones to send
  return ApiResponse.success(res, req.wa.isOwner ? list : list.filter((t) => t.status === 'APPROVED'));
};

/** PUT /templates/:id/picture { media_id }: the picture to send with a picture-title template (e.g. one synced from Meta). */
const setTemplatePicture = async (req, res) => {
  const t = recs(req.user.id, 'template').find((x) => x.id === req.params.id);
  if (!t) return ApiResponse.error(res, 'Template not found', 404);
  if (t.header_type !== 'image') return ApiResponse.error(res, 'This template has no picture title', 400);
  const media = recs(req.user.id, 'media').find((m) => m.id === str(req.body && req.body.media_id, 60));
  if (!media) return ApiResponse.error(res, 'Upload the picture first', 400);
  t.header_media_id = media.id;
  t.updated_at = nowIso();
  save(t);
  return ApiResponse.success(res, t, 'Picture saved. Broadcasts with this template now send it.');
};
const needsPicture = (tpl) => tpl && tpl.header_type === 'image' && !tpl.header_media_id;
const PICTURE_MSG = (tpl) => `The template "${tpl.name}" has a picture title. Add the picture in Templates first (WhatsApp needs it with every message).`;

const syncTemplates = async (req, res) => {
  const s = settingsOf(req.user.id);
  if (!ready(s)) return ApiResponse.error(res, 'Connect your WhatsApp number first', 400);
  let data;
  try { data = await graph.listTemplates(s.waba_id, token(s)); } catch (err) { return ApiResponse.error(res, err.message, 400); }
  const mine = recs(req.user.id, 'template');
  const seen = new Set();
  for (const m of data.data || []) {
    const existing = mine.find((t) => (m.id && t.meta_id === m.id) || (t.name === m.name && t.language === m.language));
    const rec = save(fromMeta(req.user.id, m, existing || {}));
    seen.add(rec.id);
  }
  // Templates deleted in Meta's manager are removed here too
  mine.filter((t) => t.meta_id && !seen.has(t.id)).forEach((t) => remove(t.id));
  return ApiResponse.success(res, recs(req.user.id, 'template'), `${seen.size} templates from WhatsApp`);
};

const NAME_RE = /^[a-z0-9_]{1,512}$/;
const createTemplate = async (req, res) => {
  const s = settingsOf(req.user.id);
  if (!ready(s)) return ApiResponse.error(res, 'Connect your WhatsApp number first', 400);
  const b = req.body || {};
  const name = str(b.name, 512).toLowerCase().replace(/\s+/g, '_');
  if (!NAME_RE.test(name)) return ApiResponse.error(res, 'Template name: small letters, numbers and _ only (e.g. turmeric_offer)', 400);
  const body = str(b.body, 1024);
  if (!body) return ApiResponse.error(res, 'Write the message text', 400);
  const category = ['MARKETING', 'UTILITY'].includes(String(b.category).toUpperCase()) ? String(b.category).toUpperCase() : 'MARKETING';
  const t = {
    name,
    language: str(b.language, 10) || 'en',
    category,
    header_type: ['text', 'image'].includes(b.header_type) ? b.header_type : 'none',
    header_text: str(b.header_text, 60),
    header_media_id: str(b.header_media_id, 60),
    body,
    body_examples: (Array.isArray(b.body_examples) ? b.body_examples : []).map((x) => str(String(x), 100)),
    footer: str(b.footer, 60),
    buttons: (Array.isArray(b.buttons) ? b.buttons : []).slice(0, 3)
      .map((x) => ({ type: ['URL', 'PHONE_NUMBER'].includes(x.type) ? x.type : 'QUICK_REPLY', text: str(x.text, 25), url: str(x.url, 2000), phone: str(x.phone, 20) }))
      .filter((x) => x.text),
  };
  if (t.header_type === 'text' && !t.header_text) return ApiResponse.error(res, 'Write the title (header) text, or choose no title', 400);
  let handle = '';
  if (t.header_type === 'image') {
    const media = recs(req.user.id, 'media').find((m) => m.id === t.header_media_id);
    if (!media) return ApiResponse.error(res, 'Upload the picture for the template first', 400);
    if (!s.app_id) return ApiResponse.error(res, 'A template with a picture needs your Meta App ID (add it in Setup)', 400);
    try { handle = await graph.uploadHeaderSample(s.app_id, token(s), Buffer.from(media.data, 'base64'), media.mime); } catch (err) { return ApiResponse.error(res, `Picture upload to WhatsApp failed: ${err.message}`, 400); }
  }
  let made;
  try {
    made = await graph.createTemplate(s.waba_id, token(s), { name, language: t.language, category, components: buildComponents(t, handle) });
  } catch (err) {
    return ApiResponse.error(res, `WhatsApp refused the template: ${err.message}`, 400);
  }
  const rec = save({
    id: generateId('wat'), kind: 'template', owner_id: req.user.id, meta_id: made.id || '',
    ...t, status: String(made.status || 'PENDING').toUpperCase(), rejected_reason: '', variables: varCount(body),
    created_at: nowIso(), updated_at: nowIso(),
  });
  return ApiResponse.success(res, rec, 'Template sent to WhatsApp for approval (usually a few minutes)', 201);
};

const deleteTemplate = async (req, res) => {
  const t = recs(req.user.id, 'template').find((x) => x.id === req.params.id);
  if (!t) return ApiResponse.error(res, 'Template not found', 404);
  const s = settingsOf(req.user.id);
  if (ready(s) && t.meta_id) {
    try { await graph.deleteTemplate(s.waba_id, token(s), t.name); } catch (err) { if (err.status !== 404) return ApiResponse.error(res, err.message, 400); }
  }
  remove(t.id);
  return ApiResponse.success(res, { id: t.id }, 'Template deleted');
};

/* ------------------------------------------------------------------ */
/* Audience                                                            */
/* ------------------------------------------------------------------ */

const ownerLeads = (user) => dataStore.leads.filter((l) => isLeadInUserScope(l, user));
// Country names may carry a flag emoji ("🇦🇪 UAE"); keep only the name
const cleanCountry = (v) => String(v || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').trim();
const leadStage = (l) => String(l.stage || l.status || '').trim();
const leadPriority = (l) => (/^Priority [1-4]$/.test(String(l.priority || '')) ? l.priority : '');
const listOf = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
const MAX_ROWS = 10000;
const leadNumber = (l) => digits(l.whatsapp || (Array.isArray(l.contacts) && l.contacts[0] && l.contacts[0].phone) || l.phone);
const optedOut = (owner) => new Set(recs(owner, 'contact').filter((c) => c.opted_out).map((c) => c.wa_id));

const buildAudience = (user, audience = {}) => {
  const mode = ['tags', 'custom', 'filter', 'csv'].includes(audience.mode) ? audience.mode : 'all';
  const out = optedOut(user.id);
  let picked = [];
  if (mode === 'csv') {
    // Rows from an uploaded CSV / Excel sheet: number + optional name, company, country, product (fill the variables)
    picked = (Array.isArray(audience.rows) ? audience.rows : []).slice(0, MAX_ROWS).map((r) => ({
      to: digits(r && r.number), name: str(String((r && r.name) || ''), 100), company: str(String((r && r.company) || ''), 120),
      country: cleanCountry(str(String((r && r.country) || ''), 60)), product: str(String((r && r.product) || ''), 120), lead_id: null,
    }));
  } else if (mode === 'custom') {
    const raw = Array.isArray(audience.numbers) ? audience.numbers : String(audience.numbers || '').split(/[,;\n\r\t]+/); // spaces inside a number are fine
    picked = raw.slice(0, MAX_ROWS).map((n) => ({ to: digits(n), name: '', company: '', country: '', product: '', lead_id: null }));
  } else {
    const wanted = listOf(audience.tags).map((t) => t.toLowerCase());
    // "filter": every chosen group must match (a lead in any of the picked countries AND any of the picked stages …)
    const f = audience.filters || {};
    const countries = listOf(f.countries).map((x) => x.toLowerCase());
    const stages = listOf(f.stages).map((x) => x.toLowerCase());
    const priorities = listOf(f.priorities);
    const fTags = listOf(f.tags).map((x) => x.toLowerCase());
    const match = (l) => {
      if (mode === 'all') return true;
      if (mode === 'tags') return Array.isArray(l.tags) && l.tags.some((t) => wanted.includes(String(t).toLowerCase()));
      if (countries.length && !countries.includes(cleanCountry(l.country).toLowerCase())) return false;
      if (stages.length && !stages.includes(leadStage(l).toLowerCase())) return false;
      if (priorities.length && !priorities.includes(leadPriority(l) || 'none')) return false;
      if (fTags.length && !(Array.isArray(l.tags) && l.tags.some((t) => fTags.includes(String(t).toLowerCase())))) return false;
      return countries.length + stages.length + priorities.length + fTags.length > 0;
    };
    picked = ownerLeads(user)
      .filter(match)
      .map((l) => ({
        to: leadNumber(l),
        name: l.contact_person || (l.contacts && l.contacts[0] && l.contacts[0].name) || '',
        company: l.company_name || l.name || '',
        country: cleanCountry(l.country),
        product: l.product || (Array.isArray(l.products) ? l.products.join(', ') : ''),
        lead_id: l.id,
      }));
  }
  const seen = new Set();
  const recipients = [];
  let skipped = 0;
  for (const r of picked) {
    if (r.to.length < 8 || r.to.length > 15 || seen.has(r.to) || out.has(r.to)) { skipped += 1; continue; }
    seen.add(r.to);
    recipients.push({ ...r, status: 'pending', error: '', wamid: '' });
  }
  return { mode, tags: audience.tags || [], filters: mode === 'filter' ? audience.filters || {} : undefined, recipients, skipped };
};

/** GET /audience/options: countries, stages and priorities on the company's leads, with how many can get WhatsApp. */
const audienceOptions = async (req, res) => {
  const out = optedOut(req.user.id);
  const groups = { countries: new Map(), stages: new Map(), priorities: new Map() };
  const add = (map, key) => { if (!key) return; const k = key.toLowerCase(); const cur = map.get(k) || { value: key, with_whatsapp: 0 }; cur.with_whatsapp += 1; map.set(k, cur); };
  for (const l of ownerLeads(req.user)) {
    const n = leadNumber(l);
    if (n.length < 8 || out.has(n)) continue;
    add(groups.countries, cleanCountry(l.country));
    add(groups.stages, leadStage(l));
    add(groups.priorities, leadPriority(l) || 'none');
  }
  const sorted = (m) => [...m.values()].sort((a, b) => b.with_whatsapp - a.with_whatsapp || a.value.localeCompare(b.value));
  return ApiResponse.success(res, { countries: sorted(groups.countries), stages: sorted(groups.stages), priorities: sorted(groups.priorities).sort((a, b) => a.value.localeCompare(b.value)) });
};

/** Tags on the company's leads, with how many of those leads have a WhatsApp number. */
const listTags = async (req, res) => {
  const counts = new Map();
  const out = optedOut(req.user.id);
  for (const l of ownerLeads(req.user)) {
    const n = leadNumber(l);
    const ok = n.length >= 8 && !out.has(n);
    for (const t of Array.isArray(l.tags) ? l.tags : []) {
      const k = String(t).trim().toLowerCase();
      if (!k) continue;
      const cur = counts.get(k) || { tag: String(t).trim(), leads: 0, with_whatsapp: 0 };
      cur.leads += 1;
      if (ok) cur.with_whatsapp += 1;
      counts.set(k, cur);
    }
  }
  return ApiResponse.success(res, [...counts.values()].sort((a, b) => b.leads - a.leads || a.tag.localeCompare(b.tag)));
};

const previewAudience = async (req, res) => {
  // GET with a query (tags, pasted numbers) or POST with a body (CSV rows, filters)
  const b = req.method === 'POST' ? (req.body || {}) : null;
  const built = b ? buildAudience(req.user, b.audience || {}) : buildAudience(req.user, { mode: req.query.mode, tags: req.query.tags ? String(req.query.tags).split(',') : [], numbers: req.query.numbers || '' });
  const category = (b ? b.category : req.query.category) || 'marketing';
  const rates = ratesOf(settingsOf(req.user.id));
  const cost = built.recipients.reduce((s, r) => s + costFor(rates, r.to, category), 0);
  return ApiResponse.success(res, { count: built.recipients.length, skipped: built.skipped, est_cost: Math.round(cost * 100) / 100, currency: rates.currency, sample: built.recipients.slice(0, 6).map((r) => ({ to: r.to, company: r.company })) });
};

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

const FIELDS = ['company_name', 'contact_name', 'country', 'product', 'sender_name'];
const varValue = (v, r, senderName) => {
  if (!v || v.source === 'text') return str(v && v.text, 200) || '-';
  const map = { company_name: r.company, contact_name: r.name, country: r.country, product: r.product, sender_name: senderName };
  return str(map[v.field] || '', 200) || str(v.fallback, 100) || '-';
};

const templatePayload = (tpl, vars, r, senderName) => {
  const components = [];
  if (tpl.header_type === 'image' && tpl.header_media_id) {
    components.push({ type: 'header', parameters: [{ type: 'image', image: { link: `${config.apiPublicUrl}/api/v1/whatsapp/media/${tpl.header_media_id}` } }] });
  }
  if (tpl.variables) components.push({ type: 'body', parameters: Array.from({ length: tpl.variables }, (_, i) => ({ type: 'text', text: varValue((vars || [])[i], r, senderName) })) });
  return { type: 'template', template: { name: tpl.name, language: { code: tpl.language || 'en' }, ...(components.length ? { components } : {}) } };
};

/** What the message looked like, for the chat history. */
const renderText = (tpl, vars, r, senderName) => String(tpl.body || '').replace(/\{\{(\d+)\}\}/g, (m, n) => varValue((vars || [])[Number(n) - 1], r, senderName));

const touchContact = (owner, waId, patch) => {
  const id = `wac_${owner}_${waId}`;
  const c = all().find((x) => x.id === id) || { id, kind: 'contact', owner_id: owner, wa_id: waId, name: '', unread: 0, opted_out: false, created_at: nowIso() };
  if (!c.lead_id) {
    // Any lead of this company (owner_id, company_id or made by its staff), not only ones with owner_id set
    const ownerUser = dataStore.users.find((u) => u.id === owner) || { id: owner, persona: 'owner' };
    const lead = dataStore.leads.find((l) => (leadNumber(l) === waId || (l.extra_whatsapp || []).some((n) => digits(n) === waId)) && (l.owner_id === owner || isLeadInUserScope(l, ownerUser)));
    if (lead) { c.lead_id = lead.id; c.name = c.name || lead.company_name || lead.name || ''; }
  }
  Object.assign(c, patch);
  return save(c);
};

const logOut = (owner, { to, text, type, template, wamid, status, error, campaignId, category, cost, by }) => {
  const msg = save({ id: generateId('wamsg'), kind: 'message', owner_id: owner, wa_id: to, direction: 'out', type, text, template_name: template || '', wamid: wamid || '', status, error: error || '', campaign_id: campaignId || '', category: category || '', cost: cost || 0, sent_by: by || '', created_at: nowIso(), status_at: nowIso() });
  touchContact(owner, to, { last_out_at: nowIso(), last_text: text.slice(0, 120), last_at: nowIso() });
  return msg;
};

const sentLast24h = (owner) => {
  const since = Date.now() - DAY;
  return new Set(recs(owner, 'message').filter((m) => m.direction === 'out' && m.type === 'template' && m.status !== 'failed' && Date.parse(m.created_at) >= since).map((m) => m.wa_id)).size;
};

// Broadcasts sending in this server process. A broadcast saved as "sending" but not in here was cut off by a
// restart; the scheduler picks it up again.
const running = new Set();

const runCampaign = async (c, owner) => {
  const s = settingsOf(owner);
  const tpl = recs(owner, 'template').find((t) => t.id === c.template_id);
  const user = dataStore.users.find((u) => u.id === owner) || {};
  const rates = ratesOf(s);
  const limit = tierLimit(s);
  let since = 0;
  // New chats started in the last 24 hours: counted once, then +1 per number this broadcast reaches
  const reached = new Set(recs(owner, 'message').filter((m) => m.direction === 'out' && m.type === 'template' && m.status !== 'failed' && Date.parse(m.created_at) >= Date.now() - DAY).map((m) => m.wa_id));
  for (const r of c.recipients) {
    if (c.status !== 'sending') { save(c); return; } // paused or cancelled by the owner
    if (r.status !== 'pending') continue;
    if (!reached.has(r.to) && reached.size >= limit) {
      c.status = 'waiting_limit';
      c.resume_at = new Date(Date.now() + 3600 * 1000).toISOString();
      c.error = `WhatsApp allows this number ${limit} new chats in 24 hours. The rest continue by themselves later.`;
      save(c);
      return;
    }
    const text = renderText(tpl, c.variables, r, user.name || '');
    const cost = costFor(rates, r.to, tpl.category);
    try {
      const resp = await graph.sendMessage(s.phone_number_id, token(s), { to: r.to, ...templatePayload(tpl, c.variables, r, user.name || '') });
      r.wamid = (resp.messages && resp.messages[0] && resp.messages[0].id) || '';
      r.status = 'sent';
      r.sent_at = nowIso();
      r.cost = cost;
      reached.add(r.to);
      logOut(owner, { to: r.to, text, type: 'template', template: tpl.name, wamid: r.wamid, status: 'sent', campaignId: c.id, category: tpl.category, cost });
    } catch (err) {
      r.status = 'failed';
      r.error = String(err.message || err).slice(0, 200);
      logOut(owner, { to: r.to, text, type: 'template', template: tpl.name, status: 'failed', error: r.error, campaignId: c.id, category: tpl.category });
    }
    since += 1;
    if (since % 10 === 0) save(c);
    await sleep(Number(process.env.WA_SEND_DELAY_MS || 120));
  }
  if (c.status !== 'sending') { save(c); return; }
  c.status = c.recipients.some((r) => ['sent', 'delivered', 'read'].includes(r.status)) ? 'sent' : 'failed';
  c.finished_at = nowIso();
  c.resume_at = null;
  save(c);
};

const counts = (c) => {
  const by = (st) => c.recipients.filter((r) => r.status === st).length;
  const read = by('read');
  const delivered = by('delivered') + read;
  const sent = by('sent') + delivered;
  return { total: c.recipients.length, sent, delivered, read, failed: by('failed'), pending: by('pending'), cancelled: by('cancelled'), replied: c.recipients.filter((r) => r.replied_at).length, cost: Math.round(c.recipients.reduce((s, r) => s + (r.cost || 0), 0) * 10000) / 10000 };
};
const summarize = (c) => { const { recipients, ...rest } = c; return { ...rest, stats: counts(c) }; };

const launch = (c, owner) => {
  const s = settingsOf(owner);
  if (!ready(s)) return { status: 400, message: 'Connect your WhatsApp number first' };
  const tpl = recs(owner, 'template').find((t) => t.id === c.template_id);
  if (!tpl) return { status: 400, message: 'The template of this broadcast was deleted' };
  if (tpl.status !== 'APPROVED') return { status: 400, message: `The template "${tpl.name}" is not approved by WhatsApp yet (${tpl.status.toLowerCase()})` };
  if (needsPicture(tpl)) return { status: 400, message: PICTURE_MSG(tpl) };
  if (running.has(c.id)) return { status: 409, message: 'This broadcast is already sending' };
  if (c.status === 'cancelled') return { status: 400, message: 'This broadcast was cancelled' };
  if (!c.recipients.some((r) => r.status === 'pending')) return { status: 400, message: 'Nobody left to send to' };
  c.status = 'sending';
  c.started_at = c.started_at || nowIso();
  c.error = '';
  save(c);
  running.add(c.id);
  runCampaign(c, owner)
    .catch((err) => { c.status = 'failed'; c.error = String(err.message || err).slice(0, 200); save(c); })
    .finally(() => running.delete(c.id));
  return { ok: true };
};

const createCampaign = async (req, res) => {
  const b = req.body || {};
  const tpl = recs(req.user.id, 'template').find((t) => t.id === b.template_id);
  if (!tpl) return ApiResponse.error(res, 'Pick a template', 400);
  if (needsPicture(tpl)) return ApiResponse.error(res, PICTURE_MSG(tpl), 400);
  const built = buildAudience(req.user, b.audience || {});
  if (!built.recipients.length) return ApiResponse.error(res, 'No WhatsApp numbers in this audience. Add numbers (with country code) to the leads, or paste them.', 400);
  const variables = Array.from({ length: tpl.variables || 0 }, (_, i) => {
    const v = (b.variables || [])[i] || {};
    return v.source === 'field' && FIELDS.includes(v.field) ? { source: 'field', field: v.field, fallback: str(v.fallback, 100) } : { source: 'text', text: str(v.text, 200) };
  });
  let at = null;
  if (b.scheduled_at) {
    const t = Date.parse(b.scheduled_at);
    if (!Number.isFinite(t) || t < Date.now() + 60000) return ApiResponse.error(res, 'Pick a time at least 1 minute from now', 400);
    at = new Date(t).toISOString();
  }
  const rates = ratesOf(settingsOf(req.user.id));
  const c = save({
    id: generateId('wab'), kind: 'campaign', owner_id: req.user.id,
    name: str(b.name, 120) || tpl.name, template_id: tpl.id, template_name: tpl.name, category: tpl.category,
    audience: { mode: built.mode, tags: built.tags, ...(built.filters ? { filters: built.filters } : {}) }, variables, recipients: built.recipients,
    est_cost: Math.round(built.recipients.reduce((s, r) => s + costFor(rates, r.to, tpl.category), 0) * 100) / 100, currency: rates.currency,
    status: at ? 'scheduled' : 'draft', scheduled_at: at, created_at: nowIso(), created_by: req.user.name || '',
  });
  if (b.send_now && !at) {
    const r = launch(c, req.user.id);
    if (!r.ok) return ApiResponse.error(res, r.message, r.status);
  }
  return ApiResponse.success(res, summarize(c), at ? 'Broadcast scheduled' : b.send_now ? `Sending to ${c.recipients.length} numbers` : 'Broadcast saved', 201);
};

const listCampaigns = async (req, res) => ApiResponse.success(res, recs(req.user.id, 'campaign').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(summarize));
const getCampaign = async (req, res) => {
  const c = recs(req.user.id, 'campaign').find((x) => x.id === req.params.id);
  return c ? ApiResponse.success(res, { ...c, stats: counts(c) }) : ApiResponse.error(res, 'Broadcast not found', 404);
};
const sendCampaign = async (req, res) => {
  const c = recs(req.user.id, 'campaign').find((x) => x.id === req.params.id);
  if (!c) return ApiResponse.error(res, 'Broadcast not found', 404);
  // Check first, so a refused retry never changes the failed numbers
  if (running.has(c.id)) return ApiResponse.error(res, 'This broadcast is already sending', 409);
  if (c.status === 'cancelled') return ApiResponse.error(res, 'This broadcast was cancelled', 400);
  const before = c.recipients.map((r) => [r.status, r.error]);
  if (req.body && req.body.retry_failed) c.recipients.forEach((r) => { if (r.status === 'failed') { r.status = 'pending'; r.error = ''; } });
  const r = launch(c, req.user.id);
  if (!r.ok) c.recipients.forEach((x, i) => { [x.status, x.error] = before[i]; });
  return r.ok ? ApiResponse.success(res, summarize(c), 'Sending') : ApiResponse.error(res, r.message, r.status);
};
const deleteCampaign = async (req, res) => {
  const c = recs(req.user.id, 'campaign').find((x) => x.id === req.params.id);
  if (!c) return ApiResponse.error(res, 'Broadcast not found', 404);
  if (running.has(c.id)) return ApiResponse.error(res, 'Pause or cancel it first, then delete it', 409);
  remove(c.id);
  return ApiResponse.success(res, { id: c.id }, 'Broadcast deleted');
};

/** POST /campaigns/:id/pause: stop after the message being sent now; "Send" goes on from there. */
const pauseCampaign = async (req, res) => {
  const c = recs(req.user.id, 'campaign').find((x) => x.id === req.params.id);
  if (!c) return ApiResponse.error(res, 'Broadcast not found', 404);
  if (!['sending', 'waiting_limit', 'scheduled'].includes(c.status)) return ApiResponse.error(res, 'Only a broadcast that is sending, waiting or scheduled can be paused', 400);
  c.status = 'paused';
  c.paused_at = nowIso();
  c.resume_at = null;
  save(c);
  return ApiResponse.success(res, summarize(c), 'Paused. Press Send to go on with the rest.');
};

/** POST /campaigns/:id/cancel: the numbers not reached yet are never sent. */
const cancelCampaign = async (req, res) => {
  const c = recs(req.user.id, 'campaign').find((x) => x.id === req.params.id);
  if (!c) return ApiResponse.error(res, 'Broadcast not found', 404);
  if (['sent', 'failed', 'cancelled'].includes(c.status)) return ApiResponse.error(res, 'This broadcast has already finished', 400);
  c.status = 'cancelled';
  c.cancelled_at = nowIso();
  c.resume_at = null;
  let n = 0;
  c.recipients.forEach((r) => { if (r.status === 'pending') { r.status = 'cancelled'; n += 1; } });
  save(c);
  return ApiResponse.success(res, summarize(c), `Cancelled. ${n} number${n === 1 ? '' : 's'} will not get it.`);
};

/* ------------------------------------------------------------------ */
/* Chats                                                               */
/* ------------------------------------------------------------------ */

const windowOpen = (c) => Boolean(c && c.last_in_at && Date.now() - Date.parse(c.last_in_at) < DAY);

// Staff see chats given to them and chats nobody has taken yet; the owner sees every chat
const canSeeChat = (req, c) => req.wa.isOwner || !c.assigned_to || c.assigned_to === req.wa.me.id;
const chatOf = (req) => all().find((x) => x.id === `wac_${req.wa.owner}_${digits(req.params.waId)}`);
const nameOf = (id) => ((dataStore.users.find((u) => u.id === id) || {}).name || '');

/** People who can answer WhatsApp chats: the owner and staff with WhatsApp chats access. */
const inboxTeam = (owner) => {
  const o = dataStore.users.find((u) => u.id === owner);
  const staff = dataStore.users.filter((u) => u.id !== owner && u.is_active !== false && staffInbox(u) && (ownerOf(u) || {}).id === owner);
  return [...(o ? [{ id: o.id, name: o.name || 'Owner', owner: true }] : []), ...staff.map((u) => ({ id: u.id, name: u.name || u.email, owner: false }))];
};
const listTeam = async (req, res) => ApiResponse.success(res, inboxTeam(req.wa.owner));

const listChats = async (req, res) => {
  const filter = String(req.query.filter || 'all');
  const list = recs(req.wa.owner, 'contact').filter((c) => c.last_at && canSeeChat(req, c))
    .filter((c) => (filter === 'mine' ? c.assigned_to === req.wa.me.id : filter === 'unassigned' ? !c.assigned_to : true))
    .sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)))
    .slice(0, 300)
    .map((c) => ({ ...c, notes: undefined, notes_count: (c.notes || []).length, assigned_name: c.assigned_to ? nameOf(c.assigned_to) : '', window_open: windowOpen(c), window_ends_at: c.last_in_at ? new Date(Date.parse(c.last_in_at) + DAY).toISOString() : null }));
  return ApiResponse.success(res, list);
};

const getChat = async (req, res) => {
  const waId = digits(req.params.waId);
  const c = chatOf(req);
  if (!c || !canSeeChat(req, c)) return ApiResponse.error(res, 'Chat not found', 404);
  if (c.unread) { c.unread = 0; save(c); }
  const messages = recs(req.wa.owner, 'message').filter((m) => m.wa_id === waId).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).slice(-300);
  const lead = c.lead_id ? dataStore.leads.find((l) => l.id === c.lead_id) : null;
  return ApiResponse.success(res, {
    contact: { ...c, window_open: windowOpen(c), assigned_name: c.assigned_to ? nameOf(c.assigned_to) : '', lead: lead ? { id: lead.id, company: lead.company_name || lead.name || '', country: cleanCountry(lead.country), stage: leadStage(lead) } : null },
    messages,
    can_assign: req.wa.isOwner,
  });
};

/** PUT /chats/:waId/assign { user_id } ('' = nobody). Staff may only take a chat for themselves or give theirs back. */
const assignChat = async (req, res) => {
  const c = chatOf(req);
  if (!c || !canSeeChat(req, c)) return ApiResponse.error(res, 'Chat not found', 404);
  let to = str(String((req.body && req.body.user_id) || ''), 80);
  if (to === 'me') to = req.wa.me.id; // "Take this chat"
  if (!req.wa.isOwner && to && to !== req.wa.me.id) return ApiResponse.error(res, 'Only the owner can give a chat to someone else', 403);
  if (to && !inboxTeam(req.wa.owner).some((u) => u.id === to)) return ApiResponse.error(res, 'This person does not have WhatsApp chats access', 400);
  c.assigned_to = to || null;
  c.assigned_at = to ? nowIso() : null;
  save(c);
  return ApiResponse.success(res, { ...c, assigned_name: to ? nameOf(to) : '' }, to ? `Chat given to ${nameOf(to)}` : 'Chat is open for anyone again');
};

/** POST /chats/:waId/notes { text }: an internal note on the chat (the buyer never sees it). */
const addNote = async (req, res) => {
  const c = chatOf(req);
  if (!c || !canSeeChat(req, c)) return ApiResponse.error(res, 'Chat not found', 404);
  const text = str(req.body && req.body.text, 1000);
  if (!text) return ApiResponse.error(res, 'Write the note', 400);
  const note = { id: generateId('wan'), text, by_id: req.wa.me.id, by_name: req.wa.me.name || '', at: nowIso() };
  c.notes = [...(c.notes || []), note].slice(-100);
  save(c);
  return ApiResponse.success(res, note, 'Note added', 201);
};

const sendText = async (owner, to, text) => {
  const s = settingsOf(owner);
  const resp = await graph.sendMessage(s.phone_number_id, token(s), { to, type: 'text', text: { body: text, preview_url: true } });
  return (resp.messages && resp.messages[0] && resp.messages[0].id) || '';
};

const replyInChat = async (req, res) => {
  const waId = digits(req.params.waId);
  const owner = req.wa.owner;
  const s = settingsOf(owner);
  if (!ready(s)) return ApiResponse.error(res, 'Connect your WhatsApp number first', 400);
  const c = all().find((x) => x.id === `wac_${owner}_${waId}`);
  if (!req.wa.isOwner && (!c || !canSeeChat(req, c))) return ApiResponse.error(res, 'Chat not found', 404);
  const by = req.wa.me.name || '';
  const b = req.body || {};
  if (b.template_id) {
    const tpl = recs(owner, 'template').find((t) => t.id === b.template_id && t.status === 'APPROVED');
    if (!tpl) return ApiResponse.error(res, 'Pick an approved template', 400);
    if (needsPicture(tpl)) return ApiResponse.error(res, PICTURE_MSG(tpl), 400);
    const lead = c && c.lead_id ? dataStore.leads.find((l) => l.id === c.lead_id) : null;
    const r = { to: waId, name: lead ? lead.contact_person || '' : (c && c.name) || '', company: lead ? lead.company_name || '' : '', country: lead ? lead.country || '' : '', product: lead ? lead.product || '' : '' };
    const vars = (b.variables || []).map((v) => (v && v.source === 'field' ? v : { source: 'text', text: str(v && v.text, 200) }));
    const text = renderText(tpl, vars, r, req.user.name || '');
    try {
      const resp = await graph.sendMessage(s.phone_number_id, token(s), { to: waId, ...templatePayload(tpl, vars, r, req.user.name || '') });
      const msg = logOut(owner, { to: waId, text, type: 'template', template: tpl.name, wamid: resp.messages && resp.messages[0] && resp.messages[0].id, status: 'sent', category: tpl.category, cost: costFor(ratesOf(s), waId, tpl.category), by });
      return ApiResponse.success(res, msg, 'Template sent');
    } catch (err) {
      return ApiResponse.error(res, err.message, 400);
    }
  }
  const text = str(b.text, 4000);
  if (!text) return ApiResponse.error(res, 'Write a message', 400);
  if (!windowOpen(c)) return ApiResponse.error(res, 'More than 24 hours since this buyer last wrote. WhatsApp only allows an approved template now.', 400);
  try {
    const wamid = await sendText(owner, waId, text);
    const msg = logOut(owner, { to: waId, text, type: 'text', wamid, status: 'sent', by });
    // Answering an open chat takes it, so two people do not reply to the same buyer
    if (c && !c.assigned_to && !req.wa.isOwner) { c.assigned_to = req.wa.me.id; c.assigned_at = nowIso(); save(c); }
    return ApiResponse.success(res, msg, 'Sent');
  } catch (err) {
    return ApiResponse.error(res, err.message, 400);
  }
};

/* ------------------------------------------------------------------ */
/* Automation rules                                                    */
/* ------------------------------------------------------------------ */

const cleanRule = (b = {}) => ({
  name: str(b.name, 80) || 'Auto reply',
  trigger: ['welcome', 'keyword'].includes(b.trigger) ? b.trigger : 'keyword',
  match: b.match === 'exact' ? 'exact' : 'contains',
  keywords: (Array.isArray(b.keywords) ? b.keywords : String(b.keywords || '').split(',')).map((k) => str(String(k), 40).toLowerCase()).filter(Boolean).slice(0, 20),
  reply: str(b.reply, 1000),
  active: b.active !== false,
});
const listRules = async (req, res) => ApiResponse.success(res, recs(req.user.id, 'rule'));
const saveRule = async (req, res) => {
  const r = cleanRule(req.body);
  if (!r.reply) return ApiResponse.error(res, 'Write the reply message', 400);
  if (r.trigger === 'keyword' && !r.keywords.length) return ApiResponse.error(res, 'Add at least one keyword', 400);
  const existing = req.params.id ? recs(req.user.id, 'rule').find((x) => x.id === req.params.id) : null;
  if (req.params.id && !existing) return ApiResponse.error(res, 'Rule not found', 404);
  const rec = save({ ...(existing || { id: generateId('war'), kind: 'rule', owner_id: req.user.id, created_at: nowIso(), hits: 0 }), ...r, updated_at: nowIso() });
  return ApiResponse.success(res, rec, existing ? 'Rule saved' : 'Rule added', existing ? 200 : 201);
};
const deleteRule = async (req, res) => {
  const r = recs(req.user.id, 'rule').find((x) => x.id === req.params.id);
  if (!r) return ApiResponse.error(res, 'Rule not found', 404);
  remove(r.id);
  return ApiResponse.success(res, { id: r.id }, 'Rule deleted');
};

/** Runs on every buyer message: opt-out first, then a welcome for a first message, then keywords. */
const automate = async (owner, contact, text, isFirst) => {
  const s = settingsOf(owner);
  if (!ready(s)) return;
  const t = String(text || '').trim();
  const optWords = (s.opt_out_keywords || ['STOP', 'UNSUBSCRIBE']).map((k) => k.toUpperCase());
  const reply = async (body, rule) => {
    try {
      const wamid = await sendText(owner, contact.wa_id, body);
      logOut(owner, { to: contact.wa_id, text: body, type: 'text', wamid, status: 'sent' });
      if (rule) { rule.hits = (rule.hits || 0) + 1; rule.last_hit_at = nowIso(); save(rule); }
    } catch (err) { console.warn('[WhatsApp auto reply]', err.message); }
  };
  if (optWords.includes(t.toUpperCase())) {
    contact.opted_out = true;
    contact.opted_out_at = nowIso();
    save(contact);
    await reply('You will not get more offers from us on WhatsApp. Reply START to join again.');
    return;
  }
  if (t.toUpperCase() === 'START' && contact.opted_out) {
    contact.opted_out = false;
    save(contact);
    await reply('Welcome back! You will get our offers again.');
    return;
  }
  const rules = recs(owner, 'rule').filter((r) => r.active !== false);
  if (isFirst) {
    const w = rules.find((r) => r.trigger === 'welcome');
    if (w) { await reply(w.reply, w); return; }
  }
  const lower = t.toLowerCase();
  const k = rules.find((r) => r.trigger === 'keyword' && r.keywords.some((kw) => (r.match === 'exact' ? lower === kw : lower.includes(kw))));
  if (k) await reply(k.reply, k);
};

/* ------------------------------------------------------------------ */
/* Webhook from Meta                                                   */
/* ------------------------------------------------------------------ */

const settingsByKey = (key) => all().find((r) => r.kind === 'settings' && r.webhook_key === key);

const verifyWebhook = (req, res) => {
  const s = settingsByKey(req.params.key);
  if (s && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === s.verify_token) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  return res.status(403).send('Forbidden');
};

const STATUS_RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };

const receiveWebhook = async (req, res) => {
  const s = settingsByKey(req.params.key);
  if (!s) return res.status(404).end();
  // Hand-connected: the company's own app secret (if saved). One-click: the platform app's secret.
  const secret = s.app_secret_enc ? mailer.decryptSecret(s.app_secret_enc) : s.via === 'embedded' ? embedded().secret : '';
  if (secret) {
    const sig = String(req.headers['x-hub-signature-256'] || '');
    const expected = `sha256=${crypto.createHmac('sha256', secret).update(req.rawBody || Buffer.from(JSON.stringify(req.body || {}))).digest('hex')}`;
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.status(401).end();
  }
  res.status(200).end(); // Meta wants a quick 200; work continues below
  const owner = s.owner_id;
  s.webhook_seen_at = nowIso();
  save(s);
  const changes = ((req.body && req.body.entry) || []).flatMap((e) => e.changes || []).map((c) => c.value || {});
  for (const v of changes) {
    for (const st of v.statuses || []) {
      const status = String(st.status || '').toLowerCase();
      if (!STATUS_RANK[status]) continue;
      const msg = all().find((m) => m.kind === 'message' && m.owner_id === owner && m.wamid === st.id);
      if (msg && (STATUS_RANK[status] > (STATUS_RANK[msg.status] || 0) || status === 'failed')) {
        msg.status = status;
        msg.status_at = nowIso();
        if (st.pricing && st.pricing.category) msg.category = st.pricing.category;
        if (status === 'failed') msg.error = ((st.errors || [])[0] || {}).title || ((st.errors || [])[0] || {}).message || 'Not delivered';
        save(msg);
      }
      if (msg && msg.campaign_id) {
        const c = recs(owner, 'campaign').find((x) => x.id === msg.campaign_id);
        const r = c && c.recipients.find((x) => x.wamid === st.id);
        if (r && (STATUS_RANK[status] > (STATUS_RANK[r.status] || 0))) {
          r.status = status;
          if (status === 'failed') r.error = msg.error;
          save(c);
        }
      }
    }
    for (const m of v.messages || []) {
      const from = digits(m.from);
      if (!from) continue;
      const already = all().some((x) => x.kind === 'message' && x.owner_id === owner && x.wamid === m.id);
      if (already) continue;
      const name = ((v.contacts || []).find((c) => digits(c.wa_id) === from) || {}).profile?.name || '';
      const text = m.type === 'text' ? (m.text && m.text.body) || ''
        : m.type === 'button' ? (m.button && m.button.text) || ''
        : m.type === 'interactive' ? ((m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {}).title || ''
        : `[${m.type}]`;
      const before = all().find((x) => x.id === `wac_${owner}_${from}`);
      const isFirst = !before || !before.last_in_at;
      save({ id: generateId('wamsg'), kind: 'message', owner_id: owner, wa_id: from, direction: 'in', type: m.type, text, wamid: m.id, status: 'received', created_at: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : nowIso() });
      const contact = touchContact(owner, from, { name: name || (before && before.name) || '', last_in_at: nowIso(), last_at: nowIso(), last_text: text.slice(0, 120), unread: ((before && before.unread) || 0) + 1 });
      // A reply to a broadcast counts on that broadcast
      for (const c of recs(owner, 'campaign')) {
        const r = c.recipients.find((x) => x.to === from && x.status !== 'pending' && !x.replied_at);
        if (r && Date.now() - Date.parse(r.sent_at || 0) < 7 * DAY) { r.replied_at = nowIso(); save(c); }
      }
      graph.markRead(s.phone_number_id, token(s), m.id);
      await automate(owner, contact, text, isFirst);
    }
  }
  return undefined;
};

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

const getDashboard = async (req, res) => {
  const owner = req.user.id;
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
  const since = Date.now() - days * DAY;
  const s = settingsOf(owner);
  const msgs = recs(owner, 'message').filter((m) => Date.parse(m.created_at) >= since);
  const out = msgs.filter((m) => m.direction === 'out');
  const ok = (st) => out.filter((m) => m.status === st).length;
  const read = ok('read');
  const delivered = ok('delivered') + read;
  const sent = ok('sent') + delivered;
  const failed = ok('failed');
  const cost = out.reduce((a, m) => a + (m.cost || 0), 0);
  const series = {};
  for (let i = days - 1; i >= 0; i -= 1) series[new Date(Date.now() - i * DAY).toISOString().slice(0, 10)] = { sent: 0, read: 0, replies: 0 };
  msgs.forEach((m) => {
    const d = series[String(m.created_at).slice(0, 10)];
    if (!d) return;
    if (m.direction === 'in') d.replies += 1;
    else if (m.status !== 'failed') { d.sent += 1; if (m.status === 'read') d.read += 1; }
  });
  const contacts = recs(owner, 'contact');
  const limit = tierLimit(s);
  const used = sentLast24h(owner);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return ApiResponse.success(res, {
    connected: ready(s),
    phone: s ? { display: s.display_phone, name: s.verified_name, quality: s.quality, tier: s.tier } : null,
    limit: { per_day: Number.isFinite(limit) ? limit : null, used_24h: used, left: Number.isFinite(limit) ? Math.max(0, limit - used) : null },
    totals: { sent, delivered, read, failed, replies: msgs.filter((m) => m.direction === 'in').length, cost: Math.round(cost * 100) / 100, currency: ratesOf(s).currency, delivered_rate: pct(delivered, sent), read_rate: pct(read, sent) },
    contacts: { total: contacts.length, opted_out: contacts.filter((c) => c.opted_out).length, open_chats: contacts.filter(windowOpen).length, unread: contacts.reduce((a, c) => a + (c.unread || 0), 0) },
    series: Object.entries(series).map(([date, v]) => ({ date, ...v })),
    templates: { approved: recs(owner, 'template').filter((t) => t.status === 'APPROVED').length, pending: recs(owner, 'template').filter((t) => t.status === 'PENDING').length },
    days,
  });
};

/* ------------------------------------------------------------------ */
/* Scheduler: scheduled broadcasts and ones waiting for the daily limit */
/* ------------------------------------------------------------------ */

let ticking = false;
const runScheduled = async (now = Date.now()) => {
  if (ticking) return 0;
  ticking = true;
  let started = 0;
  try {
    const due = all().filter((r) => r.kind === 'campaign' && ((r.status === 'scheduled' && Date.parse(r.scheduled_at) <= now) || (r.status === 'waiting_limit' && (!r.resume_at || Date.parse(r.resume_at) <= now))
      || (r.status === 'sending' && !running.has(r.id)))); // cut off by a server restart: go on with the rest
    for (const c of due) {
      const owner = dataStore.users.find((u) => u.id === c.owner_id);
      if (!owner || !featureOn(owner)) { c.status = 'failed'; c.error = 'Not sent: WhatsApp Marketing is switched off for this company.'; save(c); continue; }
      const prev = c.status;
      c.status = 'draft';
      const r = launch(c, c.owner_id);
      if (r.ok) started += 1;
      else { c.status = prev === 'scheduled' ? 'failed' : prev; c.error = r.message; save(c); }
    }
  } finally {
    ticking = false;
  }
  return started;
};
let timer = null;
const startWhatsAppScheduler = () => {
  if (timer) return;
  timer = setInterval(() => runScheduled().catch((e) => console.warn('[WhatsApp scheduler]', e.message)), 30000);
  if (timer.unref) timer.unref();
};

module.exports = {
  requireFeature, getStatus, getSettings, saveSettings, saveRates, disconnect,
  uploadMedia, getMedia,
  getEmbedded, finishEmbedded, requireInbox, listTeam, assignChat, addNote, setTemplatePicture, audienceOptions, pauseCampaign, cancelCampaign,
  listTemplates, syncTemplates, createTemplate, deleteTemplate,
  listTags, previewAudience, createCampaign, listCampaigns, getCampaign, sendCampaign, deleteCampaign,
  listChats, getChat, replyInChat,
  listRules, saveRule, deleteRule,
  verifyWebhook, receiveWebhook,
  getDashboard, runScheduled, startWhatsAppScheduler,
  FIELDS, costFor, buildComponents,
};
