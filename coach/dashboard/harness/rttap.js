// rttap.js (the athlete, Dec 6, 2026: "Tapping jumps the page", on the race tree): on Season, Badges, Race tree, taps every sun, ring
// and badge mid screen and checks the tapped one ends within 3 px of where it was. Two runs like switchhold.js: the window
// scrolls; and, like the Claude app on a phone, a box around the page scrolls and is thrown to its end one frame after the tap.
// A safe_push.py page check. node rttap.js [index.html]; exit 1 on a failure.
const { chromium } = require('./pw'); const path = require('path');
const T = '#r-rt .rt-dot, #r-eb .eb-cell[aria-expanded]';
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = []; let n = 0;
  for (const thrown of [false, true]) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await p.addInitScript(() => { window.__liveData = true; });
    await p.goto(file); await p.waitForTimeout(1500);
    if (thrown) await p.evaluate((T) => { const w = document.createElement('div'); w.id = 'hostbox'; w.style.cssText = 'height:100vh;overflow-y:auto'; const cx = document.getElementById('cx'); cx.parentNode.insertBefore(w, cx); w.append(cx); document.documentElement.style.overflow = 'hidden';
      document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('.rt-dot, .eb-cell')) requestAnimationFrame(() => { w.scrollTop = w.scrollHeight; }); }); });
    const mode = thrown ? 'app box' : 'window';
    await p.click('#tab-races'); await p.waitForTimeout(800);
    const opened = await p.evaluate(() => { const r = document.querySelector('input[name=r-st][value=badges]'); if (!r) return false; r.click(); return true; });
    if (!opened) { bad.push('no Badges choice on Season'); break; }
    await p.waitForTimeout(500);
    for (const sub of ['r-tab-rt', 'r-tab-eb']) {
      await p.evaluate((s) => { const t = document.getElementById(s); if (t) t.click(); }, sub); await p.waitForTimeout(500);
      const ids = await p.evaluate((T) => [...document.querySelectorAll(T)].filter((e) => e.getClientRects().length).map((e) => { const li = e.closest('[data-id]'); return li ? li.dataset.id : null; }).filter(Boolean).slice(0, 12), T);
      for (const id of ids) {
        const r = await p.evaluate(([T, id]) => { const e = [...document.querySelectorAll(T)].find((x) => { const li = x.closest('[data-id]'); return li && li.dataset.id === id; }); if (!e) return null; e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2, top: q.top }; }, [T, id]);
        if (!r) continue; await p.waitForTimeout(120);
        const r2 = await p.evaluate(([T, id]) => { const e = [...document.querySelectorAll(T)].find((x) => { const li = x.closest('[data-id]'); return li && li.dataset.id === id; }); const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2, top: q.top }; }, [T, id]);
        await p.touchscreen.tap(r2.x, r2.y); n++;
        const d = await p.evaluate(async ([T, id, top]) => { let last = 0; const end = performance.now() + 900; while (performance.now() < end) { const e = [...document.querySelectorAll(T)].find((x) => { const li = x.closest('[data-id]'); return li && li.dataset.id === id; }); if (e && e.getClientRects().length) last = e.getBoundingClientRect().top - top; await new Promise((q) => requestAnimationFrame(q)); } return Math.round(last); }, [T, id, r2.top]);
        if (Math.abs(d) > 3) bad.push(`${mode}, ${sub}: ${id} moved ${d} px`);
      }
    }
    await p.close();
  }
  await b.close();
  console.log(`${n} taps; ${bad.length} failed`); bad.forEach((x) => console.log('  ' + x));
  if (!n) { console.log('no taps found'); process.exitCode = 1; }
  if (bad.length) process.exitCode = 1;
})();
