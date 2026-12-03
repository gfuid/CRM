/**
 * Tests: live exchange rate (Yahoo Finance) with fallback to the daily table. No network: fetch is faked.
 *   node src/scripts/fx-test.js
 */
const fx = require('../utils/fxRates');

let pass = 0; let fail = 0;
const check = (id, name, ok, got) => { if (ok) pass += 1; else fail += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ` -> ${JSON.stringify(got)}`}`); };
const yahoo = (price, t = 1796315042) => ({ chart: { result: [{ meta: { regularMarketPrice: price, regularMarketTime: t } }] } });

(async () => {
  const calls = [];
  const live = async (url) => {
    calls.push(url);
    if (url.includes('USDINR=X')) return yahoo(92.874);
    if (url.includes('INRUSD=X')) return yahoo(0.0108);
    throw new Error('unknown');
  };
  fx.clearRates();
  const a = await fx.getLiveRate('usd', 'inr', { fetcher: live, now: 1000 });
  check('FX-01', 'USD→INR comes from the live market rate, with its time', a.rate === 92.874 && a.live === true && /Yahoo/.test(a.source) && a.updated_at === new Date(1796315042000).toISOString(), a);
  const before = calls.length;
  await fx.getLiveRate('USD', 'INR', { fetcher: live, now: 1000 + 4 * 60e3 });
  check('FX-02', 'Asked again within 5 minutes: no new call', calls.length === before, calls.length - before);
  await fx.getLiveRate('USD', 'INR', { fetcher: live, now: 1000 + 6 * 60e3 });
  check('FX-03', 'After 5 minutes it asks again', calls.length === before + 1, calls.length - before);
  const b = await fx.getLiveRate('INR', 'USD', { fetcher: live, now: 1000 });
  check('FX-04', 'A small rate (INR→USD) is worked out from the opposite pair, not rounded to 4 decimals', Math.abs(b.rate - 1 / 92.874) < 1e-9, b.rate);
  const same = await fx.getLiveRate('EUR', 'EUR', { fetcher: live });
  check('FX-05', 'Same currency is 1', same.rate === 1, same);

  fx.clearRates();
  const daily = async (url) => {
    if (url.includes('yahoo')) throw new Error('down');
    return { result: 'success', rates: { INR: 93.08 }, time_last_update_utc: 'Thu, 03 Dec 2026 00:02:31 +0000' };
  };
  const c = await fx.getLiveRate('USD', 'INR', { fetcher: daily, now: 5000 });
  check('FX-06', 'If the live rate cannot be reached, the daily rate is used and marked as daily', c.rate === 93.08 && c.live === false && /daily/.test(c.source), c);
  fx.clearRates();
  await fx.getLiveRate('USD', 'INR', { fetcher: live, now: 10000 });
  const d = await fx.getLiveRate('USD', 'INR', { fetcher: async () => { throw new Error('down'); }, now: 10000 + 10 * 60e3 });
  check('FX-07', 'A failed refresh keeps the last live rate (marked stale)', d.rate === 92.874 && d.stale === true, d);
  let threw = false;
  fx.clearRates();
  try { await fx.getLiveRate('USD', 'INR', { fetcher: async () => { throw new Error('down'); } }); } catch { threw = true; }
  check('FX-08', 'Nothing reachable and nothing saved: an error (the page asks the user to type the rate)', threw, threw);
  let bad = false;
  try { await fx.getLiveRate('U$', 'INR', { fetcher: live }); } catch { bad = true; }
  check('FX-09', 'A wrong currency code is refused', bad, bad);

  console.log(`EXCHANGE RATES: ${pass} PASSED | ${fail} FAILED | TOTAL: ${pass + fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
