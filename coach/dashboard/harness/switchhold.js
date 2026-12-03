// Switches hold still (the athlete, Dec 2, 2026: "a small jump in screen when toggling between"; Dec 3: "Changing levels her makes the
// page jump", the Close up / Nearby levels / All levels switch on a Strength panel). Finds every switch-like control on every tab
// the same way hold.js does (a segmented option, a pressed-state button, a tab inside a page, a dropdown; the tile switch and Time
// for more kinds), as the tab draws and inside each opened Fitness panel, and taps each one mid screen. Two runs: the window
// scrolls; and, like the Claude app on a phone, a box around the page scrolls and is thrown to its end one frame after the tap
// (6.190.1's check ran only the first, so the Strength zoom switch passed here and jumped on the phone). The tapped control must
// end within 3 px of where it was. Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check (6.190.2).
// node switchhold.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
const SW = 'label.ck-seg-opt, .ft-tile > .ft-tog button, .lx-xsw button, [aria-pressed], [role=tab], select';
const TABS = ['today', 'week', 'lifts', 'trends', 'goals', 'races'];
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = []; let n = 0;
  for (const thrown of [false, true]) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await p.addInitScript(() => { window.__liveData = true; });
    await p.goto(file); await p.waitForTimeout(1500);
    if (thrown) await p.evaluate((SW) => { const w = document.createElement('div'); w.id = 'hostbox'; w.style.cssText = 'height:100vh;overflow-y:auto'; const cx = document.getElementById('cx'); cx.parentNode.insertBefore(w, cx); w.append(cx); document.documentElement.style.overflow = 'hidden';
      const go = (e) => { if (e.target && e.target.closest && e.target.closest(SW) && !e.target.closest('.cx-tabs')) requestAnimationFrame(() => { w.scrollTop = w.scrollHeight; }); };
      document.addEventListener('click', go); document.addEventListener('change', go); }, SW);
    const mode = thrown ? 'app box' : 'window';
    // the switches on screen now: [selector index, label], skipping the tab bar, disabled and hidden ones
    const list = () => p.evaluate((SW) => [...document.querySelectorAll(SW)].map((e, k) => [e, k]).filter(([e]) => e.getClientRects().length && !e.closest('.cx-tabs, [hidden]') && !e.matches(':disabled') && !(e.querySelector && e.querySelector('input:disabled')) && e.closest('.page:not([hidden]), #cx'))
      .map(([e, k]) => [k, ((e.textContent || '').trim() || e.getAttribute('aria-label') || e.tagName).slice(0, 24)]), SW);
    const one = async (k, label, where) => {
      const at = await p.evaluate(([SW, k]) => { const e = document.querySelectorAll(SW)[k]; if (!e) return null; e.scrollIntoView({ block: 'center' }); return true; }, [SW, k]); if (!at) return;
      await p.waitForTimeout(120);
      const r = await p.evaluate(([SW, k]) => { const e = document.querySelectorAll(SW)[k]; const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const a = e.parentElement && e.parentElement.closest('[id]');
        return hit && (e.contains(hit) || hit.contains(e)) ? { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, sel: e.matches('select'), aid: a ? a.id : null, i: a ? [...a.querySelectorAll(SW)].indexOf(e) : -1 } : null; }, [SW, k]);
      if (!r) return;
      if (r.sel) { const h = (await p.$$(SW))[k]; const vals = await h.evaluate((s) => [...s.options].map((o) => o.value).filter((v) => v !== s.value)); if (!vals.length) return; await h.selectOption(vals[0]); }
      else await p.touchscreen.tap(r.x, r.y);
      n++;
      // the control is found again like hold.js does: its nearest ancestor with an id and its place among the same controls there
      // (a global index shifts when a view switch, like Scorecard and Map, changes how many controls the page has)
      const d = await p.evaluate(async ([SW, k, top, aid, i]) => {
        const find = () => { const b = aid && document.getElementById(aid); return b && i >= 0 ? b.querySelectorAll(SW)[i] : document.querySelectorAll(SW)[k]; };
        let last = 0; const end = performance.now() + 900; while (performance.now() < end) { const e = find(); if (e && e.getClientRects().length) last = e.getBoundingClientRect().top - top; await new Promise((q) => requestAnimationFrame(q)); } return Math.round(last); }, [SW, k, r.top, r.aid, r.i]);
      if (Math.abs(d) > 3) bad.push(`${mode}, ${where}: "${label}" moved ${d} px`);
    };
    for (const tab of TABS) {
      if (!(await p.$('#tab-' + tab))) continue; await p.click('#tab-' + tab); await p.waitForTimeout(500);
      for (const [k, label] of (await list()).slice(0, 16)) await one(k, label, tab);
    }
    // inside each opened Fitness panel: zoom, Compare with coins, Lift this tracks
    await p.click('#tab-trends'); await p.waitForTimeout(500);
    const tiles = await p.evaluate(() => [...document.querySelectorAll('.ft-tile')].filter((t) => t.getClientRects().length && t.id).map((t) => t.id).slice(0, 16));
    for (const id of tiles) {
      const before = new Set((await list()).map(([k]) => k));
      const ok = await p.evaluate((id) => { const t = document.getElementById(id); const c = t && (t.querySelector(':scope > .nx-card.is-on') || (t.matches('button') ? t : null)); if (!c) return false; c.click(); return true; }, id);
      if (!ok) continue; await p.waitForTimeout(500);
      const inPanel = await p.evaluate((SW) => [...document.querySelectorAll(SW)].map((e, k) => [e, k]).filter(([e]) => e.closest('#mx-ladder, #f-expand') && e.getClientRects().length && !e.matches(':disabled') && !(e.querySelector && e.querySelector('input:disabled'))).map(([e, k]) => [k, ((e.textContent || '').trim() || e.tagName).slice(0, 24)]), SW);
      for (const [k, label] of inPanel.slice(0, 6)) await one(k, label, `${id} panel`);
      await p.evaluate((id) => { const t = document.getElementById(id); const c = t && (t.querySelector(':scope > .nx-card.is-open') || (t.matches('button') ? t : null)); if (c) c.click(); }, id); await p.waitForTimeout(300);
      void before;
    }
    await p.close();
  }
  console.log(JSON.stringify({ taps: n, bad }, null, 1)); if (bad.length || !n) process.exitCode = 1;
  await b.close();
})();
