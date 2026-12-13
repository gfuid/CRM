/**
 * Exchange rates for the price calculator (like Google's currency converter), for every currency pair.
 *
 * getLiveRate(from, to): the live mid-market rate, kept 1 minute per pair (like Google's converter). It asks, in order,
 *   Wise (wise.com/rates/live, the rate Google also shows), Yahoo Finance, Coinbase; the first good answer wins.
 *   If none can be reached it falls back to getRates (marked "daily").
 * getRates(base): ExchangeRate-API open access (https://www.exchangerate-api.com, free, no key, updated once a day),
 *   kept 6 hours per base currency.
 */
const CACHE_MS = 6 * 3600 * 1000;
const cache = new Map(); // base -> { at, data }

const fetchJson = async (url, ms = 8000) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 TravelTradeCRM' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
};

/** { base, rates: { INR: 93.51, ... }, updated_at, source } or throws when the service cannot be reached. */
const getRates = async (base = 'USD', { fetcher = fetchJson, now = Date.now() } = {}) => {
  const code = String(base || 'USD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (code.length !== 3) throw new Error('Unknown currency');
  const hit = cache.get(code);
  if (hit && now - hit.at < CACHE_MS) return hit.data;
  try {
    const raw = await fetcher(`https://open.er-api.com/v6/latest/${code}`);
    if (!raw || raw.result !== 'success' || !raw.rates) throw new Error('Rates not available');
    const data = {
      base: code,
      rates: raw.rates,
      updated_at: raw.time_last_update_utc ? new Date(raw.time_last_update_utc).toISOString() : new Date(now).toISOString(),
      source: 'ExchangeRate-API',
      source_url: 'https://www.exchangerate-api.com',
    };
    cache.set(code, { at: now, data });
    return data;
  } catch (err) {
    if (hit) return { ...hit.data, stale: true }; // an older rate is better than none
    throw err;
  }
};

const LIVE_MS = 60 * 1000;
const liveCache = new Map(); // "USDINR" -> { at, data }

/** Live sources, tried in order. parse(json, from, to) -> { rate, time (ms) } or null. */
const LIVE_SOURCES = [
  {
    name: 'Yahoo',
    label: 'Yahoo Finance (live market rate, same as Google)',
    url: (f, t) => `${process.env.FX_LIVE_BASE || 'https://query2.finance.yahoo.com'}/v8/finance/chart/${f}${t}=X?range=1d&interval=1d`,
    link: (f, t) => `https://finance.yahoo.com/quote/${f}${t}=X`,
    // Through the US dollar, like Google: USD→VND and USD→INR are deep markets with full digits, while
    // a direct VND→INR quote has only 2 (0.0035)
    viaUsd: true,
    parse: (j) => {
      const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
      return m && Number(m.regularMarketPrice) > 0 ? { rate: Number(m.regularMarketPrice), time: m.regularMarketTime ? m.regularMarketTime * 1000 : null } : null;
    },
  },
  {
    name: 'Wise',
    label: 'Wise (live mid-market rate)',
    url: (f, t) => `${process.env.FX_WISE_BASE || 'https://wise.com'}/rates/live?source=${f}&target=${t}`,
    link: (f, t) => `https://wise.com/currency-converter/${f.toLowerCase()}-to-${t.toLowerCase()}-rate`,
    parse: (j) => (j && Number(j.value) > 0 ? { rate: Number(j.value), time: Number(j.time) || null } : null),
  },
  {
    name: 'Coinbase',
    label: 'Coinbase (live rate)',
    url: (f) => `${process.env.FX_COINBASE_BASE || 'https://api.coinbase.com'}/v2/exchange-rates?currency=${f}`,
    link: () => 'https://www.coinbase.com/converter',
    parse: (j, f, t) => {
      const v = j && j.data && j.data.rates && Number(j.data.rates[t]);
      return v > 0 ? { rate: v, time: null } : null;
    },
  },
];

/** One source for one pair; small rates (e.g. INR→USD 0.0108) are taken as 1 ÷ the opposite pair for full precision. */
const askDirect = async (src, f, t, fetcher) => {
  const got = src.parse(await fetcher(src.url(f, t)), f, t);
  if (!got || !Number.isFinite(got.rate)) return null;
  let { rate } = got;
  if (rate < 1) {
    try {
      const back = src.parse(await fetcher(src.url(t, f)), t, f);
      if (back && back.rate > 1 && Math.abs(1 / back.rate - rate) / rate < 0.05) rate = 1 / back.rate;
    } catch { /* keep the direct rate */ }
  }
  return { rate, time: got.time };
};

/** Significant digits of a quote: 0.0035 has 2, 92.42 has 4. */
const sigDigits = (n) => String(n).replace(/e.*$/i, '').replace('.', '').replace(/^0+/, '').length;

/** One source for one pair. A short direct quote (VND→INR 0.0035) is replaced by the cross through the dollar,
 *  (USD→INR) ÷ (USD→VND), which keeps full digits, the way Google shows it. */
const askSource = async (src, f, t, fetcher) => {
  let direct = null;
  try { direct = await askDirect(src, f, t, fetcher); } catch { /* try the cross */ }
  if (!src.viaUsd || (direct && sigDigits(direct.rate) >= 4)) return direct;
  const leg = (c) => (c === 'USD' ? { rate: 1, time: null } : askDirect(src, 'USD', c, fetcher).catch(() => null));
  const [usdF, usdT] = await Promise.all([leg(f), leg(t)]);
  if (!usdF || !usdT || !(usdF.rate > 0) || !(usdT.rate > 0)) return direct;
  const times = [usdF.time, usdT.time].filter(Boolean);
  return { rate: usdT.rate / usdF.rate, time: times.length ? Math.min(...times) : null };
};

/**
 * Live rate for one pair: { from, to, rate, updated_at, source, source_url, live: true }.
 * Falls back to the daily table ({ ..., live: false }); throws only when nothing can be reached.
 */
const getLiveRate = async (from = 'USD', to = 'INR', { fetcher = fetchJson, now = Date.now(), sources = LIVE_SOURCES } = {}) => {
  const f = String(from || 'USD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const t = String(to || 'INR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (f.length !== 3 || t.length !== 3) throw new Error('Unknown currency');
  if (f === t) return { from: f, to: t, rate: 1, updated_at: new Date(now).toISOString(), source: 'Same currency', source_url: '', live: true };
  const key = f + t;
  const hit = liveCache.get(key);
  if (hit && now - hit.at < LIVE_MS) return hit.data;
  for (const src of sources) {
    try {
      const got = await askSource(src, f, t, fetcher);
      if (!got) continue;
      const data = {
        from: f, to: t, rate: got.rate,
        updated_at: new Date(got.time && got.time <= now + 60000 ? got.time : now).toISOString(),
        source: src.label, source_url: src.link(f, t), live: true,
      };
      liveCache.set(key, { at: now, data });
      return data;
    } catch { /* try the next source */ }
  }
  if (hit) return { ...hit.data, stale: true };
  const table = await getRates(f, { fetcher, now });
  const rate = table.rates[t];
  if (!rate) throw new Error(`No rate for ${f} to ${t}`);
  return { from: f, to: t, rate, updated_at: table.updated_at, source: `${table.source} (daily rate)`, source_url: table.source_url, live: false, stale: Boolean(table.stale) };
};

/** Which live source answers right now (for the status check). */
const liveStatus = async (from = 'USD', to = 'INR', { fetcher = fetchJson } = {}) => {
  const out = [];
  for (const src of LIVE_SOURCES) {
    try { const g = await askSource(src, from, to, fetcher); out.push({ source: src.name, ok: Boolean(g), rate: g ? g.rate : null }); } catch (e) { out.push({ source: src.name, ok: false, error: String(e.message).slice(0, 60) }); }
  }
  return out;
};

const clearRates = () => { cache.clear(); liveCache.clear(); };

module.exports = { getRates, getLiveRate, liveStatus, clearRates, LIVE_SOURCES };
