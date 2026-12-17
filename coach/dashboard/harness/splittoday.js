// Two coach files (6.249.0; dashboard crash on open, Dec 16 to 17, 2026). On the three tab page at 390 px: the page opens
// without reading coach_more; Today's text is the same with core alone as after the rest of the rows have loaded (a tap
// on Plan, then back to Today), so no row Today shows sits in coach_json.MORE; Plan and Progress fill once it lands; no
// page error. Skipped on a page built with --whole. Exit 1 on a failure.
// node splittoday.js <page.html>
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = [];
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('file://' + path.resolve(process.argv[2]) + '?tabs=3');
  await p.waitForFunction(() => window.__harness && window.__harness.ready, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  const split = await p.evaluate(() => { const el = document.getElementById('harness-data'); return !!(el && JSON.parse(el.textContent).coach_more); });
  if (!split) { console.log('SKIPPED: one coach file (--whole)'); await b.close(); process.exit(0); }
  const on = await p.evaluate(() => document.documentElement.dataset.tabs !== '7' && !!(CX.app && CX.app.alpha('three_tabs')));
  if (!on) { console.log('SKIPPED: alpha three_tabs is off in this coach.json'); await b.close(); process.exit(0); }
  const text = () => p.evaluate(() => document.body.innerText);
  const read0 = await p.evaluate(() => (window.__harness.lazyRead || []).slice());
  if (read0.length) bad.push('coach_more was read at open, on Today');
  // Skills on Today draws when it scrolls into view (6.248.1): draw it before the first read
  await p.evaluate(() => { const s = document.getElementById('w-totals'); if (s) s.scrollIntoView(); }); await p.waitForTimeout(1200);
  const t0 = await text();
  const tab = (t) => p.evaluate((t) => { const x = [...document.querySelectorAll('.t3-tab')].find((e) => e.textContent.trim().toLowerCase() === t); if (x) x.click(); return !!x; }, t);
  if (!(await tab('plan'))) bad.push('no Plan tab');
  await p.waitForTimeout(1500);
  const read1 = await p.evaluate(() => (window.__harness.lazyRead || []).slice());
  if (!read1.includes('coach_more')) bad.push('leaving Today did not read coach_more');
  const more = await p.evaluate(() => { const r = dash.data('coach'); return r.status === 'ok' ? [r.data.some((x) => x.kind === 'norm'), r.data.some((x) => x.kind === 'split')] : [false, true]; });
  if (!more[0]) bad.push('after leaving Today the coach rows still have no norm rows (coach_more not merged)');
  if (more[1]) bad.push('the split row reached the page');
  await tab('progress'); await p.waitForTimeout(800); await tab('today'); await p.waitForTimeout(1500);
  const t1 = await text();
  if (t0 !== t1) {
    const a = t0.split('\n'), c = t1.split('\n'); const diff = [];
    for (let i = 0; i < Math.max(a.length, c.length) && diff.length < 6; i++) if (a[i] !== c[i]) diff.push(`line ${i}: "${(a[i] || '').slice(0, 60)}" -> "${(c[i] || '').slice(0, 60)}"`);
    bad.push('Today differs with every row loaded (a kind Today shows is in coach_json.MORE): ' + diff.join('; '));
  }
  if (errs.length) bad.push('page errors: ' + errs.slice(0, 3).join(' | '));
  await b.close();
  if (bad.length) { console.log('FAIL\n- ' + bad.join('\n- ')); process.exit(1); }
  console.log('OK: Today opens on core alone and reads the same with every row; coach_more loads on leaving Today');
})();
