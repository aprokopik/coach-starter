// Clutter rule 1, one row per title (the athlete, Nov 29, 2026; coach/DASHBOARD.md): every visible title on every tab sits on one line
// at 375 and 390 px (iPhone widths), neither wrapped nor cut with an ellipsis. Titles are card and section headings, session titles, lift names
// and tile names. Exit 1 when one wraps or is cut. A safe_push.py page check (6.178.0).
// node onerow.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
const SEL = ['.ck-tile-head h2', '.ck-tile-head h3', '.ck-session-title', '.td-kind', '.lx-row .ck-row-t', '.lx-bh h3', '.ft-label', '.ck-h3'].join(',');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = [];
  for (const w of [375, 390]) {
    const p = await b.newPage({ viewport: { width: w, height: 800 } }); await p.goto(file); await p.waitForTimeout(1500);
    for (const t of ['today', 'checkins', 'week', 'lifts', 'trends', 'goals', 'races']) {
      if (!(await p.$('#tab-' + t))) continue;
      await p.click('#tab-' + t); await p.waitForTimeout(700);
      const r = await p.evaluate(([t, sel]) => {
        const out = [], panel = document.getElementById(t); if (!panel) return out;
        for (const e of panel.querySelectorAll(sel)) {
          if (!e.getClientRects().length || !e.textContent.trim() || e.closest('.ck-vh,[hidden]')) continue; // read aloud only
          const c = getComputedStyle(e), lh = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.25;
          const cut = c.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1;
          const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), tops = []; // line boxes of the text itself, not the tile's height
          for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (!n.textContent.trim() || n.parentElement.closest('.ft-subt')) continue; /* a grey subtitle may take its own line (rule 1) */ const rg = document.createRange(); rg.selectNodeContents(n); for (const x of rg.getClientRects()) if (x.width > 0) tops.push(x.bottom); }
          const wraps = tops.length > 1 && Math.max(...tops) - Math.min(...tops) > lh * 0.75;
          if (wraps || cut) out.push(`${cut ? 'cut' : 'wraps'}: ${e.id || e.className}: ${e.textContent.trim().slice(0, 60)}`);
        }
        return out;
      }, [t, SEL]);
      for (const x of r) bad.push(`${w} ${t} ${x}`);
    }
    await p.close();
  }
  await b.close();
  console.log(bad.length ? 'TITLES ON MORE THAN ONE ROW\n' + bad.join('\n') : 'OK, every title on one row at 375 and 390 px (iPhone widths)'); process.exit(bad.length ? 1 : 0);
})();
