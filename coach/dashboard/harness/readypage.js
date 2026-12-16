// Readiness page (alpha ready_page, 6.245.0; the athlete, Dec 15, 2026, picked C "but make the word bigger"). On the three tab page at
// 360 and 390 px with a morning survey saved: the folded card shows the level word and no score, inputs or Why; it fits the
// width; a tap on the word opens the page with only the Ready card, one back button and the "Why <level> today" lines for the
// survey, watch and today filled from the data; a redraw while open keeps the page; Back folds the card and the other Today
// cards come back; a tab tap closes the page; every level word fits at 360 px. Exit 1 on a failure.
// node readypage.js <page.html>
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const bad = [];
  for (const W of [360, 390]) {
    const p = await b.newPage({ viewport: { width: W, height: 844 } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('file://' + path.resolve(process.argv[2]) + '?tabs=3'); await p.waitForTimeout(1500);
    const on = await p.evaluate(() => !!(window.CX && CX.app && CX.app.alpha('ready_page') && CX.readyPage));
    if (!on) { console.log('SKIPPED: alpha ready_page is off in this coach.json'); await b.close(); process.exit(0); }
    await p.evaluate(() => { const T = CX.app.TODAY; CX.feelToday = { date: T, scale: 5, sleep_q: 4, energy: 4, legs: 3, stress: 2, pain: 0, saved_at: new Date().toISOString() }; CX.renderEarly(); });
    await p.waitForTimeout(300);
    const shown = (id) => { const e = document.getElementById(id); return !!(e && e.offsetParent && e.getBoundingClientRect().height > 0); };
    const fold = await p.evaluate((shownS) => { const shown = eval(shownS); const h = document.getElementById('t-hero');
      return { h: h.getBoundingClientRect().height, rs: shown('t-rs'), why: shown('t-why-btn'), go: shown('t-rp-go'), edge: !!(document.querySelector('#t-hero > #t-rp-edge .td-nm-pt') && Math.abs(document.getElementById('t-rp-edge').getBoundingClientRect().bottom - h.getBoundingClientRect().bottom) < 2), wide: document.documentElement.scrollWidth > innerWidth,
        word: getComputedStyle(document.querySelector('#t-hero .ck-ready')).fontSize }; }, shown.toString());
    if (fold.rs || fold.why) bad.push(`${W}: folded card still shows ${fold.rs ? 'the score' : 'Why this call'}`);
    if (!fold.go) bad.push(`${W}: no arrow on the folded card`);
    if (fold.wide) bad.push(`${W}: page wider than the screen`);
    if (fold.h > 160) bad.push(`${W}: folded card ${Math.round(fold.h)} px, over 160 (was 186)`);
    if (!fold.edge) bad.push(`${W}: no score bar on the card's bottom edge`);
    if (parseFloat(fold.word) < 44) bad.push(`${W}: level word ${fold.word}, not bigger`);
    // every level word fits beside the arrow at this width
    const fit = await p.evaluate(() => { const w = document.getElementById('t-ready'), out = [];
      for (const t of ['Primed', 'Ready', 'Ease off', 'Stressed']) { w.textContent = t; const r = w.getBoundingClientRect(), g = document.getElementById('t-rp-go').getBoundingClientRect(); if (r.right > g.left + 2) out.push(t); } return out; });
    if (fit.length) bad.push(`${W}: level word runs under the arrow: ${fit.join(', ')}`);
    await p.evaluate(() => CX.renderEarly());
    await p.click('#t-hero .ck-ready'); await p.waitForTimeout(300);
    const pg = await p.evaluate((shownS) => { const shown = eval(shownS);
      const tiles = [...document.querySelectorAll('#today .ck-tile, #today > *')].filter((e) => e.offsetParent && !e.contains(document.getElementById('t-hero')) && e.id !== 't-day' && !e.classList.contains('rp-back'));
      const backs = [...document.querySelectorAll('.t3-back, .rp-back')].filter((e) => !e.hidden && e.offsetParent).length;
      const dl = [...document.querySelectorAll('#t-rp-why dt')].map((e) => e.textContent + ': ' + e.nextElementSibling.textContent);
      return { open: CX.readyPage.isOpen(), other: tiles.map((e) => e.id || e.className), backs, dl, h: (document.querySelector('#t-rp-why h3') || {}).textContent, rs: shown('t-rs'), why: shown('t-why-btn') }; }, shown.toString());
    if (!pg.open) bad.push(`${W}: a tap on the word did not open the page`);
    if (pg.other.length) bad.push(`${W}: page still shows ${pg.other.join(', ')}`);
    if (pg.backs !== 1) bad.push(`${W}: ${pg.backs} back buttons, want 1`);
    if (pg.why) bad.push(`${W}: page still shows Why this call`);
    const want = { Survey: /Energy 4, legs 3/, Watch: /\S/, Today: /\S/ };
    for (const [k, re] of Object.entries(want)) if (!pg.dl.some((l) => l.startsWith(k + ': ') && re.test(l.slice(k.length + 2)))) bad.push(`${W}: Why has no filled ${k} line (${pg.dl.join(' | ')})`);
    if (!/^Why .+ today$/.test(pg.h || '')) bad.push(`${W}: Why heading reads "${pg.h}"`);
    if (pg.dl.some((l) => /σ|z |facts\.json|SD/.test(l))) bad.push(`${W}: Why lines carry coach notation: ${pg.dl.join(' | ')}`);
    await p.evaluate(() => CX.app.renderToday()); await p.waitForTimeout(200);
    const keep = await p.evaluate(() => CX.readyPage.isOpen() && !!document.querySelector('#t-rs #t-rp-why, #t-hero #t-rp-why'));
    if (!keep) bad.push(`${W}: a redraw while open lost the page or its Why`);
    await p.click('#t-rp-back'); await p.waitForTimeout(200);
    const back = await p.evaluate(() => ({ open: CX.readyPage.isOpen(), wk: !!(document.getElementById('t-workout') && document.getElementById('t-workout').offsetParent) }));
    if (back.open || !back.wk) bad.push(`${W}: Back did not bring Today back`);
    await p.click('#t-hero .ck-ready'); await p.waitForTimeout(200);
    await p.evaluate(() => { const t = [...document.querySelectorAll('#cx-bar [role=tab], #cx-bar button')].find((x) => /plan/i.test(x.textContent)); t && t.click(); }); await p.waitForTimeout(300);
    if (await p.evaluate(() => CX.readyPage.isOpen())) bad.push(`${W}: leaving Today left the page open`);
    if (errs.length) bad.push(`${W}: page error ${errs[0]}`);
    await p.close();
  }
  await b.close();
  console.log(bad.length ? 'READINESS PAGE FAILED\n' + bad.join('\n') : 'OK, the Readiness card folds to its word and opens its page with plain Why lines, at 360 and 390 px');
  process.exit(bad.length ? 1 : 0);
})();
