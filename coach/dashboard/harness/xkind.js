// Time for more kinds (the athlete, Dec 2, 2026: "bike leg and running leg are actually the same workout" and "selecting seems to jump
// the screen upward"). On Lifts, taps each kind on the Time for more switch: each kind must list its own lifts (no two kinds the
// same), and the switch must stay where it was on screen, mid page and at the very foot of the page. Exit 1 on a failure.
// A safe_push.py page check (6.187.2). From 6.193.3 it also fails when +5, +10 and +15 add no lifts at all.  node xkind.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  if (await p.$('#tab-lifts')) { await p.click('#tab-lifts'); await p.waitForTimeout(500); }
  // 6.193.3 (the athlete, Dec 4, 2026, on a ride day: "Why nothing here?"): every + button reading only "More rest between sets"
  // is a failure on any day, lift day or not (this check passed on that day by finding no switch)
  const tm = await p.$$eval('#l-ex .lx-more3 .lx-tmb', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ')));
  if (tm.length && tm.every((t) => /More rest between sets/.test(t))) bad.push('Time for more adds no lifts: ' + tm.join(' | '));
  const n = await p.$$eval('#l-ex .lx-xsw button', (a) => a.length);
  if (n < 2) { console.log(bad.length ? bad.join('\n') : 'no Time for more switch today (no kinds): + buttons add lifts'); await b.close(); process.exit(bad.length ? 1 : 0); }
  const lists = {};
  for (const where of ['mid', 'foot']) {
    for (let i = 0; i < n; i++) {
      const before = await p.evaluate(([where, i]) => { const s = document.querySelector('#l-ex .lx-xsw');
        if (where === 'foot') window.scrollTo(0, 1e7); else window.scrollBy(0, s.getBoundingClientRect().top - 300);
        const bs = document.querySelectorAll('#l-ex .lx-xsw button'), j = (i + 1) % bs.length; return j; }, [where, i]);
      await p.waitForTimeout(150);
      const top0 = await p.evaluate((j) => document.querySelectorAll('#l-ex .lx-xsw button')[j].getBoundingClientRect().top, before);
      await p.evaluate((j) => document.querySelectorAll('#l-ex .lx-xsw button')[j].click(), before); await p.waitForTimeout(700);
      const r = await p.evaluate((j) => { const x = document.querySelectorAll('#l-ex .lx-xsw button')[j];
        return { top: x.getBoundingClientRect().top, name: x.textContent, list: (document.querySelector('#l-ex .lx-more3') || {}).innerText || '' }; }, before);
      if (Math.abs(r.top - top0) > 4) bad.push(`${where}: tapping ${r.name} moved the switch ${Math.round(r.top - top0)} px`);
      lists[r.name] = r.list.replace(/\d+ sets?/g, '').replace(/\s+/g, ' ').trim();
    }
  }
  const names = Object.keys(lists);
  for (let a = 0; a < names.length; a++) for (let c = a + 1; c < names.length; c++)
    if (lists[names[a]] === lists[names[c]]) bad.push(`${names[a]} and ${names[c]} list the same lifts: ${lists[names[a]].slice(0, 120)}`);
  console.log(bad.length ? bad.join('\n') : `Time for more: ${n} kinds, each its own lifts, switch holds still`);
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
