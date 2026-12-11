// More info follows the size (the athlete, Nov 30, 2026: "it's a different workout"; Dec 1: "These still arent changing the more info
// data when toggling min/plan/max"). On Today, for every session with Min / Plan / Max (the lead's #t-bounds and each later
// session's own sizes), opens More info and taps each size that can be picked: the size line must name the picked size and show
// that size's text from the day row (min_say, plan_say, max_say, or the lift names / "Skip it today" the page derives), and no
// visible note may carry a planning note (a replan or a dated stamp). Run with the harness data, so it checks today's real
// rows. Exit 1 on a failure. A safe_push.py page check (6.184.1).
// node sizeinfo.js [index.html]      (PW_CHROMIUM=/path/to/chromium to use another browser binary)
const { chromium } = require('./pw'); const path = require('path');
const NOTE = /^(?:replanned\b)|\((?:[^)]*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b[^:]*:/i;
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = []; let seen = 0;
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.goto(file); await p.waitForTimeout(1500);
  if (await p.$('#tab-today')) { await p.click('#tab-today'); await p.waitForTimeout(500); }
  // each session: its size control and its note list (the lead's sits in #t-pdet; a later one's in the panel after its sizes)
  const sessions = await p.evaluate(() => {
    const out = [], fs = [...document.querySelectorAll('#t-workout .td-sizes')].filter((f) => f.getClientRects().length);
    fs.forEach((f, i) => { f.dataset.szi = String(i); out.push(i); });
    return out;
  });
  for (const i of sessions) {
    const opts = await p.evaluate((i) => [...document.querySelectorAll(`#t-workout .td-sizes[data-szi="${i}"] label`)].map((l) => ({ lab: l.childNodes[1] ? l.childNodes[1].textContent.trim() : l.textContent.trim().split(/\s/)[0], on: !l.querySelector('input').disabled })), i);
    // open this session's More info
    await p.evaluate((i) => {
      const f = document.querySelector(`#t-workout .td-sizes[data-szi="${i}"]`);
      if (f.id === 't-bounds') { const m = document.getElementById('t-more'); const btn = m && (m.matches('button') ? m : m.querySelector('button')); if (btn && document.getElementById('t-pdet').closest('[hidden]')) btn.click(); return; }
      let n = f.nextElementSibling; while (n && !n.querySelector('.td-more') && !n.classList.contains('td-more-panel')) n = n.nextElementSibling;
      const btn = n && n.querySelector('.td-more'); if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
    }, i);
    await p.waitForTimeout(200);
    for (const o of opts) {
      if (!o.on) continue;
      await p.evaluate(([i, lab]) => { const l = [...document.querySelectorAll(`#t-workout .td-sizes[data-szi="${i}"] label`)].find((x) => x.textContent.trim().startsWith(lab)); l.click(); }, [i, o.lab]);
      await p.waitForTimeout(250);
      const r = await p.evaluate((i) => {
        const f = document.querySelector(`#t-workout .td-sizes[data-szi="${i}"]`); if (!f) return { gone: true };
        let nl;
        if (f.id === 't-bounds') nl = document.querySelector('#t-pdet .td-notes');
        else { let n = f.nextElementSibling; while (n && !n.classList.contains('td-more-panel')) n = n.nextElementSibling; nl = n && n.querySelector('.td-notes'); }
        if (!nl) return { none: true };
        const vis = (e) => !e.hidden && getComputedStyle(e).display !== 'none';
        const kv = nl.querySelector(':scope > .td-size-kv');
        const lines = [...nl.querySelectorAll(':scope > .wk-kv')].filter(vis).map((x) => (x.querySelector('.wk-kv-v') || x).textContent.trim());
        let h = null; if (f.id === 't-bounds') h = document.querySelector('#t-workout .ck-session-title[data-where^="kind=day"]');
        else { let n = f.previousElementSibling; while (n && !n.classList.contains('td-sess-row')) n = n.previousElementSibling; h = n && n.querySelector('.ck-session-title'); }
        const q = new URLSearchParams((h && h.getAttribute('data-where')) || ''), a = window.CX && window.CX.app;
        const row = a && q.get('date') ? a.kind('day').find((x) => x.date === q.get('date') && String(x.order) === q.get('order')) : null;
        const tk = nl.querySelector(':scope > .td-tgt-kv'), line = f.id === 't-bounds' ? document.getElementById('t-size') : (() => { let n = f.nextElementSibling; while (n && !n.classList.contains('td-size')) n = n.nextElementSibling; return n; })();
        const tg = line && line.querySelector('.td-tgt');
        return { tgt: row ? { min: row.min_tgt, plan: row.plan_tgt, max: row.max_tgt } : null, tgtKv: tk && vis(tk) ? tk.querySelector('.wk-kv-v').textContent : '', tgtLine: tg && !tg.hidden ? tg.textContent : '',
          row: row ? { min: row.min_say, plan: row.plan_say, max: row.max_say } : null, size: kv && vis(kv) ? kv.querySelector('.wk-kv-k').textContent : null, text: kv && vis(kv) ? kv.querySelector('.wk-kv-v').textContent : '', lines, where: (f.closest('[data-where]') || f.previousElementSibling || {}).id || f.id || 'session ' + i };
      }, i);
      seen++;
      if (r.gone) { bad.push(`session ${i}: the size control left the page after tapping ${o.lab}`); continue; }
      if (r.none) continue; // a session with no notes at all has no More info to follow
      const want = r.row && r.row[{ Min: 'min', Plan: 'plan', Max: 'max' }[o.lab]];
      if (want && (r.size !== o.lab || r.text !== String(want).split(' · ').join('\n'))) bad.push(`session ${i}: picked ${o.lab}; More info should show "${String(want).slice(0, 50)}" but shows ${r.size ? r.size + ': ' + r.text.slice(0, 50) : 'the coach notes: ' + (r.lines[0] || '').slice(0, 50)}`);
      else if (r.size !== null && r.size !== o.lab) bad.push(`session ${i}: picked ${o.lab} but More info shows ${r.size}: ${r.text.slice(0, 60)}`);
      // the picked size's heart rate zone and FTP target (the athlete, Dec 10, 2026; coach/tools/targets.py): in More info as Target,
      // and in the line under the size control
      const tw = r.tgt && r.tgt[{ Min: 'min', Plan: 'plan', Max: 'max' }[o.lab]];
      if (tw && want && r.tgtKv !== String(tw).split(' · ').join('')) bad.push(`session ${i}: picked ${o.lab}; More info Target should read "${tw}" but reads "${r.tgtKv.slice(0, 60)}"`);
      if (tw && r.tgtLine !== tw) bad.push(`session ${i}: picked ${o.lab}; the size line should read "${tw}" but reads "${r.tgtLine.slice(0, 60)}"`);
      for (const t of r.lines) if (NOTE.test(t)) bad.push(`session ${i} ${o.lab}: a planning note shows: ${t.slice(0, 70)}`);
    }
  }
  await b.close();
  console.log(bad.length ? 'MORE INFO DOES NOT FOLLOW THE SIZE\n' + bad.join('\n') : `OK, More info and its Target follow Min, Plan and Max (${sessions.length} sessions, ${seen} taps)`);
  process.exit(bad.length ? 1 : 0);
})();
