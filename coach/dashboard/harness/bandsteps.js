// Band steps only under your band (the athlete, Dec 4, 2026: "not publishing the steps1/2/3 here"; 6.194.0). Opens every Fitness
// tile's Scale list and checks that only the band marked as yours (li.is-here) lists steps. Exit 1 on a failure.
// node bandsteps.js [index.html] [--shot prefix]   (PW_CHROMIUM=/path/to/chromium to use another browser binary)
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const si = process.argv.indexOf('--shot'), shot = si > 0 ? process.argv[si + 1] : null;
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = []; let lists = 0;
  for (const mode of shot ? ['light', 'dark'] : ['light']) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, colorScheme: mode, deviceScaleFactor: shot ? 2 : 1 });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    await p.goto(file); await p.waitForTimeout(1500);
    const keys = await p.evaluate(() => dash.data('coach').data.filter((r) => r.kind === 'marker' && r.tiers && r.section === 'fitness').map((r) => r.key).slice(0, 12));
    let r = [];
    for (const k of keys) {
      await p.evaluate((k) => { window.CX.openTile(k); }, k); await p.click('#tab-today'); await p.click('#tab-trends'); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelectorAll('#f-detail details:not([open])').forEach((d) => { d.open = true; }));
      r = r.concat(await p.evaluate(() => [...document.querySelectorAll('#f-detail ul.ft-tiers')].map((ul) => [...ul.children].map((li) => ({ here: li.classList.contains('is-here'), steps: !!li.querySelector('.ft-subs') })))));
      if (shot && !(await p.$('#shot-done-' + mode)) && await p.$('#f-detail ul.ft-tiers li.is-here .ft-subs')) {
        await (await p.$('#f-detail ul.ft-tiers')).screenshot({ path: `${shot}-${mode}.png` });
        await p.evaluate((m) => { const d = document.createElement('i'); d.id = 'shot-done-' + m; d.hidden = true; document.body.append(d); }, mode);
      }
    }
    lists = r.length;
    r.forEach((l, i) => l.forEach((x, j) => { if (x.steps && !x.here) bad.push(`list ${i} band ${j}: steps on a band that is not yours`); }));
    await p.close();
  }
  await b.close();
  console.log(`${lists} scale lists checked; ${bad.length} problems`); bad.slice(0, 10).forEach((x) => console.log('  ' + x));
  process.exit(bad.length || !lists ? 1 : 0);
})();
