// Rest timer (6.214.0, alpha rest_timer): node resttimer.js <page.html> [--shots <dir>]
// Types sets on the Lifts tab and checks the bar: Straight into between paired lifts, the block's rest after a round, the
// next set named, amber in the last 10 s, green when time is up, gone once the next set is typed, after Skip, and off Lifts.
// Light and dark at 390 px; exit 1 on a failure.
const { chromium } = require('./pw');
const path = require('path');
const page = process.argv[2] || 'index.html', si = process.argv.indexOf('--shots'), shots = si > 0 ? process.argv[si + 1] : '';
(async () => {
  const b = await chromium.launch(); const bad = [];
  for (const mode of ['light', 'dark']) {
    const p = await b.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('file://' + path.resolve(page) + '?datamode=' + mode); await p.waitForTimeout(1500);
    await p.evaluate(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => /lifts/i.test(x.textContent)); t && t.click(); }); await p.waitForTimeout(900);
    const bar = () => p.evaluate(() => { const x = document.querySelector('.rs-bar'); if (!x || x.hidden) return null; const r = x.getBoundingClientRect(); return { mode: x.dataset.mode, text: x.textContent.replace(/\s+/g, ' ').trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; });
    const type = async (ex, i, v) => { const s = `#l-ex .lx-row[data-ex="${ex}"] input[data-f="reps"][data-i="${i}"]`; await p.click(s); await p.fill(s, String(v)); await p.keyboard.press('Tab'); await p.waitForTimeout(350); };
    const shot = async (n) => { if (shots) await p.screenshot({ path: `${shots}/${n}-390-${mode}.png` }); };
    const want = (c, m) => { if (!c) bad.push(`${mode}: ${m}`); };
    const rows = await p.evaluate(() => [...document.querySelectorAll('#l-ex .lx-block')].map((b) => [b.dataset.rest, [...b.querySelectorAll('.lx-row:not(.off):not(.done)')].map((r) => r.dataset.ex)]));
    const b1 = rows.find((r) => r[1].includes('1a')); want(b1 && /between rounds/.test(b1[0]), 'Block 1 carries its rest note: ' + JSON.stringify(b1));
    want(!(await bar()), 'no bar before the first set');
    await p.evaluate(() => { const bh = [...document.querySelectorAll('.lx-bh')].find((x) => /Block 1/i.test(x.textContent)); window.scrollTo(0, bh.getBoundingClientRect().top + scrollY - 110); });
    const [A, B, nameB] = await p.evaluate(() => { const bh = [...document.querySelectorAll('.lx-bh')].find((x) => /Block 1/i.test(x.textContent)), r = [...bh.closest('.lx-block').querySelectorAll('.lx-row:not(.off):not(.done)')]; return [r[0].dataset.ex, r[1].dataset.ex, r[1].querySelector('.ck-row-t').textContent.trim()]; });
    await type(A, 0, 5); let x = await bar(); await shot('go');
    want(x && x.mode === 'go' && /Straight into/.test(x.text) && x.text.includes(nameB + ', set 1'), 'Block 1 first lift set 1 -> Straight into ' + nameB + ': ' + JSON.stringify(x));
    want(x && x.h >= 90 && x.bottom <= 780 - 60, 'bar is big and sits above the tabs: ' + JSON.stringify(x));
    await type(B, 0, 7); x = await bar(); await shot('rest');
    want(x && x.mode === 'rest' && /^1:(30|29)/.test(x.text) && /front squat, set 2/i.test(x.text), 'second lift set 1 -> 90 s rest, next squat set 2: ' + JSON.stringify(x));
    await p.click('.rs-bar .rs-btn >> text=+15 s'); await p.waitForTimeout(300); x = await bar(); want(x && /^1:(45|44)/.test(x.text), '+15 s: ' + JSON.stringify(x));
    await p.evaluate(() => { Date._n = Date.now; Date.now = () => Date._n() + 100 * 1000; }); await p.waitForTimeout(400); x = await bar(); await shot('soon');
    want(x && x.mode === 'soon' && /Get ready/.test(x.text), 'last 10 s amber: ' + JSON.stringify(x));
    await p.evaluate(() => { Date.now = () => Date._n() + 120 * 1000; }); await p.waitForTimeout(400); x = await bar(); await shot('up');
    want(x && x.mode === 'up' && /over/.test(x.text), 'time up green, counts over: ' + JSON.stringify(x));
    await p.evaluate(() => { Date.now = Date._n; });
    await type(A, 1, 5); x = await bar(); want(x && x.mode === 'go', 'typing squat set 2 ends the wait and starts the next: ' + JSON.stringify(x));
    await type(B, 1, 7); x = await bar(); await shot('block');
    want(x && x.mode === 'rest' && /^1:(30|29)/.test(x.text) && /Block 2/.test(x.text), 'block done -> rest then Block 2: ' + JSON.stringify(x));
    await p.click('.rs-bar .rs-btn >> text=Skip'); await p.waitForTimeout(300); want(!(await bar()), 'Skip hides the bar');
    await type(A, 1, 6); want(await bar(), 'bar again after a change');
    await p.evaluate(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => /week/i.test(x.textContent)); t && t.click(); }); await p.waitForTimeout(500);
    want(!(await bar()), 'off the Lifts tab the bar hides');
    want(!errs.length, 'page errors: ' + errs.join(' | '));
    await p.close();
  }
  await b.close();
  console.log(bad.length ? 'rest timer FAILED\n' + bad.join('\n') : 'rest timer ok'); process.exit(bad.length ? 1 : 0);
})();
