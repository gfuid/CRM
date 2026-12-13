/**
 * Tests: live exchange rate (Yahoo Finance, same as Google → Wise → Coinbase) with fallback to the daily table. No network: fetch is faked.
 *   node src/scripts/fx-test.js
 */
const fx = require('../utils/fxRates');

let pass = 0; let fail = 0;
const check = (id, name, ok, got) => { if (ok) pass += 1; else fail += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ` -> ${JSON.stringify(got)}`}`); };
const yahoo = (price, t = 1796315042) => ({ chart: { result: [{ meta: { regularMarketPrice: price, regularMarketTime: t } }] } });
const T = 1796393761017;

(async () => {
  // A fake internet: Wise, Yahoo and Coinbase each answer (or fail) as the test wants
  const make = ({ wise = true, yahooOk = true, coinbase = true } = {}) => {
    const calls = [];
    const fetcher = async (url) => {
      calls.push(url);
      if (url.includes('wise.com')) {
        if (!wise) throw new Error('HTTP 503');
        const q = new URL(url).searchParams; const pair = q.get('source') + q.get('target');
        if (pair === 'USDINR') return { source: 'USD', target: 'INR', value: 92.9513, time: T };
        if (pair === 'INRUSD') return { source: 'INR', target: 'USD', value: 0.0108, time: T };
        if (pair === 'EURAED') return { source: 'EUR', target: 'AED', value: 3.97865, time: T };
        throw new Error('HTTP 404');
      }
      if (url.includes('yahoo')) {
        if (!yahooOk) throw new Error('HTTP 429');
        if (url.includes('USDINR=X')) return yahoo(92.97);
        if (url.includes('USDVND=X')) return yahoo(26085);
        if (url.includes('VNDINR=X')) return yahoo(0.0035); // Yahoo's direct quote has only 2 digits
        throw new Error('HTTP 404');
      }
      if (url.includes('coinbase')) {
        if (!coinbase) throw new Error('HTTP 500');
        return { data: { currency: 'USD', rates: { INR: '92.953' } } };
      }
      if (url.includes('er-api')) return { result: 'success', rates: { INR: 93.08 }, time_last_update_utc: 'Thu, 03 Dec 2026 00:02:31 +0000' };
      throw new Error('unknown');
    };
    return { fetcher, calls };
  };

  fx.clearRates();
  let n = make();
  const a = await fx.getLiveRate('usd', 'inr', { fetcher: n.fetcher, now: T + 1000 });
  check('FX-01', 'USD→INR comes from Yahoo Finance (the rate Google shows), with its time', a.rate === 92.97 && a.live === true && /Yahoo/.test(a.source) && a.updated_at === new Date(1796315042000).toISOString(), a);
  const before = n.calls.length;
  await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T + 1000 + 50e3 });
  check('FX-02', 'Asked again within a minute: no new call', n.calls.length === before, n.calls.length - before);
  await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T + 1000 + 61e3 });
  check('FX-03', 'After a minute it asks again', n.calls.length > before, n.calls.length - before);
  const b = await fx.getLiveRate('INR', 'USD', { fetcher: n.fetcher, now: T });
  check('FX-04', 'A small rate (INR→USD) is worked out from the opposite pair, not rounded to 4 decimals', Math.abs(b.rate - 1 / 92.97) < 1e-9, b.rate);
  const v = await fx.getLiveRate('VND', 'INR', { fetcher: n.fetcher, now: T });
  check('FX-14', 'VND→INR: a short quote (0.0035) is replaced by USD→INR ÷ USD→VND with full digits', Math.abs(v.rate - 92.97 / 26085) < 1e-12 && /Yahoo/.test(v.source), v.rate);
  const e = await fx.getLiveRate('EUR', 'AED', { fetcher: n.fetcher, now: T });
  check('FX-05', 'Any pair works, not only USD/INR (EUR→AED)', e.rate === 3.97865 && e.live, e);
  const same = await fx.getLiveRate('EUR', 'EUR', { fetcher: n.fetcher });
  check('FX-06', 'Same currency is 1', same.rate === 1, same);

  fx.clearRates();
  n = make({ yahooOk: false });
  const y = await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T });
  check('FX-07', 'Yahoo down: Wise is used', y.rate === 92.9513 && /Wise/.test(y.source) && y.live, y);
  fx.clearRates();
  n = make({ wise: false, yahooOk: false });
  const c = await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T });
  check('FX-08', 'Wise and Yahoo down: Coinbase is used', c.rate === 92.953 && /Coinbase/.test(c.source) && c.live, c);
  fx.clearRates();
  n = make({ wise: false, yahooOk: false, coinbase: false });
  const d = await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T });
  check('FX-09', 'All live sources down: the daily rate is used and marked as daily', d.rate === 93.08 && d.live === false && /daily/.test(d.source), d);

  fx.clearRates();
  n = make();
  await fx.getLiveRate('USD', 'INR', { fetcher: n.fetcher, now: T });
  const s = await fx.getLiveRate('USD', 'INR', { fetcher: async () => { throw new Error('down'); }, now: T + 10 * 60e3 });
  check('FX-10', 'A failed refresh keeps the last live rate (marked stale)', s.rate === 92.97 && s.stale === true, s);
  let threw = false;
  fx.clearRates();
  try { await fx.getLiveRate('USD', 'INR', { fetcher: async () => { throw new Error('down'); } }); } catch { threw = true; }
  check('FX-11', 'Nothing reachable and nothing saved: an error (the page asks the user to type the rate)', threw, threw);
  let bad = false;
  try { await fx.getLiveRate('U$', 'INR', { fetcher: n.fetcher }); } catch { bad = true; }
  check('FX-12', 'A wrong currency code is refused', bad, bad);
  const st = await fx.liveStatus('USD', 'INR', { fetcher: make({ wise: false }).fetcher });
  check('FX-13', 'The status check lists each source and whether it answers', st.length === 3 && st[0].ok && !st[1].ok && st[2].ok, st);

  console.log(`EXCHANGE RATES: ${pass} PASSED | ${fail} FAILED | TOTAL: ${pass + fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
