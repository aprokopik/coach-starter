// Switch flash (6.214.2; the athlete, Dec 6, 2026: "I still see the old 7 tabs durring boot up"). On the phone the coach data, which
// holds the feature switches, lands after the first draw, so a part a switch changes showed its old look until then. This
// opens the page with the coach data held 1.5 s (window.__holdData, dash.js) and checks every 100 ms until it lands:
//   1. with three_tabs on (?tabs=3), no button of the seven tab bar is ever visible, and the three tab bar shows once it lands;
//   2. no part that shows while the switches are unknown is gone once they turn on but there with them off (a flash of the
//      old version, any switch). Fix: mark the part data-sw (keeps its place) or data-sw="out" in index.html.
//   3. with three_tabs remembered on this device, the bar shows Today, Plan and Progress at once, then the real tabs.
// Exit 1 on a failure. A safe_push.py page check.  node swflash.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = [];
  const seen = () => [...document.querySelectorAll('[id]')].filter((n) => !n.closest('svg') && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden').map((n) => n.id);
  const open = async (q, hold) => {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await p.addInitScript((h) => { window.__liveData = true; if (h) window.__holdData = { coach: h }; }, hold);
    await p.goto(file + q); return p;
  };
  // the page with every switch as the data has it, the coach data held
  const p = await open('?tabs=3', 1500), early = new Set(); let sevens = 0;
  for (let t = 0; t < 14; t++) {
    await p.waitForTimeout(100);
    const s = await p.evaluate(seen);
    if (await p.evaluate(() => window.CX && window.CX.app && /^(ok|error)$/.test(dash.data('coach').status))) break;
    s.forEach((x) => early.add(x)); if (s.some((x) => /^tab-/.test(x))) sevens++;
  }
  await p.waitForTimeout(1200);
  const t3 = await p.evaluate(() => document.documentElement.classList.contains('t3'));
  const onSet = new Set(await p.evaluate(seen));
  if (!t3) { console.log('three_tabs is not on in this data: the seven tab check is skipped'); }
  else {
    if (sevens) bad.push(`the seven tab bar showed in ${sevens} checks while the coach data loaded`);
    for (const t of ['today', 'plan', 'progress']) if (!onSet.has('t3-' + t)) bad.push(`#t3-${t} does not show once the coach data lands`);
  }
  // 3. remembered layout (6.215.0): with cx-t3 = 1 on this device, Today, Plan and Progress show before the coach data lands
  if (t3) {
    const r = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    r.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await r.addInitScript(() => { window.__liveData = true; window.__holdData = { coach: 1500 }; try { localStorage.setItem('cx-t3', '1'); } catch (e) { /* file page */ } });
    await r.goto(file + '?tabs=3'); await r.waitForTimeout(300);
    const pre = await r.evaluate(() => [...document.querySelectorAll('.cx-tabs button')].filter((n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n.parentElement).visibility !== 'hidden').map((n) => n.textContent.trim()));
    if (pre.join(',') !== 'Today,Plan,Progress') bad.push(`remembered three tabs: the bar showed [${pre.join(', ')}] while the coach data loaded`);
    await r.waitForTimeout(2000);
    const after = await r.evaluate(() => [...document.querySelectorAll('.cx-tabs button')].filter((n) => n.getClientRects().length > 0).map((n) => n.id || n.className));
    if (after.join(',') !== 't3-today,t3-plan,t3-progress') bad.push(`remembered three tabs: after the data the bar is [${after.join(', ')}]`);
    await r.close();
  }
  // the same page with three_tabs held off (data-tabs="7"), nothing held
  const q = await open('', 0); await q.waitForTimeout(1500);
  const offSet = new Set(await q.evaluate(seen));
  if (!offSet.has('tab-today')) bad.push('#tab-today does not show on the seven tab page');
  const flash = [...early].filter((x) => !onSet.has(x) && offSet.has(x));
  if (t3 && flash.length) bad.push('showed while the switches were unknown, then a switch took it away: #' + flash.join(', #'));
  await b.close();
  if (bad.length) { console.log('swflash: FAIL\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log(`swflash: ok (${early.size} parts seen while loading, no switch flash)`);
})();
