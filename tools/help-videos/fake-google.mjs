/**
 * A tiny fake of Google sign-in + Google Calendar API for local demos (two-way calendar sync).
 *   node tools/help-videos/fake-google.mjs 5096
 * Local backend env:
 *   GOOGLE_CLIENT_ID=local-test.apps.googleusercontent.com  GOOGLE_CLIENT_SECRET=local-secret
 *   GOOGLE_OAUTH_DIALOG=http://127.0.0.1:5096/auth  GOOGLE_TOKEN_URL=http://127.0.0.1:5096/token
 *   GOOGLE_CAL_API=http://127.0.0.1:5096/cal  GOOGLE_USERINFO_URL=http://127.0.0.1:5096/userinfo  GOOGLE_REVOKE_URL=http://127.0.0.1:5096/revoke
 * GET /__events lists what is in the fake calendar (to check what the CRM added).
 */
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export function startFakeGoogle(port = 5096) {
  const events = new Map();
  let next = 1;
  const today = new Date(Date.now() + 330 * 6e4).toISOString().slice(0, 10);
  const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const own = (summary, d, from, to, extra = {}) => { const id = `own${next++}`; events.set(id, { id, status: 'confirmed', summary, start: { dateTime: `${d}T${from}:00+05:30` }, end: { dateTime: `${d}T${to}:00+05:30` }, ...extra }); };
  own('Dentist appointment', day(1), '10:00', '11:00');
  own('Zoom with Saigon Feed Mill', day(2), '14:30', '15:30', { location: 'Zoom' });
  own('Lunch with freight agent', day(3), '13:00', '14:00');

  const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    let raw = '';
    for await (const c of req) raw += c;
    if (url.pathname === '/auth') {
      // Pretend the person signed in and pressed "Allow"
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('code', 'fake-code');
      back.searchParams.set('state', url.searchParams.get('state'));
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }
    if (url.pathname === '/token') {
      const p = new URLSearchParams(raw);
      if (p.get('grant_type') === 'authorization_code') return send(res, 200, { access_token: 'fake-access', refresh_token: 'fake-refresh', expires_in: 3599, scope: 'openid email https://www.googleapis.com/auth/calendar.events' });
      return send(res, 200, { access_token: 'fake-access', expires_in: 3599 });
    }
    if (url.pathname === '/userinfo') return send(res, 200, { email: 'demo.staff@gmail.com' });
    if (url.pathname === '/revoke') return send(res, 200, {});
    if (url.pathname === '/__events') return send(res, 200, [...events.values()]);
    if (url.pathname.startsWith('/cal/calendars/primary/events')) {
      const id = decodeURIComponent(url.pathname.split('/events/')[1] || '');
      if (req.method === 'GET' && !id) {
        const from = Date.parse(url.searchParams.get('timeMin')); const to = Date.parse(url.searchParams.get('timeMax'));
        return send(res, 200, { items: [...events.values()].filter((e) => { const t = Date.parse(e.start.dateTime || `${e.start.date}T00:00:00Z`); return t >= from && t < to; }) });
      }
      if (req.method === 'POST') { const ev = { id: `crm${next++}`, status: 'confirmed', ...JSON.parse(raw) }; events.set(ev.id, ev); return send(res, 200, ev); }
      if (!events.has(id)) return send(res, 404, { error: { message: 'Not Found' } });
      if (req.method === 'PATCH') { const ev = { ...events.get(id), ...JSON.parse(raw) }; events.set(id, ev); return send(res, 200, ev); }
      if (req.method === 'DELETE') { events.delete(id); res.writeHead(204); return res.end(); }
    }
    return send(res, 404, { error: { message: 'fake: unknown path' } });
  });
  server.listen(port, '127.0.0.1');
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || 5096);
  startFakeGoogle(port);
  console.log(`fake Google on http://127.0.0.1:${port}`);
}
