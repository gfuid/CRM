/**
 * Tests: "What's new" release notes — the server remembers who has seen which note.
 *   node src/scripts/releases-test.js
 */
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'SuperAdm1n!';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'releases_test_secret';

const http = require('http');
const results = [];
const rec = (id, scenario, expected, actual, pass) => results.push({ id, scenario, expected, actual: String(actual), result: pass ? 'PASS' : 'FAIL' });
const u = Date.now();

(async () => {
  const app = require('../app');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, token, body) => {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  };
  const A = (await call('POST', '/auth/register', null, { name: 'Ravi', email: `ravi${u}@t.com`, password: 'Owner123', company_name: 'Ravi Exports' })).data.data.token;
  await call('POST', '/admin/users', A, { name: 'Priya', email: `priya${u}@t.com`, password: 'Staff123' });
  const S = (await call('POST', '/auth/login', null, { email: `priya${u}@t.com`, password: 'Staff123' })).data.data.token;

  const none = await call('GET', '/notifications/releases');
  rec('RN-01', 'Login is needed', '401', none.status, none.status === 401);
  const st = await call('GET', '/notifications/releases', A);
  rec('RN-02', 'A new person has seen nothing; the join date is sent so older notes are not shown', 'seen [] + joined_at today', `${JSON.stringify(st.data?.data?.seen)} ${st.data?.data?.joined_at}`,
    st.status === 200 && Array.isArray(st.data.data.seen) && st.data.data.seen.length === 0 && String(st.data.data.joined_at).slice(0, 10) === new Date().toISOString().slice(0, 10));
  const bad = await Promise.all([
    call('POST', '/notifications/releases/seen', A, {}),
    call('POST', '/notifications/releases/seen', A, { ids: ['Bad ID!', '<script>'] }),
    call('POST', '/notifications/releases/seen', A, { ids: [123] }),
  ]);
  rec('RN-03', 'Empty or invalid ids are refused', '400 x3', bad.map((r) => r.status).join(','), bad.every((r) => r.status === 400));
  const ok = await call('POST', '/notifications/releases/seen', A, { ids: ['calendar-google-sync', 'phone-reminders', 'calendar-google-sync'] });
  const again = await call('GET', '/notifications/releases', A);
  rec('RN-04', 'Seen notes are saved once and come back on the next login (any device)', 'calendar-google-sync, phone-reminders', JSON.stringify(again.data?.data?.seen),
    ok.status === 200 && JSON.stringify(again.data.data.seen) === JSON.stringify(['calendar-google-sync', 'phone-reminders']));
  const staff = await call('GET', '/notifications/releases', S);
  rec('RN-05', 'Each person has their own list', 'staff seen []', JSON.stringify(staff.data?.data?.seen), staff.status === 200 && staff.data.data.seen.length === 0);
  const single = await call('POST', '/notifications/releases/seen', S, { id: 'phone-reminders' });
  rec('RN-06', 'A single id also works', '200 [phone-reminders]', `${single.status} ${JSON.stringify(single.data?.data?.seen)}`, single.status === 200 && single.data.data.seen.join() === 'phone-reminders');

  server.close();
  const failed = results.filter((r) => r.result === 'FAIL');
  console.table(results);
  console.log(`RELEASE NOTES: ${results.length - failed.length} PASSED | ${failed.length} FAILED | TOTAL: ${results.length}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
