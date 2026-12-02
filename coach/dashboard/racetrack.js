// racetrack.js: the Next race track on Today, drawn with the tile (6.186.1; the athlete, Dec 2, 2026: "race card is not selecting to show name").
// Until 6.186.1 theme.js patched the track after the draw (names, test squares, tap); every redraw rebuilt the track without
// the pick, and on the live page the patch could miss, so a tap showed nothing. Now the draw does it all, and the pick lives in
// state (state.rtPick, 5 s), so a redraw inside those 5 s keeps the name on screen.
// Tiers (the athlete, Nov 30, 2026): dots in tier colours (data-pri), a race not booked yet is a hollow ring, the tests (milestone rows
// named a test or a check) are small grey squares. The only words are the next race (card head) and the next A race with its
// date ("a 70.3 · Jun 13 · 28 wk"). A tap on the track picks the nearest stop: its name, date and days left take the label
// row for 5 s; the A race at the end looks picked until then. A second tap on the picked stop clears it.
// Loaded before app.js; app.js renderRaceTile calls CX.raceTrack after it builds the track.
(() => {
  const CX = (window.CX = window.CX || {});
  const RT_HOLD = 5000;
  CX.raceTrack = function raceTrackTap(trk, line, lab, on, end, h) {
    const { state, daysTo, dayN, TN, kind, el, $ } = h;
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], endN = Math.max(1, daysTo(end.date));
    const fd = (d) => M[+d.slice(5, 7) - 1] + ' ' + +d.slice(8), short = (n) => String(n).replace('IRONMAN 70.3 ', '').split(/ \(|: /)[0];
    const dl = (d) => { const n = daysTo(d); return n === 0 ? 'today' : n === 1 ? '1 day' : n + ' days'; };
    const stops = [...line.querySelectorAll('.ck-rt-stop')];
    stops.forEach((st, i) => { const r = on[i]; if (!r) return; st.dataset.k = 'race:' + r.race_id; st.dataset.pri = r.priority || 'C';
      st.dataset.name = short(r.name) + ' · ' + fd(r.date) + ' · ' + dl(r.date); if (!/registered/i.test(r.status || '')) st.classList.add('is-open'); });
    for (const m of kind('milestone')) {
      if (!m.date || dayN(m.date) < TN || dayN(m.date) > dayN(end.date) || !/\b(test|check)\b/i.test(m.name || '')) continue;
      const st = el('i', 'ck-rt-stop is-test'); st.dataset.pri = 'T'; st.dataset.k = 'test:' + m.date + ':' + m.name; st.dataset.name = short(m.name) + ' · ' + fd(m.date) + ' · ' + dl(m.date);
      st.style.left = Math.max(0, Math.min(100, (daysTo(m.date) / endN) * 100)).toFixed(1) + '%'; line.append(st);
    }
    const right = lab.lastElementChild; // "Main race: a 70.3 in 28 wk" from the draw above becomes "a 70.3 · Jun 13 · 28 wk"
    if (right && lab.children.length > 1) {
      if (right.firstChild && right.firstChild.nodeType === 3 && /^Main race: /.test(right.firstChild.textContent)) right.firstChild.remove();
      for (const n of right.childNodes) if (n.nodeType === 3 && n.textContent === ' in ') { n.textContent = ' · ' + fd(end.date) + ' · '; break; }
    }
    const pick = el('span', 'o-rt-pick'); pick.setAttribute('aria-live', 'polite'); lab.append(pick);
    trk.setAttribute('data-tap', 'race-name'); trk.style.cursor = 'pointer'; // the cursor also makes Safari on a phone send the tap
    const paint = () => {
      const k = state.rtPick && Date.now() < state.rtPick.until ? state.rtPick.k : null, all = [...line.querySelectorAll('.ck-rt-stop')];
      const hit = k && all.find((x) => x.dataset.k === k), endSt = line.querySelector('.ck-rt-stop.is-end');
      all.forEach((x) => x.classList.toggle('is-picked', hit ? x === hit : x === endSt));
      lab.classList.toggle('is-picked', !!hit); pick.textContent = hit ? hit.dataset.name : ''; pick.dataset.pri = hit ? hit.dataset.pri || '' : '';
    };
    paint();
    trk.addEventListener('click', (e) => {
      const st = [...line.querySelectorAll('.ck-rt-stop')].filter((x) => x.dataset.name); if (!st.length) return;
      const near = st.reduce((b, x) => { const r = x.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - e.clientX); return d < b[0] ? [d, x] : b; }, [1e9, null])[1];
      const again = lab.classList.contains('is-picked') && near.classList.contains('is-picked');
      state.rtPick = again ? null : { k: near.dataset.k, until: Date.now() + RT_HOLD }; paint();
      clearTimeout(raceTrackTap.tm); if (!again) raceTrackTap.tm = setTimeout(() => { state.rtPick = null; const t = $('t-race'), tr = t && t.querySelector('.ck-race-track'); if (tr && tr.cxPaint) tr.cxPaint(); }, RT_HOLD + 20);
    });
    trk.cxPaint = paint;
  };
})();
