// weekpath.js: the This week path on Today, moved out of app.js in 6.188.0 (app.js is at the no-minifier store cap); app.js
// renderPath calls CX.weekPath with its helpers on every Today draw.
// The path (direction G; Sprint Review pick 1, Nov 15, 2026: nodes on one line, key sessions are diamonds, the line fills as days
// are done, today glows softly): one node a day, Mon to Sun; a key session shows its number (1 to 3), a done session is filled
// (week_view status done, fallback or swapped), today is ringed; the head counts key sessions done.
// Non-key circles (alpha week_circles, 6.188.0; the athlete, Dec 2, 2026: "a circle in the same stylistic execution so that I can see when
// those non-key activities are completed ... additional endorphin release"; option A of five, "use the same color as the infill,
// just like ... the key sessions"): a day whose sessions are all non-key is a silver circle (theme.css .td-node.is-nk), the tier
// under the gold diamonds. It half fills while some of its sessions are done and fills with a check when all are, each session
// counted by its own week_view row (date and order), not the day; it pops once the first time this viewer sees it done (browser
// storage, a per-viewer convenience: with none, nothing pops). The head adds "· 2 of 7 more": non-key sessions done this week, a
// key day's extra sessions included.
(() => {
  const CX = (window.CX = window.CX || {});
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], DONE = ['done', 'fallback', 'swapped'], SEEN = 'cx-wc-seen';
  CX.weekPath = function weekPath(h) {
    const { $, el, N, TODAY, state, alpha, truthy, byRank, sportIcon, glyphOf, dayRows, rowsOk, monday, dayN, isoN } = h;
    const ol = $('t-path'); ol.replaceChildren(); const m0 = dayN(monday(TODAY)), wv = rowsOk('week_view') || [];
    const wc = alpha('week_circles'), isKey = (r) => truthy(r.key) || N(r.pillar) !== null, seenNow = [];
    let keys = 0, keysDone = 0, more = 0, moreDone = 0, seen = null;
    if (wc) try { seen = JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch (e) { seen = null; }
    for (let i = 0; i < 7; i++) {
      const d = isoN(m0 + i), rs = dayRows().filter((r) => r.date === d);
      const offDay = d === TODAY && !!state.off; // Stressed: today reads as rest (ready.js)
      const key = offDay ? null : rs.find(isKey);
      const restKey = !!key && key.type === 'rest';
      const done = (restKey && d < TODAY) || wv.some((r) => r.date === d && r.kind === 'plan' && DONE.includes(r.status));
      const planned = !offDay && rs.some((r) => r.type !== 'rest'), n = rs.filter((r) => r.type !== 'rest').length;
      const sg = el('span', 'td-nw-sg'); sg.setAttribute('aria-hidden', 'true'); // a symbol per session, as on Next week (the athlete, Nov 16)
      if (alpha('day_sessions')) for (const r of byRank(rs)) if (r.type !== 'rest') sg.append(sportIcon(glyphOf(r)));
      // non-key sessions of the day, each done by its own row
      const nk = wc && !offDay ? rs.filter((r) => r.type !== 'rest' && !isKey(r)) : [];
      const nkDone = nk.filter((r) => wv.some((w) => w.date === d && w.kind === 'plan' && Number(w.order) === Number(r.order) && DONE.includes(w.status)));
      more += nk.length; moreDone += nkDone.length;
      let fresh = false; for (const r of nkDone) { const id = d + ':' + r.order; seenNow.push(id); if (seen && !seen.includes(id)) fresh = true; }
      const circ = !key && nk.length > 0, full = circ && nkDone.length === nk.length, part = circ && nkDone.length > 0 && !full;
      const dn = circ ? full : done;
      const li = el('li', 'td-day' + (d === TODAY ? ' is-now' : '') + (dn ? ' is-done' : ''));
      const nd = el('span', 'td-node' + (key ? ' is-key' : '') + (circ ? ' is-nk' : '') + (dn ? ' is-done' : '') + (part ? ' is-part' : '') + (full && fresh ? ' is-new' : '') + (!planned ? ' is-rest' : '') + (d === TODAY ? ' is-now' : ''));
      nd.append(el('b', null, key ? String(N(key.pillar) !== null ? N(key.pillar) : 'K') : dn ? '✓' : planned ? '' : '·')); nd.setAttribute('aria-hidden', 'true');
      li.append(nd, el('span', 'td-dow', DOW[i]), sg, el('span', 'ck-vh', (key ? `, key session ${N(key.pillar) || ''}` : planned ? ', session' : ', rest') + (n > 1 ? `, ${n} sessions` : '') + (dn ? ', done' : part ? `, ${nkDone.length} of ${nk.length} done` : '') + (d === TODAY ? ', today' : '')));
      ol.append(li);
      if (key || (offDay && rs.some(isKey))) { keys++; if (done) keysDone++; } // a session taken off today still counts: it moves, it is not lost
    }
    const hn = $('t-path-n'); hn.textContent = keys ? `${keysDone} of ${keys} key done` : '';
    if (wc && more) { if (keys) hn.append(el('span', 'td-dot', ' · ')); hn.append(el('span', 'td-path-more', `${moreDone} of ${more} more`)); }
    if (wc) try { localStorage.setItem(SEEN, JSON.stringify(seenNow)); } catch (e) { /* per-viewer convenience only */ }
    if (CX.renderDayPick) CX.renderDayPick(); // daypick.js: tap a day to see its workout (alpha day_pick)
  };
})();
