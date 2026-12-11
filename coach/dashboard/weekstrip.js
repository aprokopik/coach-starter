// weekstrip.js: tap a day on any week in Plan to see that day (alpha week_strip; the athlete, Dec 11, 2026, on the Next week card:
// "I need to be able to interact with each of the days to see more details in this pre-week view. I'd also like this to be
// the standard for all the future and past weeks viewing").
// Every week on Plan, past, this one and the ones ahead, opens on the same path as Today's This week and the Next week card:
// one node a day, key sessions as numbered diamonds, others as circles, filled once done, sport symbols and planned time
// under each day. A tap moves the gold ring to that day (Today's day_pick pick, Nov 20: "I like the gold ring") and the card
// shows only that day under the path:
//   a coming day reads as Today does: the coach's day rows with Min / Plan / Max, Effort with the HR zone and FTP, More info
//   (daypick.js CX.daySess);
//   a past day, or a coming one the coach has no day rows for, is the week list's own day (plan vs done, tap a session for
//   its details), opened.
// The week opens on today in this week, else on the first day with a session. The pick is kept per week while the page is open.
// It follows app.js renderWeek without a line there (app.js is at its store cap): a watch on #w-days runs it once the days are
// drawn (renderWeek draws them in one go, the watch answers after). With the switch off it takes everything away again.
(() => {
  const CX = (window.CX = window.CX || {});
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], DONE = ['done', 'fallback', 'swapped'];
  const picks = {}; // week -> the day picked on it
  const $ = (id) => document.getElementById(id);
  function clear() {
    const old = $('w-strip'); if (old) old.remove(); const dp = $('w-dp'); if (dp) dp.remove();
    const wl = $('w-list'); if (wl) wl.classList.remove('ws-on');
    const sub = wl && wl.querySelector('.ck-tile-head .ck-sub'); if (sub && sub.dataset.was) { sub.textContent = sub.dataset.was; delete sub.dataset.was; }
    const pg = $('week'); if (pg) pg.classList.remove('t3-ws');
    for (const d of document.querySelectorAll('#w-days > .wk-day.is-pick')) d.classList.remove('is-pick');
  }
  CX.weekStrip = function () {
    const A = CX.app; clear();
    if (!A || !A.alpha('week_strip')) return;
    const { el, N, TODAY, TN, dayN, isoN, P, fWd, mark, sportIcon, glyphOf, isKey, dayRows, state, rowsOk } = A;
    const days = $('w-days'), wk = state.week, wv = rowsOk('week_view') || [];
    const items = (CX.movedWeek ? CX.movedWeek(wv) : wv).filter((r) => r.week === wk); // the rows renderWeek lists
    if (!days || !items.length || days.children.length !== 7) return;
    const m0 = dayN(wk), its = (d) => (items || []).filter((r) => r.date === d).sort((a, b) => (a.order || 0) - (b.order || 0));
    const real = (r) => r.kind === 'plan' && r.type !== 'rest';
    let first = null;
    for (let i = 0; i < 7 && !first; i++) { const d = isoN(m0 + i); if (its(d).some((r) => real(r) || r.kind === 'extra')) first = d; }
    const inWk = (d) => !!d && dayN(d) >= m0 && dayN(d) < m0 + 7;
    const pick = inWk(picks[wk]) ? picks[wk] : inWk(TODAY) ? TODAY : first || wk;
    picks[wk] = pick;

    const ol = el('ol', 'td-path td-nw-path wk-strip has-pick'); ol.id = 'w-strip';
    ol.setAttribute('aria-label', 'The days of this week: tap a day to see it'); mark(ol, 'week_view', null, 'week=' + wk, 'week-strip');
    for (let i = 0; i < 7; i++) {
      const d = isoN(m0 + i), rs = its(d), past = dayN(d) < TN;
      const key = rs.find((r) => r.kind === 'plan' && isKey(r)), restKey = !!key && key.type === 'rest';
      const plan = rs.filter(real), extra = rs.filter((r) => r.kind === 'extra');
      const doneOf = (r) => DONE.includes(r.status);
      const keyDone = !!key && ((restKey && past) || rs.some((r) => r.kind === 'plan' && doneOf(r) && isKey(r)));
      const nk = key ? [] : plan, nkDone = nk.filter(doneOf);
      const circ = !key && nk.length > 0, full = circ && nkDone.length === nk.length, part = circ && nkDone.length > 0 && !full;
      const dn = key ? keyDone : full, planned = plan.length > 0;
      const mins = plan.reduce((s, r) => s + (N(r.minutes) || 0), 0);
      const li = el('li', 'td-day' + (d === TODAY ? ' is-now' : '') + (dn ? ' is-done' : '') + (d === pick ? ' is-pick' : ''));
      const nd = el('span', 'td-node' + (key ? ' is-key' : '') + (circ ? ' is-nk' : '') + (dn ? ' is-done' : '') + (part ? ' is-part' : '') + (!planned && !key ? ' is-rest' : '') + (d === TODAY ? ' is-now' : ''));
      nd.append(el('b', null, key ? String(N(key.pillar) !== null ? N(key.pillar) : 'K') : dn ? '✓' : planned ? '' : '·')); nd.setAttribute('aria-hidden', 'true');
      const sg = el('span', 'td-nw-sg'); sg.setAttribute('aria-hidden', 'true');
      for (const r of plan) sg.append(sportIcon(glyphOf(r)));
      for (const r of extra) if (r.done_disc) sg.append(sportIcon(r.done_disc));
      const len = el('span', 'td-nw-min', mins ? (mins >= 60 ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}` : `${mins}m`) : '');
      if (mins) { len.setAttribute('data-source', 'week_view'); len.setAttribute('data-where', 'date=' + d); len.setAttribute('data-derived', 'planned minutes of the day'); }
      const b = el('button', 'td-dbtn'); b.type = 'button'; b.dataset.d = d; b.setAttribute('aria-pressed', String(d === pick));
      b.append(nd, sg, el('span', 'td-dow', DOW[i]), len,
        el('span', 'ck-vh', (rs.length ? ': ' + rs.map((r) => r.title || r.done_disc || '').filter(Boolean).join(', ') : ': nothing planned') + (key ? `, key session ${N(key.pillar) || ''}` : '') + (dn ? ', done' : part ? `, ${nkDone.length} of ${nk.length} done` : '') + (d === TODAY ? ', today' : '')));
      b.addEventListener('click', () => { picks[wk] = d; A.renderWeek(); setTimeout(() => { const f = document.querySelector(`#w-strip .td-dbtn[data-d="${d}"]`); if (f) f.focus({ preventScroll: true }); }, 0); });
      li.append(b); ol.append(li);
    }
    days.before(ol);
    $('w-list').classList.add('ws-on');
    { const sub = $('w-list').querySelector('.ck-tile-head .ck-sub'); if (sub) { sub.dataset.was = sub.textContent; sub.textContent = 'Tap a day to see it'; } } const pg = $('week'); if (pg) pg.classList.add('t3-ws');

    // the picked day: a coming day the coach has written reads as Today does; anything else is the list's own day, opened
    const rows = dayN(pick) >= TN ? dayRows().filter((r) => r.date === pick).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    const own = days.children[dayN(pick) - m0]; // the list draws Mon to Sun
    if (rows.length && CX.daySess) {
      const pan = el('div', 'wk-day is-pick ws-pan'); pan.id = 'w-dp'; pan.setAttribute('role', 'region'); pan.setAttribute('aria-label', 'Plan for ' + fWd(P(pick)));
      const h = el('div', 'wk-dayh'), dn = el('span', 'wk-dayn'); dn.append(mark(el('b', null, fWd(P(pick))), null, null, null, 'date')); h.append(dn); pan.append(h);
      rows.forEach((r, i) => pan.append(CX.daySess(r, i)));
      days.before(pan);
    } else if (own) {
      own.classList.add('is-pick');
      if (own.classList.contains('is-folded')) { state.openDays.add(pick); A.renderWeek(); }
    }
  };
  CX.weekStrip.clear = clear;
  { const days = $('w-days'); if (days) try { new MutationObserver(() => CX.weekStrip()).observe(days, { childList: true }); } catch (e) { /* no strip, the list as before */ } }
})();
