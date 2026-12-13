/**
 * Tests: platform emails through Resend (a FAKE Resend server, no real mail), sign-up email code,
 * forgot password, staff invite and password-changed notice.
 *   node src/scripts/email-auth-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'email_auth_test_secret';
process.env.SMTP_HOST = '';
delete process.env.RESEND_API_KEY;
delete process.env.REQUIRE_EMAIL_VERIFICATION;

const http = require('http');

const mails = [];
let resendDown = false;
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== 'Bearer re_test_key') return send(401, { name: 'validation_error', message: 'API key is invalid' });
    if (resendDown) return send(500, { message: 'down' });
    if (req.method === 'POST' && req.url === '/emails') { const m = JSON.parse(body); mails.push(m); return send(200, { id: `mail_${mails.length}` }); }
    return send(404, { message: 'no route' });
  });
});

const results = [];
const rec = (id, who, scenario, expected, actual, pass) => results.push({ id, who, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const u = Date.now();
const codeIn = (m) => ((m && m.text) || '').match(/Code: (\d{6})/)?.[1] || '';
const mailsTo = (email) => mails.filter((m) => m.to.includes(email));

(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.RESEND_API_BASE = `http://127.0.0.1:${fake.address().port}`;
  const app = require('../app');
  const { dataStore } = require('../repositories/dataStore');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, token, body) => {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  const register = (name) => call('POST', '/auth/register', null, { name, email: `${name.toLowerCase()}${u}@t.com`, password: 'Owner123', company_name: `${name} Exports` });

  // 1. No mail service: sign-up works as before, no code needed; forgot password says it is not available
  const plain = await register('Plain');
  const plainForgot = await call('POST', '/auth/forgot-password', null, { email: `plain${u}@t.com` });
  rec('EM-01', 'Owner', 'Without a mail service, sign-up needs no code and forgot password explains it is not available', '201 verified, 503',
    `${plain.status} ${plain.data?.data?.user?.email_verified} ${plainForgot.status}`, plain.status === 201 && plain.data.data.user.email_verified === true && plainForgot.status === 503);

  // 2. Resend on, codes not required yet: welcome mail goes through Resend from the CRM address
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.MAIL_FROM = 'Travel-Trade CRM <no-reply@travel-trade.co.in>';
  const w = await register('Wally');
  await wait(100);
  const welcome = mailsTo(`wally${u}@t.com`)[0] || {};
  rec('EM-02', 'Owner', 'With Resend, a new owner gets the welcome email from no-reply@travel-trade.co.in (no code while codes are off)', '201, welcome mail',
    `${w.status} ${w.data?.data?.user?.email_verified} "${welcome.subject}" from=${welcome.from}`, w.status === 201 && w.data.data.user.email_verified === true && /Welcome/.test(welcome.subject || '') && /travel-trade\.co\.in/.test(welcome.from || ''));

  // 3. Codes on: sign-up sends a code; until it is entered only /auth works
  process.env.REQUIRE_EMAIL_VERIFICATION = 'true';
  const v = await register('Vera');
  const VT = v.data?.data?.token;
  await wait(100);
  const codeMail = mailsTo(`vera${u}@t.com`).pop() || {};
  const code1 = codeIn(codeMail);
  const leadsBlocked = await call('GET', '/leads', VT);
  const me = await call('GET', '/auth/me', VT);
  rec('EM-03', 'Owner', 'With codes on, sign-up emails a 6-digit code; the CRM stays locked (only login pages) until it is entered', '201 unverified, code, 403 EMAIL_NOT_VERIFIED, /me 200',
    `${v.status} ${v.data?.data?.user?.email_verified} code=${code1.length} ${leadsBlocked.status} ${leadsBlocked.data?.code} me=${me.status} ${me.data?.data?.user?.email_verified}`,
    v.status === 201 && v.data.data.user.email_verified === false && code1.length === 6 && leadsBlocked.status === 403 && leadsBlocked.data.code === 'EMAIL_NOT_VERIFIED' && me.status === 200 && me.data.data.user.email_verified === false);
  const leak = JSON.stringify(me.data) + JSON.stringify(v.data) + JSON.stringify(dataStore.users.find((x) => x.email === `vera${u}@t.com`));
  rec('EM-04', 'Security', 'The code is never in any answer or on the saved user record', 'not found', leak.includes(code1) ? 'LEAK' : 'not found', !leak.includes(code1));

  const tooSoon = await call('POST', '/auth/verify-email/resend', VT);
  const wrong = await call('POST', '/auth/verify-email', VT, { code: code1 === '000000' ? '111111' : '000000' });
  const right = await call('POST', '/auth/verify-email', VT, { code: code1 });
  await wait(100);
  const leadsOpen = await call('GET', '/leads', VT);
  const reuse = await call('POST', '/auth/verify-email', VT, { code: code1 });
  const welcomeAfter = mailsTo(`vera${u}@t.com`).some((m) => /Welcome/.test(m.subject));
  rec('EM-05', 'Owner', 'New code only after a minute; wrong code refused; right code opens the CRM and sends the welcome', '429, 400, 200, leads 200, welcome',
    `${tooSoon.status} ${wrong.status} ${right.status} leads=${leadsOpen.status} welcome=${welcomeAfter} again=${reuse.status}`,
    tooSoon.status === 429 && wrong.status === 400 && right.status === 200 && leadsOpen.status === 200 && welcomeAfter && reuse.status === 200);

  // 4. Five wrong codes lock it
  const x = await register('Xena');
  const XT = x.data.data.token;
  let last = null;
  for (let i = 0; i < 5; i += 1) last = await call('POST', '/auth/verify-email', XT, { code: '00000' + i });
  await wait(100);
  const xCode = codeIn(mailsTo(`xena${u}@t.com`).pop());
  const afterLock = await call('POST', '/auth/verify-email', XT, { code: xCode });
  rec('EM-06', 'Security', 'After 5 wrong codes even the right one is refused until a new code is asked for', '400 Too many / 400',
    `${last.status} ${String(last.data?.message).slice(0, 25)} / ${afterLock.status}`, last.status === 400 && /Too many/.test(last.data.message) && afterLock.status === 400);

  // Existing accounts (no flag) are never locked out
  const old = dataStore.users.find((y) => y.email === `plain${u}@t.com`);
  const oldLogin = await call('POST', '/auth/login', null, { email: old.email, password: 'Owner123' });
  const oldLeads = await call('GET', '/leads', oldLogin.data?.data?.token);
  rec('EM-07', 'Owner', 'Accounts made before codes were switched on keep working without a code', 'verified, leads 200',
    `${oldLogin.data?.data?.user?.email_verified} ${oldLeads.status}`, oldLogin.data.data.user.email_verified === true && oldLeads.status === 200);

  // 5. Forgot password
  const before = mails.length;
  const unknown = await call('POST', '/auth/forgot-password', null, { email: `nobody${u}@t.com` });
  const fp = await call('POST', '/auth/forgot-password', null, { email: `WALLY${u}@t.com` });
  await wait(100);
  const resetMail = mailsTo(`wally${u}@t.com`).pop() || {};
  const rc = codeIn(resetMail);
  rec('EM-08', 'Anyone', 'Forgot password: same answer for unknown emails (nobody learns who has an account); the owner gets a code', '200 = 200, 1 mail, code',
    `${unknown.status} ${fp.status} same=${unknown.data?.message === fp.data?.message} mails+${mails.length - before} "${resetMail.subject}"`,
    unknown.status === 200 && fp.status === 200 && unknown.data.message === fp.data.message && mails.length - before === 1 && rc.length === 6 && /password code/.test(resetMail.subject));

  const oldToken = w.data.data.token;
  const short = await call('POST', '/auth/reset-password', null, { email: `wally${u}@t.com`, code: rc, password: '123' });
  const badCode = await call('POST', '/auth/reset-password', null, { email: `wally${u}@t.com`, code: rc === '999999' ? '888888' : '999999', password: 'NewPass9' });
  const ok = await call('POST', '/auth/reset-password', null, { email: `wally${u}@t.com`, code: rc, password: 'NewPass9' });
  await wait(1200);
  const oldPw = await call('POST', '/auth/login', null, { email: `wally${u}@t.com`, password: 'Owner123' });
  const newPw = await call('POST', '/auth/login', null, { email: `wally${u}@t.com`, password: 'NewPass9' });
  const oldSession = await call('GET', '/leads', oldToken);
  const notice = mailsTo(`wally${u}@t.com`).some((m) => /password was changed/.test(m.subject));
  const reuse2 = await call('POST', '/auth/reset-password', null, { email: `wally${u}@t.com`, code: rc, password: 'Other99' });
  rec('EM-09', 'Owner', 'Reset: short password and wrong code refused; right code sets it, old password and old sessions stop, notice mailed, code used up', '400 400 200, old 401 new 200, session 401, notice, 400',
    `${short.status} ${badCode.status} ${ok.status}, ${oldPw.status} ${newPw.status}, ${oldSession.status}, ${notice}, ${reuse2.status}`,
    short.status === 400 && badCode.status === 400 && ok.status === 200 && oldPw.status === 401 && newPw.status === 200 && oldSession.status === 401 && notice && reuse2.status === 400);

  // 6. Staff invite (never the password) and password-changed mail from the profile page
  const OT = newPw.data.data.token;
  const staff = await call('POST', '/admin/users', OT, { name: 'Sita', email: `sita${u}@t.com`, password: 'Staff123' });
  await wait(100);
  const invite = mailsTo(`sita${u}@t.com`)[0] || {};
  rec('EM-10', 'Staff', 'A new staff member gets "added you to Travel-Trade CRM" with the login link, never the password', '201, invite, no password',
    `${staff.status} "${invite.subject}" pw=${JSON.stringify(invite).includes('Staff123') ? 'LEAK' : 'no'}`,
    staff.status === 201 && /added you/.test(invite.subject || '') && /Wally Exports/.test(invite.html || '') && !JSON.stringify(invite).includes('Staff123'));
  const ST = (await call('POST', '/auth/login', null, { email: `sita${u}@t.com`, password: 'Staff123' })).data.data.token;
  const n0 = mailsTo(`sita${u}@t.com`).length;
  const ch = await call('PATCH', '/auth/profile', ST, { current_password: 'Staff123', new_password: 'Staff456' });
  await wait(100);
  rec('EM-11', 'Staff', 'Changing the password in the profile mails a "password was changed" notice', '200, notice',
    `${ch.status} ${mailsTo(`sita${u}@t.com`).slice(n0).map((m) => m.subject).join('|')}`, ch.status === 200 && mailsTo(`sita${u}@t.com`).slice(n0).some((m) => /password was changed/.test(m.subject)));

  // 7. Resend fails: the user is told to try again; sign-up itself still works
  resendDown = true;
  await wait(61000); // the one-minute gap after the code sent at sign-up
  const failResend = await call('POST', '/auth/verify-email/resend', XT);
  resendDown = false;
  const okResend = await call('POST', '/auth/verify-email/resend', XT);
  rec('EM-12', 'Owner', 'If Resend is down the "send a new code" button says so; when it is back a new code goes out', '503 / 200',
    `${failResend.status} / ${okResend.status}`, failResend.status === 503 && okResend.status === 200);

  server.close();
  fake.close();
  const fails = results.filter((r) => r.result === 'FAIL');
  console.table(results.map((r) => ({ ...r, scenario: r.scenario.slice(0, 70), actual: r.actual.slice(0, 60) })));
  console.log(`EMAIL CODES / RESEND: ${results.length - fails.length} PASSED | ${fails.length} FAILED | TOTAL: ${results.length}`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
