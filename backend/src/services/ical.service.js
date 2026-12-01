/**
 * Small iCalendar (.ics) reader for the "secret address in iCal format" of a Google / Outlook calendar.
 *
 * It reads VEVENTs (title, start, end, all-day, location), turns times with a TZID or "Z" into real instants,
 * expands the common repeat rules (DAILY / WEEKLY with BYDAY / MONTHLY / YEARLY, INTERVAL, COUNT, UNTIL),
 * skips EXDATEs and cancelled events, and applies moved single occurrences (RECURRENCE-ID).
 * Only the events inside [fromMs, toMs) are returned. Descriptions and attendees are never kept.
 */

const MAX_EVENTS = 1500;
const MAX_ITERATIONS = 5000;

/** Unfold folded lines and split "NAME;PARAM=x:value". */
const parseLines = (text) => {
  const raw = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines = [];
  for (const l of raw) {
    if ((l.startsWith(' ') || l.startsWith('\t')) && lines.length) lines[lines.length - 1] += l.slice(1);
    else lines.push(l);
  }
  return lines.map((line) => {
    // The value starts after the first ":" that is not inside a quoted parameter
    let inQuote = false; let idx = -1;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') inQuote = !inQuote;
      else if (ch === ':' && !inQuote) { idx = i; break; }
    }
    if (idx < 0) return null;
    const head = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const [name, ...paramParts] = head.split(';');
    const params = {};
    for (const p of paramParts) {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return { name: name.toUpperCase(), params, value };
  }).filter(Boolean);
};

const unescapeText = (v) => String(v || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

/** Offset (minutes) of an IANA zone at a UTC instant, e.g. Asia/Kolkata -> 330. */
const formatters = new Map();
const zoneOffsetMinutes = (tz, utcMs) => {
  try {
    let fmt = formatters.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (formatters.size > 200) formatters.clear();
      formatters.set(tz, fmt);
    }
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
    return Math.round((asUtc - utcMs) / 60000);
  } catch {
    return null;
  }
};

/** Wall-clock time in a zone -> UTC ms. Falls back to the given default offset when the zone is unknown. */
const wallToUtc = (y, mo, d, h, mi, s, tz, defaultOffsetMin) => {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return guess - defaultOffsetMin * 60000;
  let off = zoneOffsetMinutes(tz, guess);
  if (off === null) return guess - defaultOffsetMin * 60000;
  // Second pass for times near a daylight-saving change
  const off2 = zoneOffsetMinutes(tz, guess - off * 60000);
  if (off2 !== null) off = off2;
  return guess - off * 60000;
};

/**
 * A DTSTART / DTEND / EXDATE value -> { ms, allDay, wall } where wall keeps the local parts for repeats.
 * `defaultOffsetMin` is used for "floating" times (no Z, no TZID).
 */
const parseDateValue = (value, params, defaultOffsetMin) => {
  const v = String(value || '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  const allDay = params.VALUE === 'DATE' || h === undefined;
  if (allDay) {
    return { allDay: true, ms: Date.UTC(+y, +mo - 1, +d), wall: { y: +y, mo: +mo, d: +d, h: 0, mi: 0, s: 0 }, tz: null, utc: false };
  }
  const wall = { y: +y, mo: +mo, d: +d, h: +h, mi: +mi, s: +(s || 0) };
  if (z) return { allDay: false, ms: Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s), wall, tz: null, utc: true };
  const tz = params.TZID ? normaliseTz(params.TZID) : null;
  return { allDay: false, ms: wallToUtc(wall.y, wall.mo, wall.d, wall.h, wall.mi, wall.s, tz, defaultOffsetMin), wall, tz, utc: false };
};

// Windows zone names that Outlook sometimes sends
const WINDOWS_TZ = {
  'India Standard Time': 'Asia/Kolkata',
  'Arabian Standard Time': 'Asia/Dubai',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Eastern Standard Time': 'America/New_York',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Singapore Standard Time': 'Asia/Singapore',
  'China Standard Time': 'Asia/Shanghai',
  'SE Asia Standard Time': 'Asia/Bangkok',
  'UTC': 'UTC',
};
const normaliseTz = (tz) => {
  const t = String(tz || '').replace(/^\/+/, '').trim();
  if (WINDOWS_TZ[t]) return WINDOWS_TZ[t];
  return t;
};

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const parseRRule = (value) => {
  const out = {};
  for (const part of String(value || '').split(';')) {
    const [k, v] = part.split('=');
    if (k && v !== undefined) out[k.toUpperCase()] = v;
  }
  return out;
};

/** Wall-clock parts of the n-th occurrence base, moved by whole days/months/years (calendar arithmetic). */
const addToWall = (wall, { days = 0, months = 0, years = 0 }) => {
  const base = new Date(Date.UTC(wall.y + years, wall.mo - 1 + months, 1));
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  if ((months || years) && wall.d > lastDay) return null; // e.g. 31st in a 30-day month: skipped, like Google
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), wall.d + days));
  return { ...wall, y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() };
};

const wallKey = (w) => `${w.y}-${String(w.mo).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;

/** All start walls of a repeating event, in order, until `toMs` (or COUNT / UNTIL). */
const expandStarts = (start, rule, fromMs, toMs, toMsOf) => {
  const freq = String(rule.FREQ || '').toUpperCase();
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [start.wall];
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
  const count = rule.COUNT ? Math.max(1, parseInt(rule.COUNT, 10) || 1) : null;
  let untilMs = null;
  if (rule.UNTIL) {
    const u = parseDateValue(rule.UNTIL, {}, 0);
    if (u) untilMs = u.allDay ? u.ms + 86400000 - 1 : u.ms;
  }
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((x) => x.replace(/^[+-]?\d+/, '').toUpperCase()).filter((x) => DAY_CODES.includes(x)) : [];
  const startMs = toMsOf(start.wall);
  const out = [];
  let produced = 0;
  const push = (w) => {
    const ms = toMsOf(w);
    if (ms < startMs) return true;
    if (untilMs !== null && ms > untilMs) return false;
    if (ms >= toMs) return false;
    out.push(w);
    produced += 1;
    return !(count !== null && produced >= count);
  };

  const startDow = new Date(Date.UTC(start.wall.y, start.wall.mo - 1, start.wall.d)).getUTCDay();
  const weekOffsets = (byDay.length ? byDay.map((c) => DAY_CODES.indexOf(c)) : [startDow])
    .map((dow) => (dow - startDow + 7) % 7)
    .sort((a, b) => a - b);

  // An old daily / weekly series without COUNT can jump close to the window instead of walking every period
  let first = 0;
  if (count === null && (freq === 'DAILY' || freq === 'WEEKLY')) {
    const periodMs = (freq === 'DAILY' ? 1 : 7) * interval * 86400000;
    first = Math.max(0, Math.floor((fromMs - startMs) / periodMs) - 2);
  }

  for (let i = first; i < first + MAX_ITERATIONS; i += 1) {
    // First day of period i (day 1 for months / years, so short months never stop the loop)
    let periodStart;
    let candidates;
    if (freq === 'DAILY') {
      periodStart = addToWall(start.wall, { days: i * interval });
      candidates = [periodStart];
    } else if (freq === 'WEEKLY') {
      periodStart = addToWall(start.wall, { days: i * 7 * interval });
      candidates = weekOffsets.map((off) => addToWall(periodStart, { days: off }));
    } else if (freq === 'MONTHLY') {
      periodStart = addToWall({ ...start.wall, d: 1 }, { months: i * interval });
      candidates = [addToWall(start.wall, { months: i * interval })];
    } else {
      periodStart = addToWall({ ...start.wall, d: 1 }, { years: i * interval });
      candidates = [addToWall(start.wall, { years: i * interval })];
    }
    if (toMsOf(periodStart) >= toMs) break;
    let keep = true;
    for (const w of candidates) {
      if (!w) continue;
      if (!push(w)) { keep = false; break; }
    }
    if (!keep || out.length >= MAX_EVENTS) break;
  }
  return out;
};

/**
 * Parse .ics text into events between fromMs and toMs.
 * Returns [{ uid, title, location, all_day, start (ISO), end (ISO) }] sorted by start.
 * `defaultOffsetMin` is the business time-zone offset used for floating times.
 */
const parseIcs = (text, { fromMs, toMs, defaultOffsetMin = 330 } = {}) => {
  const lines = parseLines(text);
  if (!lines.some((l) => l.name === 'BEGIN' && l.value.toUpperCase() === 'VCALENDAR')) {
    const err = new Error('This link did not return a calendar file.');
    err.code = 'NOT_ICS';
    throw err;
  }
  const calTz = (lines.find((l) => l.name === 'X-WR-TIMEZONE') || {}).value;
  const vevents = [];
  let cur = null;
  let depth = 0;
  for (const l of lines) {
    if (l.name === 'BEGIN') {
      if (l.value.toUpperCase() === 'VEVENT' && !cur) { cur = { exdates: [] }; depth = 0; continue; }
      if (cur) depth += 1; // VALARM etc. inside the event
      continue;
    }
    if (l.name === 'END') {
      if (cur && depth > 0) { depth -= 1; continue; }
      if (cur && l.value.toUpperCase() === 'VEVENT') { vevents.push(cur); cur = null; }
      continue;
    }
    if (!cur || depth > 0) continue;
    const params = { ...l.params };
    if (!params.TZID && calTz && (l.name === 'DTSTART' || l.name === 'DTEND' || l.name === 'EXDATE' || l.name === 'RECURRENCE-ID')) params.TZID_DEFAULT = calTz;
    switch (l.name) {
      case 'UID': cur.uid = l.value.trim(); break;
      case 'SUMMARY': cur.title = unescapeText(l.value); break;
      case 'LOCATION': cur.location = unescapeText(l.value); break;
      case 'STATUS': cur.status = l.value.trim().toUpperCase(); break;
      case 'RRULE': cur.rrule = parseRRule(l.value); break;
      case 'DURATION': cur.duration = l.value.trim(); break;
      case 'DTSTART': cur.dtstart = { value: l.value, params }; break;
      case 'DTEND': cur.dtend = { value: l.value, params }; break;
      case 'RECURRENCE-ID': cur.recurrenceId = { value: l.value, params }; break;
      case 'EXDATE': for (const v of l.value.split(',')) cur.exdates.push({ value: v, params }); break;
      default: break;
    }
  }

  const resolve = (d) => {
    if (!d) return null;
    const p = { ...d.params };
    if (!p.TZID && p.TZID_DEFAULT && !/Z$/.test(d.value)) p.TZID = p.TZID_DEFAULT;
    return parseDateValue(d.value, p, defaultOffsetMin);
  };
  const durationMs = (v) => {
    const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || ''));
    if (!m) return null;
    const [, sign, w, d, h, mi, s] = m;
    const ms = ((+w || 0) * 7 * 86400 + (+d || 0) * 86400 + (+h || 0) * 3600 + (+mi || 0) * 60 + (+s || 0)) * 1000;
    return sign === '-' ? -ms : ms;
  };

  // Moved / changed single occurrences replace the generated one with the same original start
  const overrides = new Map();
  for (const ev of vevents) {
    if (!ev.recurrenceId || !ev.uid) continue;
    const r = resolve(ev.recurrenceId);
    if (r) overrides.set(`${ev.uid}|${r.allDay ? wallKey(r.wall) : r.ms}`, ev);
  }

  const out = [];
  const add = (ev, startInfo, startMs, endMs) => {
    if (ev.status === 'CANCELLED') return;
    if (endMs <= fromMs || startMs >= toMs) return;
    out.push({
      uid: String(ev.uid || '').slice(0, 200),
      title: String(ev.title || '(No title)').slice(0, 200),
      location: String(ev.location || '').slice(0, 200),
      all_day: Boolean(startInfo.allDay),
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
    });
  };

  for (const ev of vevents) {
    if (ev.recurrenceId) continue; // handled through overrides
    const start = resolve(ev.dtstart);
    if (!start) continue;
    const end = resolve(ev.dtend);
    let length = end ? end.ms - start.ms : durationMs(ev.duration);
    if (length === null || length < 0) length = start.allDay ? 86400000 : 0;

    const tz = start.tz;
    const toMsOf = (w) => (start.allDay ? Date.UTC(w.y, w.mo - 1, w.d) : start.utc ? Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) : wallToUtc(w.y, w.mo, w.d, w.h, w.mi, w.s, tz, defaultOffsetMin));

    if (!ev.rrule) {
      add(ev, start, start.ms, start.ms + length);
      continue;
    }
    const ex = new Set(ev.exdates.map(resolve).filter(Boolean).map((x) => (x.allDay ? wallKey(x.wall) : x.ms)));
    for (const w of expandStarts(start, ev.rrule, fromMs, toMs, toMsOf)) {
      const ms = toMsOf(w);
      const key = start.allDay ? wallKey(w) : ms;
      if (ex.has(key) || ex.has(wallKey(w))) continue;
      const moved = overrides.get(`${ev.uid}|${key}`);
      if (moved) {
        const ms2 = resolve(moved.dtstart);
        const me = resolve(moved.dtend);
        if (ms2) add({ ...ev, ...moved }, ms2, ms2.ms, me ? me.ms : ms2.ms + length);
        continue;
      }
      add(ev, start, ms, ms + length);
      if (out.length >= MAX_EVENTS) break;
    }
  }
  // Overrides whose series is missing from the file still show up
  for (const ev of vevents) {
    if (!ev.recurrenceId || vevents.some((x) => !x.recurrenceId && x.uid === ev.uid)) continue;
    const s = resolve(ev.dtstart);
    const e = resolve(ev.dtend);
    if (s) add(ev, s, s.ms, e ? e.ms : s.ms + (s.allDay ? 86400000 : 0));
  }

  out.sort((a, b) => a.start.localeCompare(b.start));
  return out.slice(0, MAX_EVENTS);
};

module.exports = { parseIcs, zoneOffsetMinutes };
