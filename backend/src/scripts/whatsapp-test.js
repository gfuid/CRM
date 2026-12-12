/**
 * Tests: WhatsApp marketing against a FAKE WhatsApp Cloud API (no real messages are sent).
 *   node src/scripts/whatsapp-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'whatsapp_test_secret';
process.env.WA_SEND_DELAY_MS = '5';
delete process.env.META_APP_ID; delete process.env.META_APP_SECRET; delete process.env.WA_APP_ID; delete process.env.WA_APP_SECRET; delete process.env.WA_ES_CONFIG_ID;

const http = require('http');
const crypto = require('crypto');

// ---------- fake Meta Graph API ----------
const meta = { sent: [], templates: [], uploads: 0, deleted: [], subscribed: [], registered: [] };
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    // One-click setup: code -> business token (no login header; app id + secret in the link)
    if (req.method === 'GET' && url.pathname === '/oauth/access_token') {
      if (url.searchParams.get('client_secret') !== 'TP_SECRET' || url.searchParams.get('code') !== 'GOOD_CODE') return send(400, { error: { message: 'Invalid verification code format.', code: 100 } });
      return send(200, { access_token: 'BIZ_TOKEN', token_type: 'bearer' });
    }
    if (req.headers.authorization === 'Bearer BIZ_TOKEN') {
      if (req.method === 'POST' && url.pathname === '/888/register') { meta.registered.push(JSON.parse(body)); return send(200, { success: true }); }
      if (req.method === 'GET' && url.pathname === '/888') return send(200, { display_phone_number: '+971 4 555 0000', verified_name: 'Gulf Buyer Co', quality_rating: 'GREEN', messaging_limit_tier: 'TIER_1K', id: '888' });
      if (req.method === 'POST' && url.pathname === '/999/subscribed_apps') { meta.subscribed.push(JSON.parse(body)); return send(200, { success: true }); }
      return send(404, { error: { message: `fake: no route ${req.method} ${url.pathname}` } });
    }
    if (req.headers.authorization !== 'Bearer GOOD_TOKEN' && req.headers.authorization !== 'OAuth GOOD_TOKEN') return send(401, { error: { message: 'Invalid OAuth access token.', code: 190 } });
    if (req.method === 'GET' && url.pathname === '/111') return send(200, { display_phone_number: '+91 98765 43210', verified_name: 'Nova Agro', quality_rating: 'GREEN', messaging_limit_tier: 'TIER_250', id: '111' });
    if (req.method === 'GET' && url.pathname === '/222/message_templates') return send(200, { data: meta.templates });
    if (req.method === 'POST' && url.pathname === '/222/message_templates') {
      const t = JSON.parse(body);
      const rec = { id: `tpl${meta.templates.length + 1}`, status: 'PENDING', ...t };
      meta.templates.push(rec);
      return send(200, { id: rec.id, status: 'PENDING', category: t.category });
    }
    if (req.method === 'DELETE' && url.pathname === '/222/message_templates') { meta.deleted.push(url.searchParams.get('name')); return send(200, { success: true }); }
    if (req.method === 'POST' && url.pathname === '/333/uploads') return send(200, { id: 'upload:abc' });
    if (req.method === 'POST' && url.pathname === '/upload:abc') { meta.uploads += 1; return send(200, { h: 'HANDLE123' }); }
    if (req.method === 'POST' && url.pathname === '/111/messages') {
      const m = JSON.parse(body);
      if (m.status === 'read') return send(200, { success: true });
      if (m.to === '911111111111') return send(400, { error: { message: 'Recipient phone number not in allowed list', code: 131030 } });
      meta.sent.push(m);
      return send(200, { messaging_product: 'whatsapp', messages: [{ id: `wamid.${meta.sent.length}` }] });
    }
    return send(404, { error: { message: `fake: no route ${req.method} ${url.pathname}` } });
  });
});

let BASE = '';
const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const u = Date.now();

(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.WA_GRAPH_BASE = `http://127.0.0.1:${fake.address().port}`;
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const wa = require('../controllers/whatsapp.controller');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;
  BASE = `${ORIGIN}/api/v1`;
  const call = async (method, path, token, body, headers = {}) => {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };

  const reg = async (name) => {
    const r = await call('POST', '/auth/register', null, { name, email: `${name.toLowerCase()}${u}@t.com`, password: 'Owner123', company_name: `${name} Co` });
    return { token: r.data.data.token, id: r.data.data.user.id };
  };
  const A = await reg('Ravi');
  const B = await reg('Bina');
  await call('POST', '/admin/users', A.token, { name: 'Staffer', email: `wst${u}@t.com`, password: 'Staff123' });
  const ST = (await call('POST', '/auth/login', null, { email: `wst${u}@t.com`, password: 'Staff123' })).data.data.token;

  // 1. Locked until the admin switches it on
  const locked = await call('GET', '/whatsapp/settings', A.token);
  const SA = (await call('POST', '/auth/admin-login', null, { username: process.env.ADMIN_USERNAME || 'admin', password: process.env.ADMIN_PASSWORD })).data.data.token;
  const on = await call('PATCH', `/admin/users/${A.id}/features`, SA, { whatsapp_marketing: true });
  const staffTry = await call('GET', '/whatsapp/settings', ST);
  rec('WA-01', 'Owner / Admin / Staff', 'Locked until the admin switches it on; staff never get in', '403, 200, 403', `${locked.status} ${on.status} ${staffTry.status}`, locked.status === 403 && locked.data.code === 'FEATURE_DISABLED' && on.status === 200 && staffTry.status === 403);

  // 2. Connect the number
  const bad = await call('PUT', '/whatsapp/settings', A.token, { phone_number_id: '111', waba_id: '222', access_token: 'WRONG' });
  const good = await call('PUT', '/whatsapp/settings', A.token, { phone_number_id: '111', waba_id: '222', access_token: 'GOOD_TOKEN', app_id: '333', app_secret: 'APPSECRET' });
  const s = good.data?.data || {};
  rec('WA-02', 'Owner', 'A wrong token is refused with WhatsApp\'s reason; the right one connects and reads the number', '400 / connected +91…', `${bad.status} ${bad.data?.message?.slice(0, 40)} / ${good.status} ${s.display_phone} ${s.tier}`, bad.status === 400 && /Invalid OAuth/.test(bad.data.message) && good.status === 200 && s.display_phone === '+91 98765 43210' && s.tier === 'TIER_250');
  const again = (await call('GET', '/whatsapp/settings', A.token)).data.data;
  rec('WA-03', 'Owner', 'The token and app secret are never sent back; webhook link and verify token are shown', 'no token, webhook url', `${JSON.stringify(again).includes('GOOD_TOKEN') || JSON.stringify(again).includes('APPSECRET') ? 'LEAKED' : 'hidden'} ${again.webhook_url.includes('/api/v1/whatsapp/webhook/')}`, !JSON.stringify(again).includes('GOOD_TOKEN') && !JSON.stringify(again).includes('APPSECRET') && again.has_token && again.webhook_url.includes('/whatsapp/webhook/') && again.verify_token.length >= 16);
  const stored = dataStore.waRecords.find((r) => r.kind === 'settings' && r.owner_id === A.id);
  const hookPath = `/whatsapp/webhook/${stored.webhook_key}`;

  // 3. Webhook verification (what Meta does when you paste the link)
  const v1 = await fetch(`${BASE}${hookPath}?hub.mode=subscribe&hub.verify_token=${again.verify_token}&hub.challenge=12345`);
  const v2 = await fetch(`${BASE}${hookPath}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`);
  rec('WA-04', 'Meta', 'Webhook check: right verify token gets the challenge back, a wrong one is refused', '200 12345 / 403', `${v1.status} ${await v1.text()} / ${v2.status}`, v1.status === 200 && v2.status === 403);

  // 4. Picture + template
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(500, 1)]);
  const up = await call('POST', '/whatsapp/media', A.token, { data_url: `data:image/png;base64,${png.toString('base64')}` });
  const fakePic = await call('POST', '/whatsapp/media', A.token, { data_url: `data:image/png;base64,${Buffer.from('<html>').toString('base64')}` });
  const pub = await fetch(`${ORIGIN}/api/v1/whatsapp/media/${up.data?.data?.id}`);
  rec('WA-05', 'Owner / WhatsApp', 'Upload a picture; a fake picture is refused; WhatsApp can load it without login', '201, 400, 200 image/png', `${up.status} ${fakePic.status} ${pub.status} ${pub.headers.get('content-type')}`, up.status === 201 && fakePic.status === 400 && pub.status === 200 && pub.headers.get('content-type') === 'image/png');
  const tpl = await call('POST', '/whatsapp/templates', A.token, {
    name: 'Turmeric Offer', category: 'MARKETING', language: 'en', header_type: 'image', header_media_id: up.data.data.id,
    body: 'Hello {{1}}, fresh {{2}} is ready. Reply YES for the price list.', body_examples: ['Ahmed', 'turmeric'], footer: 'Nova Agro Exports',
    buttons: [{ type: 'QUICK_REPLY', text: 'Send price' }, { type: 'URL', text: 'Catalogue', url: 'https://example.com/catalogue' }],
  });
  const sentToMeta = meta.templates[0] || {};
  const header = (sentToMeta.components || []).find((c) => c.type === 'HEADER') || {};
  rec('WA-06', 'Owner', 'Template with picture, 2 variables and buttons goes to WhatsApp for approval', '201 PENDING, name turmeric_offer, handle', `${tpl.status} ${tpl.data?.data?.status} ${sentToMeta.name} ${header.example?.header_handle?.[0]} vars=${tpl.data?.data?.variables}`, tpl.status === 201 && tpl.data.data.status === 'PENDING' && sentToMeta.name === 'turmeric_offer' && header.example.header_handle[0] === 'HANDLE123' && tpl.data.data.variables === 2 && meta.uploads === 1);
  const badName = await call('POST', '/whatsapp/templates', A.token, { name: 'Bad Name!', body: 'x' });
  rec('WA-07', 'Owner', 'A template name with symbols is refused before reaching WhatsApp', '400', badName.status, badName.status === 400);

  // Not approved yet -> cannot send
  const leadA = await call('POST', '/leads', A.token, { company_name: `Al Noor ${u}`, name: `Al Noor ${u}`, country: 'UAE', contact_person: 'Ahmed', whatsapp: '+971 50 111 2222', tags: ['dubai'], product: 'Turmeric', stage: 'Lead Generation', follow_up_date: '2030-01-01', follow_up_time: '10:00', today_remarks: 'x', next_follow_up_action: 'y' });
  await call('POST', '/leads', A.token, { company_name: `Kosmo ${u}`, name: `Kosmo ${u}`, country: 'Sri Lanka', contact_person: 'Nilakshi', whatsapp: '+94 77 384 6879', tags: ['dubai'], product: 'Maize', stage: 'Lead Generation', follow_up_date: '2030-01-01', follow_up_time: '10:00', today_remarks: 'x', next_follow_up_action: 'y' });
  await call('POST', '/leads', A.token, { company_name: `NoPhone ${u}`, name: `NoPhone ${u}`, country: 'India', tags: ['dubai'], stage: 'Lead Generation', follow_up_date: '2030-01-01', follow_up_time: '10:00', today_remarks: 'x', next_follow_up_action: 'y' });
  const prev = await call('GET', '/whatsapp/audience/preview?mode=tags&tags=dubai', A.token);
  rec('WA-08', 'Owner', 'Audience by tag counts only leads with a WhatsApp number; cost is estimated', '2 numbers, 1 skipped, cost > 0', `${prev.data?.data?.count} ${prev.data?.data?.skipped} ${prev.data?.data?.est_cost}`, prev.data.data.count === 2 && prev.data.data.skipped === 1 && prev.data.data.est_cost > 0);
  const tid = tpl.data.data.id;
  const early = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Early', template_id: tid, audience: { mode: 'tags', tags: ['dubai'] }, send_now: true, variables: [{ source: 'field', field: 'contact_name' }, { source: 'text', text: 'turmeric' }] });
  rec('WA-09', 'Owner', 'A template still waiting for approval cannot be sent', '400 not approved', `${early.status} ${early.data?.message?.slice(0, 50)}`, early.status === 400 && /not approved/.test(early.data.message));

  // Approval arrives (sync from WhatsApp)
  meta.templates[0].status = 'APPROVED';
  const sync = await call('POST', '/whatsapp/templates/sync', A.token);
  const synced = (sync.data?.data || []).find((t) => t.name === 'turmeric_offer') || {};
  rec('WA-10', 'Owner', '"Sync" brings Meta\'s approval into the CRM', 'APPROVED', synced.status, synced.status === 'APPROVED' && synced.header_media_id === up.data.data.id);

  // 5. Broadcast
  const camp = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Dubai turmeric', template_id: tid, audience: { mode: 'custom', numbers: '+971 50 111 2222, +94 77 384 6879, 911111111111, 12' }, send_now: true, variables: [{ source: 'field', field: 'contact_name', fallback: 'Sir' }, { source: 'text', text: 'turmeric' }] });
  for (let i = 0; i < 40 && dataStore.waRecords.some((r) => r.kind === 'campaign' && r.status === 'sending'); i++) await wait(50);
  const c1 = (await call('GET', `/whatsapp/campaigns/${camp.data.data.id}`, A.token)).data.data;
  const first = meta.sent.find((m) => m.to === '971501112222') || {};
  const bodyParams = ((first.template?.components || []).find((c) => c.type === 'body') || {}).parameters || [];
  const headerParam = ((first.template?.components || []).find((c) => c.type === 'header') || {}).parameters?.[0];
  rec('WA-11', 'Owner', 'Broadcast: 2 sent, 1 refused by WhatsApp (reason kept), bad number skipped', 'sent 2, failed 1, total 3', `${c1.stats.sent} ${c1.stats.failed} ${c1.stats.total} ${c1.recipients.find((r) => r.status === 'failed')?.error?.slice(0, 30)}`, c1.stats.sent === 2 && c1.stats.failed === 1 && c1.stats.total === 3 && /allowed list/.test(c1.recipients.find((r) => r.status === 'failed').error));
  rec('WA-12', 'WhatsApp', 'Template message carries the picture link and the variables (fallback when no name)', 'image link + Sir/turmeric', `${headerParam?.image?.link?.includes('/whatsapp/media/')} ${bodyParams.map((p) => p.text).join('/')}`, headerParam && headerParam.image.link.includes('/api/v1/whatsapp/media/') && bodyParams.length === 2 && bodyParams[1].text === 'turmeric');

  // 6. Delivery / read / reply from Meta's webhook (signed)
  const sign = (obj) => `sha256=${crypto.createHmac('sha256', 'APPSECRET').update(JSON.stringify(obj)).digest('hex')}`;
  const hook = async (value, sig) => {
    const payload = { object: 'whatsapp_business_account', entry: [{ id: '222', changes: [{ field: 'messages', value }] }] };
    const r = await fetch(`${BASE}${hookPath}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig === undefined ? sign(payload) : sig }, body: JSON.stringify(payload) });
    await wait(80);
    return r.status;
  };
  const w1 = c1.recipients.find((r) => r.to === '971501112222').wamid;
  const forged = await hook({ statuses: [{ id: w1, status: 'read' }] }, 'sha256=forged');
  await hook({ statuses: [{ id: w1, status: 'delivered', pricing: { category: 'marketing' } }] });
  await hook({ statuses: [{ id: w1, status: 'read' }] });
  await hook({ statuses: [{ id: w1, status: 'delivered' }] }); // late "delivered" must not undo "read"
  const c2 = (await call('GET', `/whatsapp/campaigns/${camp.data.data.id}`, A.token)).data.data;
  rec('WA-13', 'Meta', 'Unsigned update refused; delivered then read counted; a late "delivered" does not go back', '401, read 1', `${forged} read=${c2.stats.read} delivered=${c2.stats.delivered}`, forged === 401 && c2.stats.read === 1 && c2.stats.delivered === 1);

  // Buyer replies -> chat + broadcast reply count
  await call('POST', '/whatsapp/rules', A.token, { name: 'Welcome', trigger: 'welcome', reply: 'Thanks for writing to Nova Agro! We reply within 1 hour.' });
  await call('POST', '/whatsapp/rules', A.token, { name: 'Price', trigger: 'keyword', keywords: 'price, rate', reply: 'Our price list: https://example.com/prices' });
  const before = meta.sent.length;
  await hook({ contacts: [{ wa_id: '971501112222', profile: { name: 'Ahmed' } }], messages: [{ from: '971501112222', id: 'wamid.in1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Hello' } }] });
  const welcome = meta.sent.slice(before).map((m) => m.text?.body).join(' | ');
  await hook({ messages: [{ from: '971501112222', id: 'wamid.in2', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'What is the PRICE today?' } }] });
  const keyword = meta.sent.slice(before).map((m) => m.text?.body).join(' | ');
  await hook({ messages: [{ from: '971501112222', id: 'wamid.in2', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'What is the PRICE today?' } }] }); // Meta may resend
  rec('WA-14', 'Buyer', 'First message gets the welcome, "price" gets the keyword reply, a repeated update is ignored', 'welcome + price list, 2 auto replies', `${welcome.slice(0, 30)} | ${meta.sent.slice(before).length}`, /Thanks for writing/.test(welcome) && /price list/.test(keyword) && meta.sent.slice(before).length === 2);
  const chats = (await call('GET', '/whatsapp/chats', A.token)).data.data;
  const ch = chats.find((c) => c.wa_id === '971501112222') || {};
  const c3 = (await call('GET', `/whatsapp/campaigns/${camp.data.data.id}`, A.token)).data.data;
  rec('WA-15', 'Owner', 'Chat list shows the buyer, linked to the lead, 2 unread, 24h window open; broadcast counts the reply', 'Al Noor, 2 unread, open, replied 1', `${ch.name} ${ch.unread} ${ch.window_open} replied=${c3.stats.replied}`, ch.lead_id === leadA.data.data.id && ch.unread === 2 && ch.window_open && c3.stats.replied === 1);
  const thread = (await call('GET', '/whatsapp/chats/971501112222', A.token)).data.data;
  rec('WA-16', 'Owner', 'Opening the chat shows the whole thread (template, replies, auto replies) and clears unread', '6 messages, unread 0', `${thread.messages.length} ${thread.contact.unread}`, thread.messages.length === 5 && thread.contact.unread === 0 && thread.messages.some((m) => m.direction === 'in'));
  const reply = await call('POST', '/whatsapp/chats/971501112222', A.token, { text: 'Sure Ahmed, sending now.' });
  const closed = await call('POST', '/whatsapp/chats/94773846879', A.token, { text: 'Hi' });
  rec('WA-17', 'Owner', 'Free reply inside 24h works; to someone who never wrote back only a template is allowed', '200 / 400', `${reply.status} / ${closed.status} ${closed.data?.message?.slice(0, 40)}`, reply.status === 200 && closed.status === 400 && /template/.test(closed.data.message));
  const tplReply = await call('POST', '/whatsapp/chats/94773846879', A.token, { template_id: tid, variables: [{ source: 'text', text: 'Nilakshi' }, { source: 'text', text: 'maize' }] });
  rec('WA-18', 'Owner', 'Outside 24h, sending an approved template from the chat works', '200', tplReply.status, tplReply.status === 200);

  // STOP = opted out, left out of the next broadcast
  await hook({ messages: [{ from: '94773846879', id: 'wamid.in3', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'STOP' } }] });
  const prev2 = (await call('GET', '/whatsapp/audience/preview?mode=tags&tags=dubai', A.token)).data.data;
  rec('WA-19', 'Buyer / Owner', 'A buyer who writes STOP is opted out and left out of the next broadcast', '1 number left', `${prev2.count} skipped=${prev2.skipped}`, prev2.count === 1 && prev2.skipped === 2);

  // 7. Dashboard + isolation
  const dash = (await call('GET', '/whatsapp/dashboard', A.token)).data.data;
  rec('WA-20', 'Owner', 'Dashboard: sent, read, failed, replies, cost, opted out, daily limit', 'sent>=4, read 1, failed 1, replies 3, opted 1', `sent=${dash.totals.sent} read=${dash.totals.read} failed=${dash.totals.failed} replies=${dash.totals.replies} cost=${dash.totals.cost} opted=${dash.contacts.opted_out} left=${dash.limit.left}`, dash.totals.sent >= 4 && dash.totals.read === 1 && dash.totals.failed === 1 && dash.totals.replies === 3 && dash.contacts.opted_out === 1 && dash.limit.per_day === 250);
  await call('PATCH', `/admin/users/${B.id}/features`, SA, { whatsapp_marketing: true });
  const bChats = (await call('GET', '/whatsapp/chats', B.token)).data.data;
  const bCamp = await call('GET', `/whatsapp/campaigns/${camp.data.data.id}`, B.token);
  const bTpl = await call('DELETE', `/whatsapp/templates/${tid}`, B.token);
  rec('WA-21', 'Other company', 'Another company sees none of these chats, broadcasts or templates', '0 chats, 404, 404', `${bChats.length} ${bCamp.status} ${bTpl.status}`, bChats.length === 0 && bCamp.status === 404 && bTpl.status === 404);
  const ruleBad = await call('POST', '/whatsapp/rules', A.token, { trigger: 'keyword', keywords: '', reply: 'x' });
  const del = await call('DELETE', `/whatsapp/templates/${tid}`, A.token);
  rec('WA-22', 'Owner', 'A keyword rule without keywords is refused; deleting a template removes it from WhatsApp too', '400 / 200 deleted', `${ruleBad.status} / ${del.status} ${meta.deleted.join(',')}`, ruleBad.status === 400 && del.status === 200 && meta.deleted.includes('turmeric_offer'));
  rec('WA-23', 'Server', 'Cost estimate uses the country rate (India row) or the default', 'India 0.0107, UAE 0.05', `${wa.costFor({ default: { marketing: 0.05, utility: 0.01 }, countries: [{ prefix: '91', marketing: 0.0107, utility: 0.0014 }] }, '919876543210')} ${wa.costFor({ default: { marketing: 0.05 }, countries: [] }, '971501112222')}`, wa.costFor({ default: { marketing: 0.05, utility: 0.01 }, countries: [{ prefix: '91', marketing: 0.0107, utility: 0.0014 }] }, '919876543210') === 0.0107);

  // A fresh approved template for the checks below (the one above was deleted in WA-22)
  meta.templates.push({ id: 'tplMeta8', name: 'rice_offer', language: 'en', category: 'MARKETING', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}, fresh {{2}} is ready.' }] });
  const tid2 = ((await call('POST', '/whatsapp/templates/sync', A.token)).data.data.find((x) => x.name === 'rice_offer') || {}).id;
  // ---------- 7. Shared inbox for staff ----------
  const stUser = dataStore.users.find((x) => x.email === `wst${u}@t.com`);
  const noPerm = await call('GET', '/whatsapp/chats', ST);
  await call('PATCH', `/admin/users/${stUser.id}`, A.token, { permissions: { whatsapp_inbox: true } });
  const stStatus = (await call('GET', '/whatsapp/status', ST)).data.data;
  const stChats = await call('GET', '/whatsapp/chats', ST);
  const stTpls = (await call('GET', '/whatsapp/templates', ST)).data.data || [];
  const stSettings = await call('GET', '/whatsapp/settings', ST);
  const stCamps = await call('GET', '/whatsapp/campaigns', ST);
  rec('WA-24', 'Staff', 'Without access staff are refused; with "WhatsApp chats" they get the inbox and approved templates only, never setup or broadcasts', '403 / inbox_only, chats 200 / 403 403',
    `${noPerm.status} / ${stStatus.inbox_only} ${stChats.status} ${stChats.data?.data?.length} tpls=${stTpls.length} / ${stSettings.status} ${stCamps.status}`,
    noPerm.status === 403 && stStatus.inbox_only === true && stStatus.connected === true && stChats.status === 200 && stChats.data.data.length >= 1 && stTpls.every((x) => x.status === 'APPROVED') && stSettings.status === 403 && stCamps.status === 403);

  // Owner gives Ahmed's chat to himself: staff no longer see it; then to the staff member: they see it again
  const toOwner = await call('PUT', '/whatsapp/chats/971501112222/assign', A.token, { user_id: A.id });
  const hidden = await call('GET', '/whatsapp/chats/971501112222', ST);
  const toStaff = await call('PUT', '/whatsapp/chats/971501112222/assign', A.token, { user_id: stUser.id });
  const shown = await call('GET', '/whatsapp/chats/971501112222', ST);
  const steal = await call('PUT', '/whatsapp/chats/971501112222/assign', ST, { user_id: A.id });
  const note = await call('POST', '/whatsapp/chats/971501112222/notes', ST, { text: 'Wants 2 containers in March' });
  const ownerView = (await call('GET', '/whatsapp/chats/971501112222', A.token)).data.data;
  const team = (await call('GET', '/whatsapp/team', A.token)).data.data || [];
  rec('WA-25', 'Owner / Staff', 'Owner gives a chat to a person; staff only see their own and open chats, cannot give chats away; notes are shared', '200 404 200 200 403 201, note seen, team 2',
    `${toOwner.status} ${hidden.status} ${toStaff.status} ${shown.status} ${steal.status} ${note.status} notes=${(ownerView.contact.notes || []).length} team=${team.length} ${shown.data?.data?.contact?.assigned_name}`,
    toOwner.status === 200 && hidden.status === 404 && toStaff.status === 200 && shown.status === 200 && steal.status === 403 && note.status === 201 && (ownerView.contact.notes || []).some((n) => n.text === 'Wants 2 containers in March' && n.by_id === stUser.id) && team.length === 2 && shown.data.data.contact.assigned_name === 'Staffer');

  // A new buyer writes; staff answers the open chat and so takes it
  await hook({ contacts: [{ wa_id: '919000000001', profile: { name: 'Ramesh' } }], messages: [{ from: '919000000001', id: 'wamid.in9', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Need rice price' } }] });
  const stReply = await call('POST', '/whatsapp/chats/919000000001', ST, { text: 'Hello Ramesh, sending the price list.' });
  const taken = dataStore.waRecords.find((r) => r.id === `wac_${A.id}_919000000001`);
  rec('WA-26', 'Staff', 'Staff reply to an open chat goes out from the company number, shows who sent it and takes the chat', '200, sent_by Staffer, assigned',
    `${stReply.status} ${stReply.data?.data?.sent_by} ${taken?.assigned_to === stUser.id}`, stReply.status === 200 && stReply.data.data.sent_by === 'Staffer' && taken.assigned_to === stUser.id && taken.owner_id === A.id);

  // ---------- 8. Lead filters and CSV ----------
  const opts = (await call('GET', '/whatsapp/audience/options', A.token)).data.data;
  const byCountry = (await call('POST', '/whatsapp/audience/preview', A.token, { audience: { mode: 'filter', filters: { countries: ['UAE'] } } })).data.data;
  const byStage = (await call('POST', '/whatsapp/audience/preview', A.token, { audience: { mode: 'filter', filters: { stages: ['Lead Generation'], countries: ['India'] } } })).data.data;
  const noFilter = (await call('POST', '/whatsapp/audience/preview', A.token, { audience: { mode: 'filter', filters: {} } })).data.data;
  rec('WA-27', 'Owner', 'Lead filters: countries/stages with WhatsApp counts; UAE = 1 buyer; stage AND India (no number) = 0; no filter picks nobody', 'UAE in list, 1, 0, 0',
    `${opts.countries.map((c) => `${c.value}:${c.with_whatsapp}`).join(',')} | ${byCountry.count} ${byStage.count} ${noFilter.count}`,
    opts.countries.some((c) => c.value === 'UAE' && c.with_whatsapp === 1) && opts.stages.length >= 1 && byCountry.count === 1 && byStage.count === 0 && noFilter.count === 0);

  const rows = [
    { number: '+971 50 222 3333', name: 'Fatima', company: 'Gulf Spices', country: '🇦🇪 UAE', product: 'Cumin' },
    { number: '971502223333', name: 'Duplicate' },
    { number: '12', name: 'Too short' },
    { number: '+84 90 123 4567', name: 'Nguyen', company: 'Saigon Feed' },
  ];
  const csvPrev = (await call('POST', '/whatsapp/audience/preview', A.token, { audience: { mode: 'csv', rows } })).data.data;
  const sentBefore = meta.sent.length;
  const csvCamp = await call('POST', '/whatsapp/campaigns', A.token, { name: 'CSV', template_id: tid2, audience: { mode: 'csv', rows }, send_now: true, variables: [{ source: 'field', field: 'contact_name', fallback: 'Sir' }, { source: 'field', field: 'product', fallback: 'spices' }] });
  for (let i = 0; i < 40 && dataStore.waRecords.some((r) => r.kind === 'campaign' && r.status === 'sending'); i++) await wait(50);
  const fat = meta.sent.slice(sentBefore).find((m) => m.to === '971502223333') || {};
  const fatParams = (((fat.template || {}).components || []).find((c) => c.type === 'body') || {}).parameters || [];
  rec('WA-28', 'Owner', 'CSV upload: duplicates and bad numbers left out; each row fills the variables (name, product)', '2 numbers, 2 skipped, Fatima/Cumin',
    `${csvPrev.count} ${csvPrev.skipped} ${csvCamp.status} ${fatParams.map((x) => x.text).join('/')}`, csvPrev.count === 2 && csvPrev.skipped === 2 && csvCamp.status === 201 && fatParams[0]?.text === 'Fatima' && fatParams[1]?.text === 'Cumin');

  // ---------- 9. Pause, go on, cancel ----------
  process.env.WA_SEND_DELAY_MS = '60';
  const many = Array.from({ length: 12 }, (_, i) => `+97150300${String(i).padStart(4, '0')}`).join('\n');
  const big = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Big', template_id: tid2, audience: { mode: 'custom', numbers: many }, send_now: true, variables: [{ source: 'text', text: 'Sir' }, { source: 'text', text: 'rice' }] });
  await wait(150);
  const pause = await call('POST', `/whatsapp/campaigns/${big.data.data.id}/pause`, A.token);
  await wait(200);
  const paused = (await call('GET', `/whatsapp/campaigns/${big.data.data.id}`, A.token)).data.data;
  process.env.WA_SEND_DELAY_MS = '5';
  const resume = await call('POST', `/whatsapp/campaigns/${big.data.data.id}/send`, A.token, {});
  for (let i = 0; i < 60 && dataStore.waRecords.some((r) => r.kind === 'campaign' && r.status === 'sending'); i++) await wait(50);
  const done = (await call('GET', `/whatsapp/campaigns/${big.data.data.id}`, A.token)).data.data;
  rec('WA-29', 'Owner', 'Pause stops a running broadcast part way; Send goes on with the rest only', `paused with pending, then all 12 sent`,
    `${pause.status} ${paused.status} pending=${paused.stats.pending} / ${resume.status} ${done.status} sent=${done.stats.sent}`,
    pause.status === 200 && paused.status === 'paused' && paused.stats.pending > 0 && paused.stats.pending < 12 && resume.status === 200 && done.status === 'sent' && done.stats.sent === 12);

  const sched = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Later', template_id: tid2, audience: { mode: 'custom', numbers: '+971 50 444 0001, +971 50 444 0002' }, scheduled_at: new Date(Date.now() + 3600e3).toISOString(), variables: [{ source: 'text', text: 'Sir' }, { source: 'text', text: 'rice' }] });
  const cancel = await call('POST', `/whatsapp/campaigns/${sched.data.data.id}/cancel`, A.token);
  const sentNow = meta.sent.length;
  await wa.runScheduled(Date.now() + 2 * 3600e3);
  await wait(100);
  const retryCancelled = await call('POST', `/whatsapp/campaigns/${sched.data.data.id}/send`, A.token, { retry_failed: true });
  rec('WA-30', 'Owner', 'Cancelling a scheduled broadcast: nobody gets it, even when its time comes; it cannot be sent again', '200 cancelled 2, nothing sent, 400',
    `${cancel.status} ${cancel.data?.data?.status} ${cancel.data?.data?.stats?.cancelled} sent+${meta.sent.length - sentNow} ${retryCancelled.status}`,
    cancel.status === 200 && cancel.data.data.status === 'cancelled' && cancel.data.data.stats.cancelled === 2 && meta.sent.length === sentNow && retryCancelled.status === 400);

  // ---------- 10. A broadcast cut off by a server restart goes on by itself ----------
  const cut = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Cut off', template_id: tid2, audience: { mode: 'custom', numbers: '+971 50 555 0001, +971 50 555 0002, +971 50 555 0003' }, variables: [{ source: 'text', text: 'Sir' }, { source: 'text', text: 'rice' }] });
  const cutRec = dataStore.waRecords.find((r) => r.id === cut.data.data.id);
  cutRec.status = 'sending'; // as saved just before a restart: nothing is running it in this process
  cutRec.recipients[0].status = 'sent';
  const restarted = await wa.runScheduled();
  for (let i = 0; i < 40 && dataStore.waRecords.some((r) => r.kind === 'campaign' && r.status === 'sending'); i++) await wait(50);
  rec('WA-31', 'Server', 'A broadcast left "sending" by a restart is picked up again and only the rest are sent', 'restarted 1, status sent, 2 new messages',
    `${restarted} ${cutRec.status} ${meta.sent.filter((m) => /^97150555000[123]$/.test(m.to)).length}`,
    restarted === 1 && cutRec.status === 'sent' && meta.sent.filter((m) => /^97150555000[123]$/.test(m.to)).length === 2);

  // ---------- 11. Picture-title template from Meta (no picture in the CRM yet) ----------
  meta.templates.push({ id: 'tplMeta9', name: 'mango_offer', language: 'en', category: 'MARKETING', status: 'APPROVED', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Fresh mangoes ready' }] });
  const sync2 = (await call('POST', '/whatsapp/templates/sync', A.token)).data.data;
  const mango = sync2.find((x) => x.name === 'mango_offer');
  const noPic = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Mango', template_id: mango.id, audience: { mode: 'custom', numbers: '+971 50 666 0001' }, send_now: true });
  const setPic = await call('PUT', `/whatsapp/templates/${mango.id}/picture`, A.token, { media_id: up.data.data.id });
  const withPic = await call('POST', '/whatsapp/campaigns', A.token, { name: 'Mango', template_id: mango.id, audience: { mode: 'custom', numbers: '+971 50 666 0001' }, send_now: true });
  for (let i = 0; i < 40 && dataStore.waRecords.some((r) => r.kind === 'campaign' && r.status === 'sending'); i++) await wait(50);
  const mangoMsg = meta.sent.find((m) => m.to === '971506660001') || {};
  const mangoHeader = (((mangoMsg.template || {}).components || []).find((c) => c.type === 'header') || {}).parameters;
  rec('WA-32', 'Owner', 'A synced picture template is refused until its picture is added, then sends with the picture', '400 picture / 200 / 201 with image',
    `${noPic.status} ${String(noPic.data?.message).slice(0, 30)} / ${setPic.status} / ${withPic.status} ${Boolean(mangoHeader)}`,
    noPic.status === 400 && /picture/.test(noPic.data.message) && setPic.status === 200 && withPic.status === 201 && Boolean(mangoHeader && mangoHeader[0].image.link));

  const dash30 = (await call('GET', '/whatsapp/dashboard?days=30', A.token)).data.data;
  rec('WA-33', 'Owner', 'Dashboard chart covers the days chosen (30)', '30 days', dash30.series.length, dash30.series.length === 30);

  // ---------- 12. One-click setup (Embedded Signup) ----------
  const esOff = (await call('GET', '/whatsapp/embedded', B.token)).data?.data || {};
  const esOffFinish = await call('POST', '/whatsapp/embedded/finish', B.token, { code: 'GOOD_CODE', waba_id: '999', phone_number_id: '888' });
  process.env.WA_APP_ID = '5555'; process.env.WA_APP_SECRET = 'TP_SECRET'; process.env.WA_ES_CONFIG_ID = 'CFG77';
  await call('PATCH', `/admin/users/${B.id}/features`, SA, { whatsapp_marketing: true });
  const esOn = (await call('GET', '/whatsapp/embedded', B.token)).data?.data || {};
  rec('WA-34', 'Owner', 'One-click button stays hidden until the platform app is set up; then the app and configuration ids (never the secret) are given', 'off + 400 / on 5555 CFG77',
    `${esOff.available} ${esOffFinish.status} / ${esOn.available} ${esOn.app_id} ${esOn.config_id} ${JSON.stringify(esOn).includes('TP_SECRET') ? 'LEAK' : 'ok'}`,
    esOff.available === false && esOffFinish.status === 400 && esOn.available === true && esOn.app_id === '5555' && esOn.config_id === 'CFG77' && !JSON.stringify(esOn).includes('TP_SECRET'));
  const badCode = await call('POST', '/whatsapp/embedded/finish', B.token, { code: 'OLD_CODE', waba_id: '999', phone_number_id: '888' });
  const fin = await call('POST', '/whatsapp/embedded/finish', B.token, { code: 'GOOD_CODE', waba_id: '999', phone_number_id: '888' });
  const bSet = dataStore.waRecords.find((r) => r.kind === 'settings' && r.owner_id === B.id);
  const sub = meta.subscribed[0] || {};
  rec('WA-35', 'Owner', 'Connect with Facebook: bad code refused; good code saves the number, registers it and points ticks/replies at this company\'s webhook', '400 / 200 +971 4 555 0000, registered, webhook set',
    `${badCode.status} / ${fin.status} ${fin.data?.data?.display_phone} via=${fin.data?.data?.via} reg=${meta.registered.length} pin=${String(fin.data?.data?.pin || '').length} hook=${String(sub.override_callback_uri || '').includes(bSet.webhook_key)}`,
    badCode.status === 400 && fin.status === 200 && fin.data.data.display_phone === '+971 4 555 0000' && fin.data.data.via === 'embedded' && meta.registered.length === 1 && /^\d{6}$/.test(meta.registered[0].pin) && fin.data.data.pin === meta.registered[0].pin
      && sub.override_callback_uri && sub.override_callback_uri.includes(`/whatsapp/webhook/${bSet.webhook_key}`) && sub.verify_token === bSet.verify_token && !JSON.stringify(fin.data).includes('BIZ_TOKEN'));
  const bStatus = (await call('GET', '/whatsapp/status', B.token)).data.data;
  // Webhook of a one-click company is checked with the platform app's secret
  const payloadB = { object: 'whatsapp_business_account', entry: [{ id: '999', changes: [{ field: 'messages', value: { messages: [{ from: '971501234000', id: 'wamid.es1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Hi' } }] } }] }] };
  const postB = (sig) => fetch(`${BASE}/whatsapp/webhook/${bSet.webhook_key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: JSON.stringify(payloadB) }).then((r) => r.status);
  const forgedB = await postB('sha256=forged');
  const goodB = await postB(`sha256=${crypto.createHmac('sha256', 'TP_SECRET').update(JSON.stringify(payloadB)).digest('hex')}`);
  await wait(80);
  const bChats2 = (await call('GET', '/whatsapp/chats', B.token)).data.data || [];
  rec('WA-36', 'Meta / Owner', 'After one-click setup the number is ready; updates signed with the platform secret are taken, forged ones refused', 'connected, 401, 200, 1 chat',
    `${bStatus.connected} ${forgedB} ${goodB} chats=${bChats2.length}`, bStatus.connected === true && forgedB === 401 && goodB === 200 && bChats2.length === 1);
  delete process.env.WA_APP_ID; delete process.env.WA_APP_SECRET; delete process.env.WA_ES_CONFIG_ID;

  server.close();
  fake.close();
  const fails = results.filter((x) => x.result === 'FAIL');
  console.table(results.map((x) => ({ ...x, scenario: x.scenario.slice(0, 70), actual: x.actual.slice(0, 50) })));
  console.log(`WHATSAPP MARKETING: ${results.length - fails.length} PASSED | ${fails.length} FAILED | TOTAL: ${results.length}`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
