// A lift pick shows at once (the athlete, Dec 7, 2026: "Fix now", after his front squat pick on the Squat tile said "The coach
// switches this row at its next update" and the tile kept the old lift). On Fitness, for each Strength tile with a "Lift this
// tracks" list: pick another logged lift and the tile and its panel must show that lift's figure right away, with no
// "next update" note. Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check (6.222.0).
// node pickshow.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file); await p.waitForTimeout(1500);
  await p.click('#tab-trends'); await p.waitForTimeout(600);
  const coach = await p.evaluate(() => (CX.app.kind('cat_metric') || []).filter((r) => r.s1_alts).map((r) => ({ key: r.key, id: r.s1_id, alts: JSON.parse(r.s1_alts) })));
  if (!coach.length) bad.push('no Strength tile carries s1_alts (key_lifts.slot_figures)');
  let n = 0;
  for (const c of coach) {
    const other = Object.keys(c.alts).find((k) => k !== c.id && c.alts[k].value && c.alts[k].value !== (c.alts[c.id] || {}).value);
    if (!other) continue;
    const t = await p.$('#f-' + c.key); if (!t) { bad.push(`${c.key}: tile not on Fitness`); continue; }
    await t.scrollIntoViewIfNeeded(); await t.click(); await p.waitForTimeout(400);
    // a tile with lift cards (nx) opens its panel from the card of the slot, not the tile itself (Dec 16, 2026: the check went red
    // when the Fitness tiles grew nx cards; the panel and its list were there all along)
    if (!(await p.$('#mx-ladder .mx-pinsel'))) { const nc = await p.$(`#nx-${c.key}-s1`); if (nc) { await nc.click(); await p.waitForTimeout(400); } }
    const sel = await p.$('#mx-ladder .mx-pinsel'); if (!sel) { bad.push(`${c.key}: no Lift this tracks list in the panel`); continue; }
    await sel.selectOption(other); await p.waitForTimeout(400); n++;
    const s = await p.evaluate((k) => ({ tile: (document.getElementById('f-' + k) || {}).textContent || '', panel: (document.getElementById('mx-ladder') || {}).textContent || '' }), c.key);
    const a = c.alts[other];
    if (!s.tile.includes(a.value)) bad.push(`${c.key}: picked ${a.ex}, the tile does not show ${a.value}`);
    if (!s.tile.includes(a.ex)) bad.push(`${c.key}: picked ${a.ex}, the tile does not name it`);
    if (!s.panel.includes(a.ex)) bad.push(`${c.key}: picked ${a.ex}, the panel does not name it`);
    if (/next update/.test(s.panel)) bad.push(`${c.key}: picked ${a.ex}, the panel still says it switches at the next update`);
    await t.click().catch(() => {}); await p.waitForTimeout(300);
  }
  if (!n && coach.length) bad.push('no Strength tile had a second logged lift to pick');
  await b.close();
  if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
  console.log(`pickshow ok: ${n} pick(s) shown at once`);
})();
