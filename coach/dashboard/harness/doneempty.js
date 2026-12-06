// Done never logs a set that was not typed (the athlete, Dec 6, 2026: "If I don't enter a weight and reps do not count the exercise as
// done. I accidentally just hit done on an exercise group and it counted the weight and reps from my previous week").
// On Lifts at 390 px, every empty box first gets a number in grey (as last time's figures show), then: 1) every block Done is
// tapped with nothing typed: no box may fill, no lift may fold as done, no lift_log write may carry a set or a done lift;
// 2) one set is typed on the first lift of a block and its Done tapped: that lift folds, the others stay open and the block
// names them, and the saved sets are exactly the one typed set. Exit 1 on a failure. A safe_push.py page check (6.207.0).
// node doneempty.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  if (await p.$('#tab-lifts')) { await p.click('#tab-lifts'); await p.waitForTimeout(600); }
  const grey = () => p.evaluate(() => { let n = 0; for (const i of document.querySelectorAll('#l-ex .lx-sets input')) if (i.value === '') { i.placeholder = String(10 + (n++ % 7)); } return n; });
  const nGrey = await grey();
  const blocks = await p.$$eval('#l-ex .lx-bdone', (a) => a.length);
  if (!blocks) { console.log(bad.length ? bad.join('\n') : 'no block Done on today\'s Lifts page: nothing to check'); await b.close(); process.exit(bad.length ? 1 : 0); }
  const w0 = await p.evaluate(() => window.__harness.writes.length);
  for (let i = 0; i < blocks; i++) { await p.evaluate((i) => document.querySelectorAll('#l-ex .lx-bdone')[i].click(), i); await p.waitForTimeout(150); }
  await p.waitForTimeout(800);
  const r1 = await p.evaluate((w0) => ({
    filled: [...document.querySelectorAll('#l-ex .lx-sets input')].filter((i) => i.value !== '').map((i) => i.getAttribute('aria-label')),
    folded: [...document.querySelectorAll('#l-ex .lx-row.done')].map((r) => r.dataset.ex),
    writes: window.__harness.writes.slice(w0).filter((w) => w[0].startsWith('lift_log/')).map((w) => JSON.parse(w[1])).filter((d) => Object.keys(d.sets || {}).length || (d.done || []).length),
    say: [...document.querySelectorAll('#l-ex .lx-bfoot')].filter((f) => !f.hidden).map((f) => f.innerText) }), w0);
  if (r1.filled.length) bad.push('Done copied grey numbers into: ' + r1.filled.join(', '));
  if (r1.folded.length) bad.push('Done folded lifts with nothing typed: ' + r1.folded.join(', '));
  if (r1.writes.length) bad.push('Done saved untyped work: ' + JSON.stringify(r1.writes[0]));
  if (!r1.say.some((t) => /Enter your sets first/.test(t))) bad.push('no line says to enter sets first: ' + r1.say.join(' | '));
  // 2) a block with two or more lifts: type one set on its first lift, tap its Done
  const k = await p.evaluate(() => [...document.querySelectorAll('#l-ex .lx-block')].findIndex((b) => b.querySelectorAll('.lx-row:not(.off)').length > 1 && b.querySelector('.lx-bdone')));
  if (k >= 0 && !bad.length) { // only on a clean page: after a failed step 1 the lifts are folded and hidden
    const ex = await p.evaluate((k) => document.querySelectorAll('#l-ex .lx-block')[k].querySelector('.lx-row:not(.off)').dataset.ex, k);
    await p.fill(`#l-ex input[data-ex="${ex}"][data-i="0"][data-f="reps"]`, '7');
    await p.evaluate((k) => document.querySelectorAll('#l-ex .lx-block')[k].querySelector('.lx-bdone').click(), k); await p.waitForTimeout(1200);
    const r2 = await p.evaluate(([k, ex]) => { const blk = document.querySelectorAll('#l-ex .lx-block')[k];
      const ws = window.__harness.writes.filter((w) => w[0].startsWith('lift_log/')); const last = ws.length ? JSON.parse(ws[ws.length - 1][1]) : null;
      return { folded: [...blk.querySelectorAll('.lx-row.done')].map((r) => r.dataset.ex), open: [...blk.querySelectorAll('.lx-row:not(.done):not(.off)')].map((r) => r.dataset.ex),
        say: (blk.querySelector('.lx-bfoot') || {}).innerText || '', sets: last ? last.sets : null, done: last ? last.done : null }; }, [k, ex]);
    if (r2.folded.join() !== ex) bad.push(`typed lift ${ex} should fold alone; folded: ${r2.folded.join(', ') || 'none'}`);
    if (!r2.open.length || !/Enter your sets first/.test(r2.say)) bad.push('the untyped lifts should stay open and be named: ' + r2.say);
    if (JSON.stringify(r2.sets) !== JSON.stringify({ [ex]: [{ reps: 7, ...(r2.sets && r2.sets[ex] && 'lb' in r2.sets[ex][0] ? { lb: r2.sets[ex][0].lb } : {}) }] }) || (r2.sets && r2.sets[ex] && r2.sets[ex][0].lb)) bad.push('saved sets should be the one typed set: ' + JSON.stringify(r2.sets));
    if (JSON.stringify(r2.done) !== JSON.stringify([ex])) bad.push('saved done should be only ' + ex + ': ' + JSON.stringify(r2.done));
  }
  console.log(bad.length ? bad.join('\n') : `ok: ${blocks} block Done taps over ${nGrey} grey boxes saved nothing; a typed set folds only its lift`);
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
