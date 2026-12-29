/**
 * Tests: Lead Sources (IndiaMART Pull + Push, TradeIndia, any-tool webhook, assignment, duplicates, report)
 * against FAKE IndiaMART and TradeIndia servers. No real portal account is used.
 *   node src/scripts/lead-sources-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'lead_sources_test_secret';

const http = require('http');

const IM_KEY = 'mRyxEbpv4n7GTPeq43OO7lmEq1HNnTA=';
const im = { calls: [], mode: 'ok' };
const ti = { calls: [] };
const imLead = (id, extra = {}) => ({
  UNIQUE_QUERY_ID: String(id), QUERY_TYPE: 'W', QUERY_TIME: '2026-12-29 11:17:14', SENDER_NAME: 'Ahmed Khan', SENDER_MOBILE: '+91-9811122233',
  SENDER_EMAIL: 'ahmed@gulfspice.example', SUBJECT: 'Requirement for Turmeric Powder', SENDER_COMPANY: 'Gulf Spice Trading', SENDER_ADDRESS: 'Deira',
  SENDER_CITY: 'Dubai', SENDER_STATE: 'Dubai', SENDER_PINCODE: '', SENDER_COUNTRY_ISO: 'AE', QUERY_PRODUCT_NAME: 'Turmeric Powder',
  QUERY_MESSAGE: 'Need 20 MT per month,\\nCIF Jebel Ali', QUERY_MCAT_NAME: 'Turmeric', ...extra,
});
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(typeof obj === 'string' ? obj : JSON.stringify(obj)); };
  if (url.pathname === '/wservce/crm/crmListing/v2/') {
    im.calls.push(Object.fromEntries(url.searchParams));
    if (url.searchParams.get('glusr_crm_key') !== IM_KEY) return send(200, { CODE: 401, STATUS: 'FAILURE', MESSAGE: 'Invalid key' });
    if (im.mode === 'empty') return send(200, { CODE: 204, STATUS: 'FAILURE', MESSAGE: 'There are no leads in the given time duration.' });
    if (im.mode === 'wait') return send(200, { CODE: 429, STATUS: 'FAILURE', MESSAGE: 'Please try again after 5 minutes.' });
    return send(200, { CODE: 200, STATUS: 'SUCCESS', TOTAL_RECORDS: 2, RESPONSE: [imLead(1001), imLead(1002, { SENDER_NAME: 'Priya Sharma', SENDER_MOBILE: '+91-9000011111', SENDER_EMAIL: 'priya@agro.example', SENDER_COMPANY: '', SENDER_COUNTRY_ISO: 'IN', QUERY_PRODUCT_NAME: 'Red Chilli' })] });
  }
  if (url.pathname === '/utils/my_inquiry.html') {
    ti.calls.push(Object.fromEntries(url.searchParams));
    if (url.searchParams.get('key') !== 'TIKEY9') return send(200, '"Invalid key"');
    if (url.searchParams.get('page_no') !== '1') return send(200, []);
    return send(200, [{ rfi_id: 'T-55', sender_name: 'John Lee', sender_co: 'Lee Foods Pte', sender_mobile: '6591234567', sender_email: 'john@leefoods.example', sender_country: 'Singapore', product_name: 'Maize', subject: 'Maize enquiry', message: '5 containers', generated_date: '2026-12-29', generated_time: '10:00:00' }]);
  }
  return send(404, { error: 'fake: ' + req.url });
});

const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const u = Date.now();

(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.INDIAMART_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  process.env.TRADEINDIA_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const ls = require('../controllers/leadSources.controller');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;
  const BASE = `${ORIGIN}/api/v1`;
  const call = async (method, path, token, body, headers = {}) => {
    const res = await fetch(path.startsWith('http') ? path : BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  const reg = async (name) => {
    const r = await call('POST', '/auth/register', null, { name, email: `${name.toLowerCase()}${u}@t.com`, password: 'Owner123', company_name: `${name} Exports` });
    return { token: r.data.data.token, id: r.data.data.user.id };
  };
  const A = await reg('Ravi');
  const B = await reg('Bina');
  const st = (await call('POST', '/admin/users', A.token, { name: 'Sona', email: `sona${u}@t.com`, password: 'Staff123' })).data.data;
  const ST = (await call('POST', '/auth/login', null, { email: `sona${u}@t.com`, password: 'Staff123' })).data.data.token;
  const leadsOf = async (token) => { const r = await call('GET', '/leads', token); const d = r.data?.data; return Array.isArray(d) ? d : d?.leads || d?.items || []; };
  // Routes are relative to /api/v1 but the public links are full URLs; make them reachable on this test server
  const local = (url) => url.replace(/^https?:\/\/[^/]+/, ORIGIN);

  // 1. Owner only
  const stNo = await call('GET', '/lead-sources', ST);
  const s0 = await call('GET', '/lead-sources', A.token);
  const sd = s0.data?.data || {};
  rec('LS-01', 'Owner / Staff', 'Only the owner opens Lead Sources; the owner gets a private webhook link and an IndiaMART push link', '403 / 200 + 2 links', `${stNo.status} / ${s0.status} ${Boolean(sd.webhook_url)} ${Boolean(sd.indiamart?.push_url)}`, stNo.status === 403 && s0.status === 200 && /\/lead-sources\/in\//.test(sd.webhook_url) && /\/lead-sources\/push\/indiamart\//.test(sd.indiamart.push_url));

  // 2. Any-tool webhook: JSON from a website form
  const hook = local(sd.webhook_url);
  const w1 = await call('POST', hook, null, { name: 'Maria Lopez', company: 'Lopez Imports SA', phone: '+34 611 222 333', email: 'maria@lopez.example', country: 'ES', product: 'Ginger', message: 'Price for 2 containers?', source: 'Website' });
  let leads = await leadsOf(A.token);
  const maria = leads.find((l) => l.name === 'Lopez Imports SA');
  rec('LS-02', 'Website form', 'A lead posted to the webhook becomes a lead: source Website, follow-up today, remark with the message', 'created, source Website', `${w1.status} ${w1.data?.created} src=${maria?.source} fu=${Boolean(maria?.follow_up_date)} remark=${/2 containers/.test(maria?.today_remarks || '')}`, w1.status === 200 && w1.data.created === 1 && maria && maria.source === 'Website' && maria.follow_up_date && /2 containers/.test(maria.today_remarks) && maria.contact_person === 'Maria Lopez');

  // 3. Same phone again -> remark on the existing lead, not a new one
  const w2 = await call('POST', hook, null, { full_name: 'Maria L', mobile: '611222333', message: 'Any update on price?' });
  leads = await leadsOf(A.token);
  const mariaAgain = leads.filter((l) => /Lopez/.test(l.name));
  const m2 = mariaAgain[0] || {};
  rec('LS-03', 'Website form', 'The same buyer (same phone) again adds a remark to the existing lead instead of a duplicate', 'merged, still 1 lead', `${w2.data?.merged} leads=${mariaAgain.length} remarks=${(m2.previous_remarks || []).length}`, w2.data?.merged === 1 && mariaAgain.length === 1 && (m2.previous_remarks || []).length === 2);

  // 4. Form-encoded post (Pabbly / Google forms) + Facebook-style field_data + empty lead refused
  const w3 = await fetch(hook + '?source=Google%20Ads', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'first_name=Raj&last_name=Patel&phone_number=9123456780&requirement=Rice%20DDGS' }).then((r) => r.json());
  const w4 = await call('POST', hook, null, { field_data: [{ name: 'full_name', values: ['Omar Said'] }, { name: 'email', values: ['omar@said.example'] }, { name: 'company_name', values: ['Said Trading'] }] });
  const w5 = await call('POST', hook, null, { hello: 'world' });
  leads = await leadsOf(A.token);
  const raj = leads.find((l) => l.contact_person === 'Raj Patel');
  rec('LS-04', 'Any tool', 'Form posts and Facebook-style field_data both work; a post with no name/phone/email is skipped', 'created / created / skipped', `${w3.created} src=${raj?.source} / ${w4.data?.created} / ${w5.data?.skipped}`, w3.created === 1 && raj && raj.source === 'Google Ads' && raj.product === 'Rice DDGS' && w4.data.created === 1 && w5.data.skipped === 1);

  // 5. A wrong link is refused; another company never sees these leads
  const bad = await call('POST', `${BASE}/lead-sources/in/not-a-real-key`, null, { name: 'x', phone: '9999999999' });
  const bLeads = await leadsOf(B.token);
  rec('LS-05', 'Security', 'A wrong link gets 404; company B sees none of company A\'s webhook leads', '404, 0 leaked', `${bad.status} leaked=${bLeads.filter((l) => /Lopez|Said|Patel/.test(`${l.name} ${l.contact_person}`)).length}`, bad.status === 404 && !bLeads.some((l) => /Lopez|Said|Patel/.test(`${l.name} ${l.contact_person}`)));

  // 6. IndiaMART Pull: bad key refused, good key fetches 2 enquiries
  const badKey = await call('PUT', '/lead-sources/indiamart', A.token, { key: 'short', enabled: true });
  const wrongKey = await call('PUT', '/lead-sources/indiamart', A.token, { key: 'WRONGKEYWRONGKEYWRONGKEY12345=', enabled: true });
  const chkWrong = await call('POST', '/lead-sources/indiamart/check', A.token);
  const afterWrong = (await call('GET', '/lead-sources', A.token)).data.data.indiamart;
  rec('LS-06', 'Owner / IndiaMART', 'A malformed key is refused; a key IndiaMART rejects shows the reason and is switched off', '400 / 400, enabled=false', `${badKey.status} / ${chkWrong.status} "${chkWrong.data?.message}" enabled=${afterWrong.enabled}`, badKey.status === 400 && wrongKey.status === 200 && chkWrong.status === 400 && /Invalid key/.test(chkWrong.data.message) && afterWrong.enabled === false);

  // Assign every new lead to the staff member
  const asg = await call('PUT', '/lead-sources/assign', A.token, { mode: 'user', user_id: st.id });
  dataStore.waRecords.find((r) => r.kind === 'lead_sources' && r.owner_id === A.id).providers.indiamart.last_pull_at = null; // skip the 5-minute wait in the test
  const good = await call('PUT', '/lead-sources/indiamart', A.token, { key: IM_KEY, enabled: true });
  const chk = await call('POST', '/lead-sources/indiamart/check', A.token);
  const imCall = im.calls[im.calls.length - 1] || {};
  leads = await leadsOf(A.token);
  const gulf = leads.find((l) => l.name === 'Gulf Spice Trading');
  const priya = leads.find((l) => l.contact_person === 'Priya Sharma');
  rec('LS-07', 'IndiaMART Pull', 'With the right key, IndiaMART enquiries become leads (company, country name, product, message) with IST time window', '2 created, Dubai / UAE', `${asg.status} ${good.status} ${chk.status} created=${chk.data?.data?.result?.created} ${gulf?.country} ${gulf?.product} window=${imCall.start_time}..${imCall.end_time}`, asg.status === 200 && good.status === 200 && chk.status === 200 && chk.data.data.result.created === 2 && gulf && gulf.country === 'United Arab Emirates' && gulf.product === 'Turmeric Powder' && /Need 20 MT per month/.test(gulf.today_remarks) && gulf.source === 'IndiaMART' && priya && priya.name === 'Priya Sharma' && /^\d{2}-[A-Z][a-z]{2}-\d{4}\d{2}:\d{2}:\d{2}$/.test(imCall.start_time || ''));

  const stLeads = await leadsOf(ST);
  const note = dataStore.notifications.find((n) => n.target_user_id === st.id && /New lead from IndiaMART/.test(n.title));
  rec('LS-08', 'Staff', 'Assigned to the staff member: Sona sees the IndiaMART lead and gets a bell notification', 'visible + note', `${stLeads.some((l) => l.name === 'Gulf Spice Trading')} note=${Boolean(note)} assigned=${gulf?.assigned_to === st.id}`, stLeads.some((l) => l.name === 'Gulf Spice Trading') && Boolean(note) && gulf.assigned_to === st.id);

  // 7. 5-minute rule, then the same enquiries again = no duplicates
  const tooSoon = await call('POST', '/lead-sources/indiamart/check', A.token);
  const recA = dataStore.waRecords.find((r) => r.kind === 'lead_sources' && r.owner_id === A.id);
  recA.providers.indiamart.next_pull_ms = 0;
  await ls._internal.tick();
  leads = await leadsOf(A.token);
  rec('LS-09', 'IndiaMART Pull', '"Fetch now" twice within 5 minutes is refused; the next automatic pull brings the same 2 enquiries without duplicates', '429, still 1 Gulf lead', `${tooSoon.status} gulf=${leads.filter((l) => l.name === 'Gulf Spice Trading').length} calls=${im.calls.length}`, tooSoon.status === 429 && leads.filter((l) => l.name === 'Gulf Spice Trading').length === 1 && im.calls.length >= 3);

  // 8. IndiaMART asks to wait / has nothing new: no error spam, next try later
  im.mode = 'wait'; recA.providers.indiamart.next_pull_ms = 0;
  await ls._internal.tick();
  const waitState = { ...recA.providers.indiamart };
  im.mode = 'empty'; recA.providers.indiamart.next_pull_ms = 0;
  await ls._internal.tick();
  rec('LS-10', 'IndiaMART Pull', '429 "try after 5 minutes" waits and stays on; 204 "no leads" is not an error', 'on, wait >5 min / no error', `on=${waitState.enabled} waitMin=${Math.round((waitState.next_pull_ms - Date.now()) / 60000)} err204="${recA.providers.indiamart.last_error}"`, waitState.enabled === true && waitState.next_pull_ms - Date.now() > 4 * 60000 && recA.providers.indiamart.last_error === '' && recA.providers.indiamart.enabled === true);

  // 9. IndiaMART Push to the push link: new enquiry and the wrapped format; always 200
  const pushUrl = local(sd.indiamart.push_url);
  const p1 = await call('POST', pushUrl, null, { CODE: 200, STATUS: 'SUCCESS', RESPONSE: imLead(2001, { SENDER_NAME: 'Chen Wei', SENDER_MOBILE: '+86-13800000000', SENDER_EMAIL: 'chen@wei.example', SENDER_COMPANY: 'Wei Foods Co', SENDER_COUNTRY_ISO: 'CN' }) });
  const p2 = await call('POST', pushUrl, null, { body: { CODE: 200, RESPONSE: imLead(2001, { SENDER_COMPANY: 'Wei Foods Co' }) } });
  leads = await leadsOf(A.token);
  rec('LS-11', 'IndiaMART Push', 'A pushed enquiry becomes a lead at once; the same enquiry pushed again is ignored; IndiaMART always gets 200', '200 / 200, 1 Wei lead', `${p1.status} ${p1.data?.STATUS} / ${p2.status} wei=${leads.filter((l) => l.name === 'Wei Foods Co').length}`, p1.status === 200 && p1.data.STATUS === 'SUCCESS' && p2.status === 200 && leads.filter((l) => l.name === 'Wei Foods Co').length === 1);

  // 10. TradeIndia via the pasted API link
  const tiBad = await call('PUT', '/lead-sources/tradeindia', A.token, { link: `https://www.tradeindia.com/utils/my_inquiry.html?userid=111&profile_id=222&key=WRONG`, enabled: true });
  const tiChkBad = await call('POST', '/lead-sources/tradeindia/check', A.token);
  const tiGood = await call('PUT', '/lead-sources/tradeindia', A.token, { link: `https://www.tradeindia.com/utils/my_inquiry.html?userid=111&profile_id=222&key=TIKEY9`, enabled: true });
  const tiChk = await call('POST', '/lead-sources/tradeindia/check', A.token);
  const tiCall = ti.calls[ti.calls.length - 1] || {};
  leads = await leadsOf(A.token);
  const lee = leads.find((l) => l.name === 'Lee Foods Pte');
  rec('LS-12', 'TradeIndia', 'TradeIndia: the pasted API link fills User ID / Profile ID / Key; a wrong key is reported; the right one imports the enquiry', 'error, then 1 created', `${tiBad.status} ${tiChkBad.status} / ${tiGood.status} ${tiChk.status} created=${tiChk.data?.data?.result?.created} ${lee?.source} uid=${tiCall.userid} pid=${tiCall.profile_id}`, tiBad.status === 200 && tiChkBad.status === 400 && tiGood.status === 200 && tiChk.status === 200 && tiChk.data.data.result.created === 1 && lee && lee.source === 'TradeIndia' && tiCall.userid === '111' && tiCall.profile_id === '222');

  // 11. Keys never come back to the browser; disconnect clears them
  const view = (await call('GET', '/lead-sources', A.token)).data.data;
  const json = JSON.stringify(view);
  const dis = await call('POST', '/lead-sources/tradeindia/disconnect', A.token);
  const recAfter = dataStore.waRecords.find((r) => r.kind === 'lead_sources' && r.owner_id === A.id);
  rec('LS-13', 'Security', 'Saved keys are encrypted and never sent back to the browser; disconnect deletes the key', 'no key in view, key cleared', `leak=${json.includes(IM_KEY) || json.includes('TIKEY9')} enc=${String(recAfter.providers.indiamart.key_enc || '').includes(IM_KEY)} dis=${dis.status} tiKey=${Boolean(recAfter.providers.tradeindia.key_enc)}`, !json.includes(IM_KEY) && !json.includes('TIKEY9') && !String(recAfter.providers.indiamart.key_enc).includes(IM_KEY) && dis.status === 200 && !recAfter.providers.tradeindia.key_enc);

  // 12. Test lead button, round robin, new link
  await call('PUT', '/lead-sources/assign', A.token, { mode: 'round_robin' });
  const tl = await call('POST', '/lead-sources/webhook/test', A.token);
  const rot = await call('POST', '/lead-sources/webhook/rotate', A.token);
  const oldLink = await call('POST', hook, null, { name: 'Late Buyer', phone: '9555555555' });
  rec('LS-14', 'Owner', '"Send test lead" adds a sample lead; a new link replaces the old one (old link stops working)', 'created / new link / 404', `${tl.status} ${tl.data?.data?.result?.created} / ${rot.data?.data?.webhook_url !== sd.webhook_url} / ${oldLink.status}`, tl.status === 200 && tl.data.data.result.created === 1 && rot.data.data.webhook_url !== sd.webhook_url && oldLink.status === 404);

  // 13. Report by source
  const rp = (await call('GET', '/lead-sources/report?days=30', A.token)).data?.data || {};
  const row = (s) => (rp.rows || []).find((r) => r.source === s) || {};
  rec('LS-15', 'Owner', 'Report: leads per source (IndiaMART 3, Website 1, TradeIndia 1) with won / conversion columns', 'IndiaMART 3', `IM=${row('IndiaMART').leads} Web=${row('Website').leads} TI=${row('TradeIndia').leads} conv=${row('IndiaMART').conversion}`, row('IndiaMART').leads === 3 && row('Website').leads === 1 && row('TradeIndia').leads === 1 && row('IndiaMART').conversion === 0);

  server.close();
  fake.close();
  const failedRows = results.filter((r) => r.result === 'FAIL');
  console.table(results.map((r) => ({ ...r, scenario: r.scenario.slice(0, 70), actual: r.actual.slice(0, 90) })));
  console.log(`LEAD SOURCES: ${results.length - failedRows.length} PASSED | ${failedRows.length} FAILED | TOTAL: ${results.length}`);
  process.exit(failedRows.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
