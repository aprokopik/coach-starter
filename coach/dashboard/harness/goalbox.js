// Goals in the boxes (6.231.0, alpha lift_goal_boxes; the athlete, Dec 9, 2026, mid lift: "Id also like to see the goal weight /reps
// more readily", picked B "Boxes show the goal"). Seeds Long Life Lifts sessions shaped like his Dec 6 and Dec 2 logs, opens
// Lifts on Wed Dec 9, 2026 at 390 px and checks: every empty box of a lift whose aim is numbers shows that aim (weight above
// reps, the same on every set, the + set row too), at least one lift's goal differs from last time (so the boxes moved off
// last time), lifts with no history keep the range, and a block Done with nothing typed saves no set (grey stays a hint).
// node goalbox.js [index.html]; exit 1 on a failure. A safe_push.py page check.
const { chromium } = require('./pw'); const path = require('path');
const S = (lb, reps) => ({ lb, reps });
const seed = {
  'lift_log/2026-12-06': { date: '2026-12-06', routine: 'lll', routine_name: 'Long Life Lifts', rpe: 4, note: '', skip_why: {}, skipped: [], done: ['1a', '2b'],
    ids: { '1a': 'front_squat_pause', '2b': 'incline_db_bench' }, sets: { '1a': [S(85, 5), S(105, 5)], '2b': [S(50, 11), S(50, 11), S(50, 6)] } },
  'lift_log/2026-12-02': { date: '2026-12-02', routine: 'hotel_db', routine_name: 'Hotel', rpe: 4, note: '', skip_why: {}, skipped: [], done: ['db_rdl'],
    ids: { db_rdl: 'db_rdl' }, sets: { db_rdl: [S(50, 10), S(50, 10), S(50, 10)] } } };
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });
  const p = await ctx.newPage(); const bad = []; p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.clock.install({ time: new Date('2026-12-09T19:30:00-05:00') });
  await p.addInitScript((s) => { window.__seed = s; window.__liveData = true; }, seed);
  await p.goto(file); await p.clock.runFor(2500);
  const on = await p.evaluate(() => window.CX.app.kind('alpha').some((a) => a.id === 'lift_goal_boxes'));
  if (!on) { console.log('lift_goal_boxes is off in coach.json: nothing to check'); await b.close(); process.exit(0); }
  if (await p.$('#tab-lifts')) await p.click('#tab-lifts'); else await p.click('#t3-lift');
  await p.clock.runFor(1200);
  // the + set row gets the goal too
  await p.evaluate(() => { const r = document.querySelector('#l-ex .lx-row[data-ex="1a"]'); r && r.querySelector('.lx-addh') && r.querySelector('.lx-addh').click(); });
  await p.clock.runFor(300);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#l-ex .lx-row:not(.off):not(.done)')].map((r) => ({ ex: r.dataset.ex,
    hint: (r.querySelector('.lx-hint') || {}).textContent || '',
    sets: [...r.querySelectorAll('.lx-set')].map((g) => ({ lb: (g.querySelector('[data-f="lb"]') || {}).placeholder, reps: (g.querySelector('[data-f="reps"]') || {}).placeholder })) })));
  let checked = 0, moved = 0;
  for (const r of rows) {
    const m = /aim (BW|\+?[\d.]+)×(\d+)(?: a side)?(?: again \(felt Hard\))?$/.exec(r.hint.trim()) || /aim (\d+)(?: s)?(?: a side)?$/.exec(r.hint.trim());
    const last = /Last time ([\d.]+) lb \d+×(\d+)/.exec(r.hint);
    if (!m) { if (!/Last time/.test(r.hint) && r.sets.some((s) => s.reps && !/–|reps|sec|^\d+$/.test(s.reps))) bad.push(`${r.ex}: no history but boxes read ${JSON.stringify(r.sets)}`); continue; }
    const [w, reps] = m.length === 3 ? [m[1].replace('+', ''), m[2]] : [null, m[1]];
    r.sets.forEach((s, i) => {
      if (s.reps !== reps) bad.push(`${r.ex} set ${i + 1}: reps box reads ${s.reps}, goal is ${reps}`);
      if (w && s.lb !== undefined && s.lb !== w) bad.push(`${r.ex} set ${i + 1}: weight box reads ${s.lb}, goal is ${w}`);
    });
    checked++; if (last && (last[1] !== w || last[2] !== reps)) moved++;
  }
  if (checked < 2) bad.push('fewer than two lifts with a numeric aim on the seeded page: ' + JSON.stringify(rows.map((r) => [r.ex, r.hint])));
  if (!moved) bad.push('no lift shows a goal different from last time: the boxes still read last time');
  const sq = rows.find((r) => r.ex === '1a'); if (!sq || sq.sets.length < 3) bad.push('front squat + set row missing: ' + JSON.stringify(sq));
  // grey goals are hints: a block Done with nothing typed saves no set
  const w0 = await p.evaluate(() => window.__harness.writes.length);
  await p.evaluate(() => document.querySelectorAll('#l-ex .lx-bdone').forEach((x) => x.click())); await p.clock.runFor(1200);
  const saved = await p.evaluate((w0) => window.__harness.writes.slice(w0).filter((w) => w[0].startsWith('lift_log/2026-12-09')).map((w) => JSON.parse(w[1])).filter((d) => Object.values(d.sets || {}).some((a) => a.some((s) => s && (s.reps !== null || s.lb !== null)))), w0);
  if (saved.length) bad.push('Done saved grey goal numbers: ' + JSON.stringify(saved[0].sets));
  console.log(bad.length ? bad.join('\n') : `goal boxes OK: ${checked} lifts show their goal on every set, ${moved} differ from last time`);
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
