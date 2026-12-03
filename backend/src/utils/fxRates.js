/**
 * Exchange rates for the price calculator (like Google's currency converter).
 *
 * getLiveRate(from, to): the live market rate from Yahoo Finance (free, no key, updated every few minutes while
 * the currency market is open), kept 5 minutes per pair. If Yahoo cannot be reached it falls back to getRates.
 * getRates(base): ExchangeRate-API open access (https://www.exchangerate-api.com, free, no key, updated once a day),
 * kept 6 hours per base currency.
 */
const CACHE_MS = 6 * 3600 * 1000;
const cache = new Map(); // base -> { at, data }

const fetchJson = async (url, ms = 8000) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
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

const LIVE_MS = 5 * 60 * 1000;
const liveCache = new Map(); // "USDINR" -> { at, data }
const yahooUrl = (from, to) => `${process.env.FX_LIVE_BASE || 'https://query1.finance.yahoo.com'}/v8/finance/chart/${from}${to}=X?range=1d&interval=1d`;

/**
 * Live rate for one pair: { from, to, rate, updated_at, source, source_url, live: true }.
 * Falls back to the daily table ({ ..., live: false }); throws only when neither can be reached.
 */
const getLiveRate = async (from = 'USD', to = 'INR', { fetcher = fetchJson, now = Date.now() } = {}) => {
  const f = String(from || 'USD').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const t = String(to || 'INR').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  if (f.length !== 3 || t.length !== 3) throw new Error('Unknown currency');
  if (f === t) return { from: f, to: t, rate: 1, updated_at: new Date(now).toISOString(), source: 'Same currency', source_url: '', live: true };
  const key = f + t;
  const hit = liveCache.get(key);
  if (hit && now - hit.at < LIVE_MS) return hit.data;
  try {
    const raw = await fetcher(yahooUrl(f, t));
    const meta = raw && raw.chart && raw.chart.result && raw.chart.result[0] && raw.chart.result[0].meta;
    let rate = meta && Number(meta.regularMarketPrice);
    if (!rate || !Number.isFinite(rate) || rate <= 0) throw new Error('No live rate');
    // Small rates (e.g. INR→USD 0.0108) come with only 4 decimals: take 1 ÷ the opposite pair instead
    if (rate < 1) {
      try {
        const inv = await fetcher(yahooUrl(t, f));
        const im = inv && inv.chart && inv.chart.result && inv.chart.result[0] && inv.chart.result[0].meta;
        const back = im && Number(im.regularMarketPrice);
        if (back && Number.isFinite(back) && back > 1 && Math.abs(1 / back - rate) / rate < 0.05) rate = 1 / back;
      } catch { /* keep the direct rate */ }
    }
    const data = {
      from: f, to: t, rate,
      updated_at: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : new Date(now).toISOString(),
      source: 'Yahoo Finance (live market rate)',
      source_url: `https://finance.yahoo.com/quote/${key}=X`,
      live: true,
    };
    liveCache.set(key, { at: now, data });
    return data;
  } catch (err) {
    if (hit) return { ...hit.data, stale: true };
    const table = await getRates(f, { fetcher, now });
    const rate = table.rates[t];
    if (!rate) throw new Error(`No rate for ${f} to ${t}`);
    return { from: f, to: t, rate, updated_at: table.updated_at, source: `${table.source} (daily rate)`, source_url: table.source_url, live: false, stale: Boolean(table.stale) };
  }
};

const clearRates = () => { cache.clear(); liveCache.clear(); };

module.exports = { getRates, getLiveRate, clearRates };
