// Rate opens the form (6.211.1). the athlete, Dec 6, 2026, on the three tab Today: "every time I press it, it just jumps up a little
// bit and does not give me the ability to rate the lift". Root cause: the Rate button scrolled to the Rate a session card, which
// the three tab page keeps inside the shut Check-ins group and a shut "Rate a session" fold. Same day: "I would also like to see
// the done rate my activity directly under the activity" (two-a-days showed one Done box under the last session).
// On the seven tab page and on ?tabs=3, at 390 px: every Rate button on Today (or, on a day with none, the same CX.openRate the
// button calls, so the check does not depend on the day's data) must leave the Rate a session card shown and on screen, its
// title (or, on the three tab page, its fold's title) focused, and the session the button belongs to picked in the form. On a two-a-day, each session's Done line must sit
// under its own session. Exit 1 on a failure. A safe_push.py page check.
// node ratetap.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = [], ok = [];
  for (const q of ['', '?tabs=3']) {
    const lay = q ? 'three tabs' : 'seven tabs';
    const open = async () => { const p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => bad.push(`${lay}: page error: ${e.message}`)); await p.goto(file + q); await p.waitForTimeout(1500); return p; };
    let p = await open();
    // a two-a-day's Done lines: each under its own session
    const place = await p.evaluate(() => [...document.querySelectorAll('#t-planned .td-done-s')].map((n) => {
      let e = n.previousElementSibling; while (e && !e.matches('.td-sess-row')) e = e.previousElementSibling;
      return { order: n.dataset.order, under: e ? e.dataset.order : null };
    }));
    for (const x of place) if (x.order !== x.under) bad.push(`${lay}: the Done line of session ${x.order} sits under session ${x.under}`);
    const n = await p.evaluate(() => document.querySelectorAll('#today .td-rate').length);
    const runs = n ? [...Array(n).keys()] : [-1];
    for (const i of runs) {
      if (i > 0) { await p.close(); p = await open(); }
      const want = await p.evaluate((i) => {
        if (i < 0) { window.CX.openRate(); return null; }
        const btn = document.querySelectorAll('#today .td-rate')[i]; const box = btn.closest('.td-done');
        const m = box && box.querySelector('[data-where]'); const order = box && box.dataset.order;
        btn.click(); return order || null;
      }, i);
      await p.waitForTimeout(900);
      const r = await p.evaluate(() => {
        const f = document.getElementById('t-session'), rc = f ? f.getBoundingClientRect() : null;
        const shut = f && (f.closest('[hidden]') || [...document.querySelectorAll('details')].some((d) => !d.open && d.contains(f)));
        const t = document.activeElement, tr = t && t.getBoundingClientRect(), hit = tr && tr.height ? document.elementFromPoint(Math.max(1, tr.left + 4), tr.top + tr.height / 2) : null;
        let bar = 0; for (let e = document.elementFromPoint(195, 1); e && e !== document.body; e = e.parentElement) { const ps = getComputedStyle(e).position; if (ps === 'sticky' || ps === 'fixed') { bar = e.getBoundingClientRect().bottom; break; } }
        return { covered: !!(tr && tr.height && ((hit && !t.contains(hit)) || tr.top < bar - 1)), there: !!f, shown: !!(rc && rc.height) && !shut, top: rc ? Math.round(rc.top) : null, focus: document.activeElement && (document.activeElement.id || (document.activeElement.matches('summary') && document.activeElement.parentElement.contains(f) ? 'fold:' + document.activeElement.parentElement.id : document.activeElement.tagName)), act: (document.getElementById('fs-act') || {}).value };
      });
      const what = i < 0 ? 'openRate (no Rate button today)' : `Rate button ${i + 1} of ${n}`;
      if (!r.there) bad.push(`${lay}: no Rate a session card`);
      else if (!r.shown) bad.push(`${lay}: ${what} left the Rate a session card hidden`);
      else if (r.top < -2 || r.top > 844 * 0.6) bad.push(`${lay}: ${what} left the Rate a session card off screen (top ${r.top})`);
      else if (r.focus !== 't-session-h' && !/^fold:/.test(r.focus || '')) bad.push(`${lay}: ${what} did not focus the card title (focus on ${r.focus})`);
      else if (r.covered) bad.push(`${lay}: ${what} left the card title under another element (a sticky bar)`);
      else ok.push(`${lay}: ${what} opens the form`);
      if (want) { const ids = await p.evaluate((o) => { const v = (window.CX.app.rowsOk('week_view') || []).find((r) => r.date === window.CX.app.TODAY && String(r.order) === o); return v ? String(v.done_ids || '').split(';').filter(Boolean) : []; }, want);
        if (ids.length && !ids.includes(r.act)) bad.push(`${lay}: ${what} (session ${want}) picked ${r.act} in the form, not ${ids[0]}`); }
    }
    await p.close();
  }
  console.log(bad.length ? bad.join('\n') : ok.join('\n'));
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
