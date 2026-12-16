// Skills bars across a level change (the athlete, Dec 15, 2026: green and yellow bars "don't hold if a level has passed"; 6.244.2).
// Every Skills row on Today that moved, a level up or down included, draws its change on the step bar: green for a gain,
// the outlined amber for a loss, the colour matching the tag. Build with --variant lvdown so one row is a level down.
// node skdelta.js [index.html] [--shots <prefix>]   exit 1 on a failure
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const si = process.argv.indexOf('--shots'), shots = si > 0 ? process.argv[si + 1] : null;
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = []; let rows = [];
  for (const mode of shots ? ['light', 'dark'] : ['light']) {
    const p = await b.newPage({ viewport: { width: 390, height: 900 }, colorScheme: mode, deviceScaleFactor: shots ? 2 : 1 });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await p.goto(file + '?datamode=' + mode); await p.waitForTimeout(2000);
    rows = await p.evaluate(() => [...document.querySelectorAll('#t-progress .td-sk')].map((it) => ({ name: (it.querySelector('.td-sk-nm b') || {}).textContent, tag: (it.querySelector('.td-sk-tag') || {}).textContent || '', steps: !!it.querySelector('.td-sk-steps'), gain: it.querySelectorAll('.td-sk-gain').length, loss: it.querySelectorAll('.td-sk-loss').length })));
    if (shots) { const box = await p.$('#t-progress'); if (box) await box.screenshot({ path: `${shots}-390-${mode}.png` }); }
    await p.close();
  }
  await b.close();
  for (const r of rows) { if (!r.steps) continue; const up = /^(\+|Level up)/.test(r.tag);
    if (up && (!r.gain || r.loss)) bad.push(`${r.name} (${r.tag}): no green gain on the bar`);
    if (!up && (!r.loss || r.gain)) bad.push(`${r.name} (${r.tag}): no outlined loss on the bar`); }
  const lvch = rows.filter((r) => r.tag && !/%/.test(r.tag)); // Level up, +N levels, −1 level, −N levels
  if (!lvch.some((r) => /^−/.test(r.tag))) bad.push('no level down row (build with --variant lvdown): ' + rows.map((r) => r.tag).join(', '));
  console.log(`${rows.length} Skills rows, ${lvch.length} across a level; ${bad.length} problems`); bad.slice(0, 10).forEach((x) => console.log('  ' + x));
  process.exit(bad.length || !rows.length ? 1 : 0);
})();
