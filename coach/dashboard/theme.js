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
  const sizes = () => document.querySelectorAll('#t-workout .td-sizes:not(#t-bounds)').forEach((f) => {
    const a = app(); if (!a || !a.kind || f.dataset.sz) return;
    let n = f.previousElementSibling; while (n && !n.classList.contains('td-sess-row')) n = n.previousElementSibling;
    const h = n && n.querySelector('.ck-session-title'), wh = h && h.getAttribute('data-where'); if (!wh) return;
    const q = new URLSearchParams(wh), r = a.kind('day').find((x) => x.date === q.get('date') && String(x.order) === q.get('order')); if (!r) return;
    let p = f.nextElementSibling; while (p && !p.classList.contains('td-more-panel')) p = p.nextElementSibling;
    const nl = p && p.querySelector('.td-notes'); f.dataset.sz = '1'; if (!nl || !Object.keys(SZ).some((k) => say(a, r, k))) return;
    for (const k of nl.querySelectorAll('.wk-kv-k')) if (k.textContent === 'Plan') k.textContent = 'When'; // Plan is a size here
    const kv = document.createElement('span'), kk = document.createElement('span'), vv = document.createElement('span');
    kv.className = 'wk-kv td-size-kv'; kk.className = 'wk-kv-k'; vv.className = 'wk-kv-v'; kv.append(kk, vv); nl.prepend(kv);
    vv.setAttribute('data-source', 'coach'); vv.setAttribute('data-where', wh);
    const upd = () => { const ins = [...f.querySelectorAll('input')], j = ins.findIndex((x) => x.checked), k = Object.keys(SZ)[j < 0 ? 1 : j], s = say(a, r, k); // Min, Plan, Max in sizeBar's order
      kv.hidden = !s; kk.textContent = SZ[k][1]; vv.textContent = s ? s.t : ''; vv.setAttribute('data-field', s ? s.f : '');
      if (s && !r[SZ[k][2]]) vv.setAttribute('data-derived', 'lift names from the day row and coach/strength.json'); else vv.removeAttribute('data-derived'); };
    upd(); f.addEventListener('change', upd);
  });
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
  let t; const later = () => { clearTimeout(t); t = setTimeout(() => { tag(); kinds(); togs(); subs(); yoga(); skills(); sizes(); less(); watch(); badges(); ribbon(); }, 50); };
  if (window.MutationObserver) new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  later();
})();
