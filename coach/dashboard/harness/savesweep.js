// savesweep.js (6.105.0): every tap that saves must land in the store (the athlete, Nov 15, 2026: dashboard taps stopped saving,
// and nothing on screen said so; root cause the 6.77.0 Proxy around the frozen live store, which the unfrozen stand-in hid).
// Taps every button on every tab, once, against the stand-in store (frozen like the live one since 6.105.0), then checks:
//   1. every store kind in savesweep-expect.json got at least one write (a tap that used to save still saves),
//   2. no page error and no failed save the page recorded (window.CX.saveLog),
//   3. with every write refused (__failWrites), the tapped card shows the red "Not saved" chip (6.111.0; the top bar is gone, the athlete: "less intrusive"),
//      checked on screen right after each failed tap (6.149.1), and at the end of each tab still on the page.
// Usage: node savesweep.js <page.html> [--learn]   (--learn prints the kinds written, to refresh savesweep-expect.json)
// Exit 1 on a failure. Build the page with build.py --lvx so the level up screen and its "Thanks, coach" are in the sweep.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const TABS = ['today', 'checkins', 'week', 'lifts', 'trends', 'goals', 'races'];
const SKIP = /^(Open Garmin|Refresh|Reload)/i; // links out and the fresh-data pull do not save to the store

async function sweep(b, page, fail) {
  const kinds = new Set(), errs = [], saveLog = []; let win = false;
  for (const tab of TABS) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    p.on('pageerror', (e) => errs.push(tab + ': ' + e.message.slice(0, 140)));
    if (fail) await p.addInitScript(() => { window.__failWrites = true; });
    await p.goto('file://' + page); await p.waitForTimeout(1500);
    // count the buttons with the tab open, and again as taps add more (Nov 17, 2026: counted on the first tab, the sweep ran out
    // before the Lifts set Done buttons once the day picker added 8 buttons above them, so lift_log looked missing)
    if (tab === 'today') win = await p.evaluate(() => !!document.querySelector('.td-lvx-card')); // a level up to show in this data
    await p.evaluate((t) => { const b = document.getElementById('tab-' + t); if (b) b.click(); }, tab); await p.waitForTimeout(300);
    let tapSeen = await p.evaluate(() => ((window.CX && window.CX.saveLog) || []).length);
    for (let i = 0; i < 400; i++) {
      if (i >= await p.evaluate(() => document.querySelectorAll('button').length)) break;
      await p.evaluate((t) => { const b = document.getElementById('tab-' + t); if (b && b.getAttribute('aria-selected') !== 'true') b.click(); }, tab);
      // the check-in folds to a slim bar that opens in place (6.178.0): open it the way a person does, by tapping its title
      await p.evaluate(() => document.querySelectorAll('#t-qc:not(.qc-open) .ck-tile-head').forEach((h) => h.click()));
      const ok = await p.evaluate(([i, skip]) => {
        const all = [...document.querySelectorAll('button')]; const el = all[i];
        if (!el || el.disabled || el.id.startsWith('tab-') || new RegExp(skip, 'i').test(el.textContent.trim())) return false;
        // the routine row (Change) swaps the Lifts session for a routine list, so
        // the sweep never reached a set box again and lift_log went missing (Nov 17, 2026); the list's Use today still saves lift_choice
        if (el.matches('#l-pick .lx-rt')) return false;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height || el.closest('[hidden]')) return false;
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); el.click(); return true;
      }, [i, SKIP.source]);
      if (ok) await p.waitForTimeout(fail ? 30 : 15);
      // 6.149.1: with writes refused, every tap that failed must show the red chip right then, on screen (the end of tab count
      // below missed it once a later tap opened a race with no Kit card; the chip itself had been hidden by the card's own text)
      if (ok && fail) { await p.waitForTimeout(120); const c = await p.evaluate((seen) => { const t = ((window.CX && window.CX.saveLog) || []).slice(seen).filter((x) => /^tap /.test(x));
        const chip = [...document.querySelectorAll('.cx-unsaved')].some((x) => x.getBoundingClientRect().height && !x.closest('[hidden]')); return { n: (window.CX.saveLog || []).length, t, chip }; }, tapSeen);
        if (c.t.length && !c.chip) errs.push(`${tab}: refused ${c.t[0]} with no Not saved chip on screen`); tapSeen = c.n; }
    }
    await p.waitForTimeout(fail ? 1500 : 600);
    const r = await p.evaluate(() => ({ writes: window.__harness.writes.map((w) => w[0].split('/')[0]), log: (window.CX && window.CX.saveLog) || [],
      line: (document.body.innerText.match(/Not saved/g) || []).length + document.querySelectorAll('.cx-unsaved').length, /* a chip on a card a later tap hid (a race with no Kit) still counts: it shows when the card does */ failed: window.__harness.failed || 0 }));
    r.writes.forEach((k) => kinds.add(k)); saveLog.push(...r.log.map((x) => tab + ': ' + x));
    if (fail) { const taps = r.log.filter((x) => /^tap /.test(x)); if (taps.length && !r.line) errs.push(`${tab}: refused ${taps.join('; ') || 'probe only'}, Not saved lines ${r.line}`); }
    await p.close();
  }
  return { kinds: [...kinds].sort(), errs, saveLog, win };
}

(async () => {
  const page = path.resolve(process.argv[2] || 'index.html'), learn = process.argv.includes('--learn');
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ok = await sweep(b, page, false);
  if (learn) { console.log(JSON.stringify(ok.kinds)); await b.close(); return; }
  const expect = JSON.parse(fs.readFileSync(path.join(__dirname, 'savesweep-expect.json'), 'utf8')).kinds;
  // 6.174.0: seen/levelups is written by the level up screen's Thanks, coach; a week with no win has no screen, so no seen write
  const missing = expect.filter((k) => !ok.kinds.includes(k) && (ok.win || k !== 'seen'));
  const bad = await sweep(b, page, true);
  await b.close();
  const out = { written: ok.kinds, win: ok.win, missing, errors: ok.errs, failed_saves: ok.saveLog, refused_run: bad.errs };
  console.log(JSON.stringify(out, null, 1));
  if (missing.length || ok.errs.length || out.failed_saves.length || bad.errs.length) process.exitCode = 1;
})();
