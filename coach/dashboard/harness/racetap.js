// Next race track tap (the athlete, Dec 2, 2026: "race card is not selecting to show name"). On Today, taps every stop on the Next race
// track: the label row must show that stop's name, the stop must look picked, and the name must stay through a full redraw
// (window.CX.render(), as a data arrival or a theme switch does) until 5 s pass; then the A race at the end looks picked again.
// Runs with window.__liveData (fresh read-only data each call, like the live runtime). Exit 1 on a failure.
// A safe_push.py page check (6.186.1).  node racetap.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  if (await p.$('#tab-today')) { await p.click('#tab-today'); await p.waitForTimeout(400); }
  const state = () => p.evaluate(() => { const t = document.querySelector('#t-race .ck-race-track'); if (!t) return null; const l = t.querySelector('.ck-rt-lab'), k = l.querySelector('.o-rt-pick');
    const vis = (n) => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && n.textContent.trim() !== '';
    return { picked: [...t.querySelectorAll('.ck-rt-stop.is-picked')].map((s) => s.dataset.name || '?'), pick: vis(k) ? k.textContent : '', end: (t.querySelector('.ck-rt-stop.is-end') || {}).dataset || {} }; });
  const s0 = await state();
  if (!s0) { console.log('no Next race track on Today (no race booked?): nothing to check'); await b.close(); return; }
  if (s0.pick) bad.push('before a tap the label already shows a pick: ' + s0.pick);
  const n = await p.$$eval('#t-race .ck-rt-stop', (a) => a.length);
  if (!n) bad.push('the track has no stops');
  for (let i = 0; i < n; i++) {
    const want = await p.evaluate((i) => { const s = document.querySelectorAll('#t-race .ck-rt-stop')[i]; return s && s.dataset.name; }, i);
    if (!want) { bad.push(`stop ${i} has no name`); continue; }
    const box = await p.evaluate((i) => { const s = document.querySelectorAll('#t-race .ck-rt-stop')[i]; s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, i);
    await p.touchscreen.tap(box.x, box.y); await p.waitForTimeout(150);
    let s = await state();
    // a stop sharing its spot with another (a test on a race day) may resolve to that one; the name must still be one of them
    if (!s.pick) { bad.push(`tap on "${want}": no name shows`); continue; }
    if (s.picked.length !== 1 || s.picked[0] !== s.pick) bad.push(`tap on "${want}": picked ${JSON.stringify(s.picked)}, label "${s.pick}"`);
    await p.evaluate(() => window.CX.render()); await p.waitForTimeout(150);
    const r = await state(); if (r.pick !== s.pick) bad.push(`tap on "${want}": a redraw dropped the name (now "${r.pick}")`);
    // a second tap on the same stop clears it
    await p.touchscreen.tap(box.x, box.y); await p.waitForTimeout(150);
    s = await state(); if (s.pick) bad.push(`second tap on "${want}" did not clear the name`);
  }
  // after 5 s the pick ends by itself and the A race at the end looks picked
  const st = await p.evaluate(() => { const s = document.querySelector('#t-race .ck-rt-stop'); const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.touchscreen.tap(st.x, st.y); await p.waitForTimeout(5400);
  const e = await state(); if (e.pick) bad.push('the name still shows after 5 s'); if (e.end.name && (e.picked.length !== 1 || e.picked[0] !== e.end.name)) bad.push('after 5 s the A race does not look picked');
  console.log(JSON.stringify({ stops: n, bad }, null, 1)); if (bad.length) process.exitCode = 1;
  await b.close();
})();
