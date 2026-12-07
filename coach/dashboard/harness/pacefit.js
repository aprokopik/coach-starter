// Learned lift pace (6.226.0, alpha lift_pace): node pacefit.js <page.html>
// On the Lifts tab, steps the minutes down and up and checks every planned session fits at the pace in the coach.json row
// kind lift_pace (2 min to set up plus the learned minutes a set), not at the old 1.25 min a set. Exit 1 on a failure.
const { chromium } = require('./pw');
const path = require('path');
const page = process.argv[2] || 'index.html';
(async () => {
  const b = await chromium.launch(); const bad = []; const want = (c, m) => { if (!c) bad.push(m); };
  const p = await b.newPage({ viewport: { width: 390, height: 780 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('file://' + path.resolve(page)); await p.waitForTimeout(1500);
  await p.evaluate(() => { const t = [...document.querySelectorAll('[role=tab]')].find((x) => /lifts/i.test(x.textContent)); t && t.click(); }); await p.waitForTimeout(900);
  const pace = await p.evaluate(() => { const r = window.CX.app.kind('lift_pace')[0]; return r && window.CX.app.kind('alpha').some((a) => a.id === 'lift_pace') ? Number(r.min_per_set) : null; });
  want(pace && pace > 1.25, 'coach.json has a learned lift_pace row above 1.25 with the switch on: ' + pace);
  const st = () => p.evaluate(() => { const t = document.querySelector('.lx-time'); return t ? { mins: Number((t.textContent.match(/(\d+)\s*min/) || [])[1]), sets: [...document.querySelectorAll('#l-ex .lx-row:not(.off)')].reduce((s, r) => s + r.querySelectorAll('input[data-f="reps"]').length, 0) } : null; });
  const s0 = await st(); want(s0 && s0.mins && s0.sets, 'the Lifts tab shows minutes and sets: ' + JSON.stringify(s0));
  if (pace && s0) {
    const seen = [];
    for (const k of ['−', '−', '+', '+']) {
      const x = await st(); seen.push(x);
      if (x.mins <= Number(s0.mins)) want(2 + x.sets * pace <= x.mins + 0.01, `${x.mins} min holds ${x.sets} sets: more than fit at ${pace} min a set`);
      await p.click(`.lx-tbtn >> text=${k}`); await p.waitForTimeout(400);
    }
    want(seen.some((x) => 2 + x.sets * 1.25 < x.mins - 2 * 1.25), 'some step would have fit 2+ more sets at the old 1.25: ' + JSON.stringify(seen));
  }
  want(!errs.length, 'page errors: ' + errs.join(' | '));
  await b.close();
  console.log(bad.length ? 'lift pace FAILED\n' + bad.join('\n') : 'lift pace ok'); process.exit(bad.length ? 1 : 0);
})();
