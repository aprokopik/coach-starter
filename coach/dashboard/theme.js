// theme.js: race tiers for theme.css (the athlete, Nov 29, 2026: Diamond = A races, Gold = B, Silver = the rest). Tags each race
// element with data-pri from the race row so CSS can colour it: the Today and Season countdowns (their data-where names the
// race), the Season timeline rows (r-tlr-<race_id>), and the track stops (drawn in date order, as renderRaceTile draws them).
(() => {
  const app = () => window.CX && window.CX.app;
  const tag = () => {
    const a = app(); if (!a || !a.kind) return;
    const races = a.kind('race'), pri = {}; for (const r of races) pri[r.race_id] = r.priority || 'C';
    document.querySelectorAll('[data-where^="kind=race&race_id="]').forEach((e) => { const p = pri[e.getAttribute('data-where').split('race_id=')[1]]; if (p && e.dataset.pri !== p) e.dataset.pri = p; });
    for (const id in pri) { const row = document.getElementById('r-tlr-' + id); if (row && row.dataset.pri !== pri[id]) row.dataset.pri = pri[id]; }
    document.querySelectorAll('.ck-race-track').forEach((trk) => {
      const end = trk.querySelector('.ck-rt-line'), w = end && end.getAttribute('data-where'), endId = w && w.split('race_id=')[1];
      const last = races.find((r) => r.race_id === endId); if (!last) return;
      const on = races.filter((x) => x.status !== 'done' && a.dayN(x.date) >= a.TN && a.dayN(x.date) <= a.dayN(last.date)).sort((x, y) => (x.date < y.date ? -1 : 1));
      trk.querySelectorAll('.ck-rt-stop').forEach((st, i) => { const p = on[i] && (on[i].priority || 'C'); if (p && st.dataset.pri !== p) st.dataset.pri = p; });
    });
  };
  // Session hierarchy on Today (the athlete, review Nov 29: "remove key session and use the colors as hierarchy"): each session row leads
  // with a short kind word (Lift, Ride, Optional ride), gold for the session that leads the day and silver for the rest, with the
  // full title in grey under it. The Main session label is hidden by theme.css.
  const WORD = { strength: 'Lift', bike: 'Ride', run: 'Run', swim: 'Swim', walk: 'Walk', hike: 'Hike', yoga: 'Yoga', rest: 'Rest' };
  const kinds = () => document.querySelectorAll('.td-sess-row').forEach((row) => {
    const tx = row.querySelector('.td-sess-tx'), h = tx && tx.querySelector('.ck-session-title'); if (!h) return;
    const ty = ((row.querySelector('.td-sport .ck-vh') || {}).textContent || '').trim().toLowerCase();
    let w = WORD[ty] || (ty ? ty[0].toUpperCase() + ty.slice(1) : ''); if (!w) return;
    const ht = h.textContent.trim(); // the kind word says Optional, so the title shown under it does not repeat it
    if (row.dataset.optT !== ht) { const om = ht.match(/^optional[:,]?\s+(.+)$/i);
      if (om) { const t2 = om[1][0].toUpperCase() + om[1].slice(1); h.textContent = t2; row.dataset.opt = '1'; row.dataset.optT = t2; } else { row.dataset.opt = ''; row.dataset.optT = ht; } }
    if (row.dataset.opt === '1') w = 'Optional ' + w.toLowerCase();
    let k = tx.querySelector('.td-kind'); if (!k) { k = document.createElement('span'); k.className = 'td-kind'; tx.insertBefore(k, h); }
    if (k.textContent !== w) k.textContent = w;
    k.classList.toggle('is-lead', !!tx.querySelector('.td-main'));
  });
  // Two-measure Fitness tiles (the athlete, review Nov 29: "a toggle between the two so that the space is consistent in size"): a small
  // switch in the tile shows one measure at a time; the choice holds through redraws for this page load.
  const pick = new Map();
  const togs = () => document.querySelectorAll('.ft-tile.nx').forEach((t) => {
    const cards = [...t.querySelectorAll(':scope > .nx-card')]; if (cards.length < 2) return;
    let g = t.querySelector(':scope > .ft-tog');
    if (!g) { g = document.createElement('span'); g.className = 'ft-tog'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Measure');
      cards.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = ((c.querySelector('.ft-barname b') || {}).textContent || 'Measure ' + (i + 1)).trim();
        b.addEventListener('click', (e) => { e.stopPropagation(); pick.set(t.id, i); togs(); }); g.append(b); });
      (t.querySelector(':scope > .ck-tile-head') || t).after(g); }
    const on = Math.min(pick.get(t.id) || 0, cards.length - 1);
    cards.forEach((c, i) => { if (c.classList.contains('is-on') !== (i === on)) c.classList.toggle('is-on', i === on); });
    [...g.children].forEach((b, i) => { const v = String(i === on); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
  });
  // One row titles (the athlete, review Nov 29: "the main title for all fitness cards to be only one row ... a subtitle with smaller text
  // in gray underneath is okay"): "Run pace at 150 bpm" shows as Run pace with "at 150 bpm" under it, "Durability (HR drift)" as
  // Durability with "HR drift". On tiles with a switch the switch takes the second row, so the detail sits small beside the title.
  const SPLIT = { 'Sustainable trail speed': ['Trail speed', 'steady'] };
  const subs = () => document.querySelectorAll('.ft-tile .ft-label').forEach((l) => {
    const inl = !!l.closest('.ft-tile').querySelector(':scope > .ft-tog');
    const s = [...l.children].find((c) => c.dataset && c.dataset.source && !c.classList.contains('ft-rk')); if (!s || s.querySelector('.ft-subt')) return;
    const x = s.textContent.trim(), m = SPLIT[x] ? [x, ...SPLIT[x]] : x.match(/^(.+?)\s+(?:(at \d.*)|\((.+)\))$/); if (!m) return;
    const b = document.createElement('span'); b.className = inl ? 'ft-subt is-in' : 'ft-subt'; b.textContent = m[2] || m[3];
    s.textContent = m[1]; s.append(b);
    if (s.dataset.field) { s.dataset.derived = s.dataset.field + ', split into the name and a grey subtitle'; delete s.dataset.field; } // the mark names the row; the text is reshaped
  });
  // Yoga in purple (the athlete, review Nov 29): the page draws yoga in the neutral tone; rows whose sport reads Yoga get data-sport=yoga.
  const yoga = () => document.querySelectorAll('[data-sport]:not([data-sport=yoga])').forEach((e) => {
    const v = e.querySelector(':scope > .ck-vh, :scope .ck-sport .ck-vh'); if (v && v.textContent.trim().toLowerCase() === 'yoga') e.dataset.sport = 'yoga';
  });
  // Skills list on Today (the athlete, review Nov 29: streamline): titles split like the tiles, and the default baseline note is tagged so
  // theme.css can hide it (another baseline still shows, since it stands in for the general population).
  const skills = () => document.querySelectorAll('.td-sk-nm').forEach((n) => {
    const b = n.querySelector(':scope > b'); if (b && !b.querySelector('.ft-subt')) { const m = b.textContent.trim().match(/^(.+?)\s+(?:(at \d.*)|\((.+)\))$/);
      if (m) { const i = document.createElement('span'); i.className = 'ft-subt'; i.textContent = m[2] || m[3]; b.textContent = m[1]; b.append(i); } }
    const sb = n.querySelector(':scope > .ck-sub'), f = sb && sb.firstChild, P = 'General population · ';
    if (f && f.nodeType === 3 && f.nodeValue.startsWith(P)) { const h = document.createElement('span'); h.className = 'td-sk-base'; h.textContent = P; f.nodeValue = f.nodeValue.slice(P.length); sb.insertBefore(h, f); }
  });
  // More info by size (Obsidian review, Nov 29, 2026: "More info by Min, Plan, Max"): a later session's More info leads with the
  // picked size. The coach's words come from the day row (min_say, plan_say, max_say); a lift row without them names its lifts.
  const SZ = { fallback: ['fallback_minutes', 'Min', 'min_say', 'lifts_busy'], nominal: ['minutes', 'Plan', 'plan_say', 'lifts'], upper: ['upper_minutes', 'Max', 'max_say', ''] };
  const hm = (m) => (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m + ' min');
  const say = (a, r, k) => {
    const z = SZ[k], v = Number(r[z[0]]); if (r[z[0]] == null || r[z[0]] === '' || !(v > 0)) return null;
    if (r[z[2]]) return { t: String(r[z[2]]), f: z[2] };
    if (r.type !== 'strength' || !r.lifts) return null;
    if (k === 'upper') return { t: hm(v) + ': the Plan lifts, then Time for more on the Lifts tab', f: 'upper_minutes' };
    const L = String(r[z[3]] || '').split(/[;,\s]+/).filter(Boolean).map((c) => (a.kind('lift_ex').find((x) => x.ex === c) || {}).name).filter(Boolean);
    return L.length ? { t: hm(v) + ': ' + L.join(', '), f: z[3] } : null;
  };
  // More info follows the size (the athlete, Nov 30, 2026: "should be different based off of what is selected ... it's a different
  // workout"): when the day row has min_say, plan_say, max_say, More info is the picked size's steps (one line each, split on
  // " · ") and the row's how line, and the coach's detail notes stay out. Without them it is the detail as before, minus
  // planning notes in brackets that name the athlete. Covers the lead session (#t-bounds, #t-pdet) and later sessions.
  const kvEl = (k, cls) => { const kv = document.createElement('span'), kk = document.createElement('span'), vv = document.createElement('span');
    kv.className = 'wk-kv ' + cls; kk.className = 'wk-kv-k'; vv.className = 'wk-kv-v'; kk.textContent = k; kv.append(kk, vv); return [kv, kk, vv]; };
  const tidy = (nl) => nl.querySelectorAll(':scope > .wk-kv').forEach((kv) => { const v = kv.querySelector('.wk-kv-v'); if (!v || kv.classList.contains('td-size-kv')) return;
    const t = v.textContent, u = t.replace(/\s*\((?:the athlete|replanned)\b[^)]*\)?/gi, '').trim();
    if (!u || (/\)$/.test(u) && !/\(/.test(u))) kv.remove(); else if (u !== t) v.textContent = u; });
  const sayIn = (a, r, nl, f, wh) => {
    if (nl.dataset.sz) return; nl.dataset.sz = '1'; tidy(nl); if (!Object.keys(SZ).some((k) => say(a, r, k))) return;
    const own = [...nl.children], own2 = Object.keys(SZ).some((k) => r[SZ[k][2]]); // the coach wrote the sizes: its notes step aside
    const [kv, kk, vv] = kvEl('', 'td-size-kv'), [hv, , hvv] = kvEl('How', 'td-how-kv'); nl.prepend(kv); if (r.how) { hvv.textContent = String(r.how).split(' · ').join('\n'); kv.after(hv); }
    for (const x of [vv, hvv]) { x.setAttribute('data-source', 'coach'); x.setAttribute('data-where', wh); } hvv.setAttribute('data-field', 'how'); hv.hidden = !r.how;
    const upd = () => { const ins = [...f.querySelectorAll('input[type=radio]')], j = ins.findIndex((x) => x.checked), k = Object.keys(SZ)[j < 0 ? 1 : j], s = say(a, r, k); // Min, Plan, Max in sizeBar's order
      kv.hidden = !s; kk.textContent = SZ[k][1]; vv.textContent = s ? s.t.split(' · ').join('\n') : ''; vv.setAttribute('data-field', s ? s.f : '');
      if (s && !r[SZ[k][2]]) vv.setAttribute('data-derived', 'lift names from the day row and coach/strength.json'); else vv.removeAttribute('data-derived');
      own.forEach((x) => { x.hidden = own2 && !!s; }); if (!own2) for (const x of own) { const y = x.querySelector('.wk-kv-k'); if (y && y.textContent === 'Plan') y.textContent = 'When'; } };
    upd(); f.addEventListener('change', upd);
  };
  const rowOf = (a, h) => { const wh = h && h.getAttribute('data-where'); if (!wh || !/^kind=day/.test(wh)) return [null, wh]; const q = new URLSearchParams(wh);
    return [a.kind('day').find((x) => x.date === q.get('date') && String(x.order) === q.get('order')), wh]; };
  const sizes = () => {
    const a = app(); if (!a || !a.kind) return;
    document.querySelectorAll('#t-workout .td-sizes:not(#t-bounds)').forEach((f) => {
      let n = f.previousElementSibling; while (n && !n.classList.contains('td-sess-row')) n = n.previousElementSibling;
      const [r, wh] = rowOf(a, n && n.querySelector('.ck-session-title')); if (!r) return;
      let p = f.nextElementSibling; while (p && !p.classList.contains('td-more-panel')) p = p.nextElementSibling;
      const nl = p && p.querySelector('.td-notes'); if (nl) sayIn(a, r, nl, f, wh);
    });
    const det = document.getElementById('t-pdet'), bd = document.getElementById('t-bounds'), nl = det && !det.hidden && det.querySelector('.td-notes');
    if (nl && bd) { const [r, wh] = rowOf(a, document.querySelector('#t-workout .ck-session-title[data-where^="kind=day"]')); if (r) sayIn(a, r, nl, bd, wh); }
  };
  // Short on time? sits under the lead's sizes and effort (Obsidian review, Nov 29, 2026), not between the two session titles
  const less = () => document.querySelectorAll('#t-planned .td-less').forEach((l) => { const s = document.getElementById('t-presc-s'); if (s && s.parentElement === l.parentElement && l.previousElementSibling !== s) s.after(l); });
  // Watch card, Obsidian (the athlete, review Nov 29, 2026, rounds 15 and 16): a slim amber outlined bar under the check-in, folded to
  // one line (what and how often) that opens in place to the chart and the full sentence
  const watch = () => {
    const w = document.getElementById('t-watch'), t = document.getElementById('w-watch-text'); if (!w || !t) return;
    const h = w.querySelector('.ck-tile-head'), tx = t.textContent.trim(); if (!h) return;
    const m = /pain on (\d+) of the last (\d+)/.exec(tx), part = (tx.split(':')[0] || '').trim();
    const sum = part && part.length <= 24 ? part + (m ? ` · pain on ${m[1]} of last ${m[2]}` : '') : tx.split(/[.;]/)[0];
    let s = h.querySelector('.w-sum'); if (!s) { s = document.createElement('span'); s.className = 'w-sum'; h.querySelector('h2').after(s); }
    if (s.textContent !== sum) s.textContent = sum;
    if (h.dataset.fold) return; h.dataset.fold = '1';
    h.setAttribute('role', 'button'); h.tabIndex = 0; h.setAttribute('aria-expanded', 'false'); h.setAttribute('aria-controls', 't-watch');
    const tg = () => h.setAttribute('aria-expanded', String(w.classList.toggle('is-open')));
    h.addEventListener('click', tg); h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tg(); } });
  };
  // A Fitness tile whose status word would sit on its level chip (found in the audit, Nov 29, 2026: "Athlete range" under
  // "On track" on a narrow tile) keeps the status icon and says the word to screen readers only
  const badges = () => document.querySelectorAll('.ft-tile > .ft-badge').forEach((g) => {
    const c = g.parentElement.querySelector('.ft-chip'); g.classList.remove('ft-badge-icon'); if (!c || !c.getClientRects().length) return;
    const a = g.getBoundingClientRect(), b = c.getBoundingClientRect();
    if (a.left < b.right + 6 && a.top < b.bottom && b.top < a.bottom) g.classList.add('ft-badge-icon');
  });
  // The header ribbon stays one row (the athlete, review Nov 29, 2026: "capped at one row, no spill over"): when the sync line and
  // "next update" do not both fit, "next update" gives way rather than both being cut
  const ribbon = () => { const a = document.getElementById('cx-asof'), f = document.querySelector('#cx-top .cx-fresh-s'); if (!a || !f) return;
    f.hidden = false; if (a.scrollWidth > a.clientWidth + 1 || f.scrollWidth > f.clientWidth + 1) f.hidden = true; };
  window.addEventListener('resize', ribbon);
  // Next race track in tier colours (the athlete, Nov 30, 2026: "show all races and tests. Using the heirarchy colors", then of a list
  // "I liked how simple the original version was. Too many words"): the original track keeps its dots, coloured by tier (tag()
  // sets data-pri), a race not booked yet is a hollow ring, and the tests (milestone rows named a test or a check) join as small
  // grey squares. No new words.
  const raceTrack = () => {
    const a = app(); if (!a || !a.kind) return;
    document.querySelectorAll('#t-race .ck-race-track').forEach((trk) => {
      const line = trk.querySelector('.ck-rt-line'), w = line && line.getAttribute('data-where'), endId = w && w.split('race_id=')[1];
      const races = a.kind('race'), end = races.find((r) => r.race_id === endId); if (!end || line.dataset.oTr) return;
      line.dataset.oTr = '1'; const endN = Math.max(1, a.dayN(end.date) - a.TN), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const fd = (d) => M[+d.slice(5, 7) - 1] + ' ' + +d.slice(8), short = (n) => String(n).replace('IRONMAN 70.3 ', '').split(/ \(|: /)[0];
      const on = races.filter((x) => x.status !== 'done' && a.dayN(x.date) >= a.TN && a.dayN(x.date) <= a.dayN(end.date)).sort((x, y) => (x.date < y.date ? -1 : 1));
      const dl = (d) => { const n = a.dayN(d) - a.TN; return n === 0 ? 'today' : n === 1 ? '1 day' : n + ' days'; };
      line.querySelectorAll('.ck-rt-stop').forEach((st, i) => { const r = on[i]; if (!r) return; st.dataset.name = short(r.name) + ' · ' + fd(r.date) + ' · ' + dl(r.date); if (!/registered/i.test(r.status || '')) st.classList.add('is-open'); });
      for (const m of a.kind('milestone')) {
        if (!m.date || a.dayN(m.date) < a.TN || a.dayN(m.date) > a.dayN(end.date) || !/\b(test|check)\b/i.test(m.name || '')) continue;
        const st = document.createElement('i'); st.className = 'ck-rt-stop is-test'; st.dataset.pri = 'T'; st.dataset.name = short(m.name) + ' · ' + fd(m.date) + ' · ' + dl(m.date);
        st.style.left = Math.max(0, Math.min(100, ((a.dayN(m.date) - a.TN) / endN) * 100)).toFixed(1) + '%'; line.append(st);
      }
      // the only words are the next race (the card head) and the next A race (the athlete, Nov 30, 2026: "the only text I want to see is
      // the next one and the next A tier race"): the label row keeps just "a 70.3 in 28 wk" under the diamond
      const lab = trk.querySelector('.ck-rt-lab'), right = lab && lab.lastElementChild;
      if (right && right.firstChild && right.firstChild.nodeType === 3 && /^Main race: /.test(right.firstChild.textContent)) right.firstChild.remove();
      // the A race's date beside its name (the athlete, Nov 30, 2026: "add the date for a 70.3"): "a 70.3 · Jun 13 · 28 wk"
      if (right) for (const n of right.childNodes) if (n.nodeType === 3 && n.textContent === ' in ') { n.textContent = ' · ' + fd(end.date) + ' · '; break; }
      // tap a stop: its name, date and days left take the label row for 5 s, nothing shows until then (the athlete, Nov 30, 2026)
      if (lab && !trk.dataset.oTap) {
        trk.dataset.oTap = '1'; const pick = document.createElement('span'); pick.className = 'o-rt-pick'; lab.append(pick); let tm;
        // the A race at the end is the one the label names, so it looks selected until a tap picks another (the athlete, Nov 30, 2026)
        const endSt = line.querySelector('.ck-rt-stop.is-end');
        const clear = () => { lab.classList.remove('is-picked'); trk.querySelectorAll('.ck-rt-stop.is-picked').forEach((x) => x.classList.remove('is-picked')); if (endSt) endSt.classList.add('is-picked'); };
        clear();
        trk.addEventListener('click', (e) => {
          const st = [...line.querySelectorAll('.ck-rt-stop')].filter((x) => x.dataset.name); if (!st.length) return;
          const near = st.reduce((b, x) => { const r = x.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - e.clientX); return d < b[0] ? [d, x] : b; }, [1e9, null])[1];
          if (lab.classList.contains('is-picked') && near.classList.contains('is-picked')) { clear(); return; }
          clear(); if (endSt && near !== endSt) endSt.classList.remove('is-picked'); near.classList.add('is-picked'); pick.textContent = near.dataset.name; pick.dataset.pri = near.dataset.pri || ''; lab.classList.add('is-picked');
          clearTimeout(tm); tm = setTimeout(clear, 5000);
        });
      }
    });
  };
  let t; const later = () => { clearTimeout(t); t = setTimeout(() => { tag(); kinds(); togs(); subs(); yoga(); skills(); sizes(); less(); watch(); badges(); ribbon(); raceTrack(); }, 50); };
  if (window.MutationObserver) new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  later();
})();
