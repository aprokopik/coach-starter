// The status word on Today reads in its level's colour (Dec 4, 2026: "Primed" drew near black on the green card in dark, because
// the facelift dropped the Primed and Stressed fill but an older style.css rule still set the word to the card surface colour).
// In light and dark at 390 px: Ready and Ease off draw the word in the card's level colour (--o-lv); Primed and Stressed draw it on
// a pill of the level colour (Nov 18, 2026 pick). Either way the word reads at least 3:1 against what is behind it (large text).
// Exit 1 on a failure. A safe_push.py page check (6.193.1).
// node readyword.js <page.html> [--shots <dir>]
const { chromium } = require('./pw'); const path = require('path'); const fs = require('fs');
const LV = { primed: 'good', ready: 'good', ease_off: 'watch', stressed: 'act' }, FILLED = ['primed', 'stressed'];
const shots = process.argv.indexOf('--shots') > 0 ? process.argv[process.argv.indexOf('--shots') + 1] : null;
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = [], ok = [];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  for (const mode of ['light', 'dark']) {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, colorScheme: mode, deviceScaleFactor: shots ? 2 : 1 });
    await p.goto('file://' + path.resolve(process.argv[2]) + '?datamode=' + mode); await p.waitForTimeout(1500);
    await p.click('#tab-today'); await p.waitForTimeout(400);
    for (const [lv, s] of Object.entries(LV)) {
      const r = await p.evaluate(([lv, s]) => {
        const hero = document.getElementById('t-hero'), g = document.getElementById('t-ready-g'), w = document.getElementById('t-ready');
        if (!hero || !g || !w) return { miss: true };
        hero.dataset.lv = lv; g.dataset.s = s; w.textContent = { primed: 'Primed', ready: 'Ready', ease_off: 'Ease off', stressed: 'Stressed' }[lv];
        const cv = document.createElement('canvas').getContext('2d');
        const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
        const probe = document.createElement('span'); probe.style.color = 'var(--o-lv)'; hero.appendChild(probe);
        const want = rgb(getComputedStyle(probe).color); probe.remove();
        const got = rgb(getComputedStyle(w).color), fill = getComputedStyle(w).backgroundColor, filled = !/,\s*0\)$/.test(fill) && fill !== 'transparent';
        let e = filled ? w : hero, bg = null; for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && c !== 'transparent' && !/,\s*0\)$/.test(c)) { bg = c; break; } }
        const L = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const a = L(got), z = L(rgb(bg || 'white')); const ratio = (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05);
        return { want, got, ratio, filled, fillc: filled ? rgb(fill) : null };
      }, [lv, s]);
      if (r.miss) { bad.push(`${mode} ${lv}: status card not found`); continue; }
      const near = (a) => a && r.want.every((v, i) => Math.abs(v - a[i]) <= 2);
      const same = FILLED.includes(lv) ? r.filled && near(r.fillc) : !r.filled && near(r.got);
      const line = `${mode} ${lv}: word rgb(${r.got})${r.filled ? ' on fill rgb(' + r.fillc + ')' : ''} level colour rgb(${r.want}) contrast ${r.ratio.toFixed(2)}`;
      (same && r.ratio >= 3 ? ok : bad).push(line);
      if (shots) { await p.waitForTimeout(150); const box = await p.$('#t-day'); const hb = await (await p.$('#t-hero')).boundingBox(); const db = await box.boundingBox();
        await p.screenshot({ path: `${shots}/${lv}-${mode}.png`, clip: { x: 0, y: Math.max(0, db.y - 12), width: 390, height: hb.y + hb.height - db.y + 24 } }); }
    }
    await p.close();
  }
  await b.close();
  console.log(bad.length ? 'STATUS WORD NOT IN ITS LEVEL COLOUR\n' + bad.join('\n') : 'OK, the status word reads in its level colour for every level, light and dark\n' + ok.join('\n'));
  process.exit(bad.length ? 1 : 0);
})();
