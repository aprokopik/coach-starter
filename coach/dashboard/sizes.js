// sizes.js: More info follows the Min, Plan or Max pick (the athlete, Nov 30, 2026: "it's a different workout"; Dec 1, 2026: "These
// still arent changing the more info data when toggling min/plan/max"). app.js noteList calls CX.sizeNotes as it draws each
// session's More info, and the session's size control (sessFoot) or #t-bounds (renderBound) calls the list's cxSize(k) on a pick.
// 6.180.0 did this in theme.js after the draw (a MutationObserver patch that looked rows up from the page and ran once per
// list); on the phone it never took, so the panels kept the coach's long notes. Drawing it with the list removes that layer.
// A row with min_say, plan_say, max_say shows only the picked size's steps (one line each, split on " · ") and its how tips; a
// lift row without them names that size's lifts; a size of 0 min says to skip it. Loaded before app.js.
(() => {
  const CX = (window.CX = window.CX || {});
  // [size, minutes field, label, text field, lift list field]
  const K = (CX.SIZE_KEYS = [['fallback', 'fallback_minutes', 'Min', 'min_say', 'lifts_busy'], ['nominal', 'minutes', 'Plan', 'plan_say', 'lifts'], ['upper', 'upper_minutes', 'Max', 'max_say', '']]);
  CX.hasSay = (r) => K.some((z) => r[z[3]]);
  // Max = Plan (the athlete, Dec 14, 2026, picked C "Coach writes a real Max"): hard, test and race days keep Plan as the top, so
  // every size control greys Max with "= Plan" instead of offering the same session twice (key_check max_problems)
  CX.maxTop = (r, k) => { const n = (x) => (x === null || x === undefined || x === '' || isNaN(Number(x)) ? null : Number(x)), u = r && n(r.upper_minutes), p = r && n(r.minutes);
    return k === 'upper' && u !== null && p !== null && u <= p; };
  // planning notes never show (Dec 1, 2026): a replan stamp or a dated note ("Nov 30: ..."), as a line or in brackets
  CX.PLAN_NOTE = /^(?:replanned|added|moved|pencilled)\b[^:]*\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b[^:]*:/i;
  CX.PLAN_PAREN = /\s*\((?:[^)]*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b|replanned\b)[^)]*\)?/gi;
  const say = (r, k, h) => {
    const z = K.find((x) => x[0] === k) || K[1], v = h.N(r[z[1]]); if (v === null) return null;
    if (r[z[3]]) return { t: String(r[z[3]]), f: z[3] };
    if (v === 0) return { t: 'Skip it today', f: z[1] };
    if (r.type !== 'strength' || !r.lifts) return null;
    if (k === 'upper') return { t: h.hmin(v) + ': the Plan lifts, then Time for more on the Lifts tab', f: z[1] };
    const L = String(r[z[4]] || '').split(/[;,\s]+/).filter(Boolean).map((c) => (h.kind('lift_ex').find((x) => x.ex === c) || {}).name).filter(Boolean);
    return L.length ? { t: h.hmin(v) + ': ' + L.join(', '), f: z[4] } : null;
  };
  // the Week tab's labelled lines (app.js wkLines), Effort said once above them; each label once; planning notes and what the
  // card says elsewhere (reps in reserve, the day's fuel line) left out (the athlete, Nov 16, 2026: "communicating what matters")
  CX.noteList = (r, w, h) => {
    const d = h.el('span', 'ck-row-more td-notes'), more = r.detail ? h.wkLines(d, r, w) : [];
    for (const k of d.querySelectorAll('.wk-kv')) if (k.firstChild.textContent === 'Effort') k.remove();
    let last = '';
    for (const [k, n] of more) {
      const t = n.textContent.trim(); if (/^replanned\b|reps? in reserve$|^eat to maintenance$/i.test(t) || CX.PLAN_NOTE.test(t)) continue;
      n.textContent = n.textContent.replace(CX.PLAN_PAREN, ''); h.wkKv(d, k === last ? '' : k).append(n); last = k;
    }
    return CX.sizeNotes(d, r, w, h);
  };
  CX.sizeNotes = (d, r, w, h) => {
    const own = [...d.children], said = CX.hasSay(r); d.cxSize = () => {};
    if (!said && !K.some((z) => say(r, z[0], h))) return d; // nothing per size: the coach's notes as they are
    const kv = h.el('span', 'wk-kv td-size-kv'), kk = h.el('span', 'wk-kv-k'), vv = h.el('span', 'wk-kv-v'); kv.append(kk, vv); d.prepend(kv);
    if (r.how) { const hv = h.wkKv(d, 'How'); hv.parentNode.classList.add('td-how-kv'); kv.after(hv.parentNode); hv.append(h.mark(h.el('span', null, String(r.how).split(' · ').join('\n')), 'coach', 'how', w)); }
    const tv = h.wkKv(d, 'Target'), tk = tv.parentNode; tk.classList.add('td-tgt-kv'); kv.after(tk);
    d.cxSize = (k) => { // the coach wrote the sizes: its long notes step aside; without them the notes stay and the size line leads
      const s = say(r, k, h), z = K.find((x) => x[0] === k) || K[1], t = CX.tgt(r, k);
      kv.hidden = !s; kk.textContent = z[2]; vv.replaceChildren(); d.dataset.size = z[0];
      if (s) vv.append(h.mark(h.el('span', null, s.t.split(' · ').join('\n')), 'coach', s.f, w, r[z[3]] ? null : 'from the day row: minutes or lift names (coach/strength.json)'));
      tk.hidden = !s || !t; tv.replaceChildren(); if (s && t) { const m = h.el('span'); t.split(' · ').forEach((x) => m.append(h.el('span', 'td-tgt-l', x))); tv.append(h.mark(m, 'coach', TG[k], w, 'effort from the row, zone from coach/zones.json, watts from the newest FTP test (targets.py)')); } // one line each: Effort, Zone (HR), Power
      if (d.cxTgtEl) CX.tgtFill(d.cxTgtEl, r, k, w, h);
      own.forEach((x) => { x.hidden = said && !!s; });
    };
    d.cxSize('nominal');
    return d;
  };
  // effort, heart rate zone and FTP targets per size (the athlete, Dec 10, 2026: "include target heart rate zone in addition to effort.
  // And if it's a bike ride, include FTP target. This should be for all min, plan, and max ever"; then drew Target as three
  // lines, Effort / Zone (HR) / Speed or Power): build_dashboard.py writes min_tgt, plan_tgt and max_tgt from the row's
  // target_rpe, hr_zone and ftp_pct (coach/tools/targets.py); More info shows the picked size's as Target, one line each, and
  // the size line under the control shows the same pieces in place of its own Effort and the old "HR about" (tgtFill)
  const TG = { fallback: 'min_tgt', nominal: 'plan_tgt', upper: 'max_tgt' };
  CX.tgt = (r, k) => (r && r[TG[k] || TG.nominal]) || '';
  CX.tgtFill = (g, r, k, w, h) => {
    const z = K.find((x) => x[0] === k) || K[1], skip = h.N(r[z[1]]) === 0; // a 0 min size is a skip: no target
    const t = skip ? '' : CX.tgt(r, k), cap = skip ? null : h.N(r.hr_cap); g.replaceChildren(); g.hidden = !t && cap === null;
    if (t) { const m = h.el('span'); t.split(' · ').forEach((x, i) => { if (i) m.append(' · '); m.append(h.el('span', 'td-nw', x)); }); g.append(h.mark(m, 'coach', TG[k], w)); } // each piece whole on a narrow phone
    else if (cap !== null) g.append('HR about ', h.mark(h.el('span', null, String(cap)), 'coach', 'hr_cap', w));
    return g;
  };
  // a later session's size control drives its list; the pick holds through redraws (a tab round trip), by the row's data-where
  CX.sizePicks = {};
  CX.sizeWire = (f, nl, w) => {
    const on = () => { const x = f.querySelector('input[type=radio]:checked'), k = x && K.some((z) => z[0] === x.value) ? x.value : 'nominal'; CX.sizePicks[w] = k; nl.cxSize(k); };
    f.addEventListener('change', on); on();
  };
})();
