// donecard.js: a finished session shows what you did, not the plan (the athlete, Dec 6, 2026, on Today after a lift and a swim:
// "once an activity has been completed, there's no longer a need to really show min, plan, max. Or more details. You might want
// to look at details of the workout itself there and some feedback from the coach on the activity"). Alpha switch done_card.
// app.js renderToday asks CX.doneCard.of(r) for each planned session as it draws; a session matched to a Garmin activity or a
// logged lift (calc.js week_view) gets this card in place of its Min / Plan / Max control and More info:
//   1. what you did, one line (time, distance, pace or power, heart rate; lifts logged and skipped)
//   2. plan checks: the activity against the plan row's own numbers (Min, Max, HR cap, distance in the title). No new limits:
//      the over and short margins are week_view's (calc.js flags: over = 10% past Max, short = 15% under).
//   3. the coach's line: a `session_note` row (coach/session_notes.csv) written by the run that brings the session's data in
//      (daytime refresh step 3a, or the 7:45 check-in, RUNBOOK Send 8a); until it lands the card says so. Page code never writes coaching words.
//   4. your effort rating, or Rate how hard it felt, which opens the form on this session (forms.js CX.openRate, 6.209.1)
//   5. Details: every number of the activity, each lift's sets, what was planned, and the coach's longer note.
(() => {
  const CX = (window.CX = window.CX || {});
  const A = () => CX.app;
  const lifts = new Map(); // date -> lift_log doc (or null while reading)
  const opened = new Set(); // cards with Details open, so a redraw (a resize, a save) keeps them open
  const n0 = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const yd = (s) => { const m = /([\d,]{3,6})\s*yd/i.exec(String(s || '')); return m ? Number(m[1].replace(/,/g, '')) : null; };
  const comma = (x) => Math.round(x).toLocaleString('en-US');
  const mmss = (min) => { const s = Math.round(min * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const hm = (m) => (m >= 60 ? A().hmin(Math.round(m)) : Math.round(m) + ' min');

  // the week_view row of a plan row, when it has a match
  function of(r) {
    const a = A(); if (!a || !a.alpha('done_card') || r.type === 'rest') return null;
    const wv = (a.rowsOk('week_view') || []).find((x) => x.kind === 'plan' && x.date === r.date && Number(x.order) === Number(r.order));
    return wv && wv.done_text ? wv : null;
  }
  function acts(wv) {
    const ids = String(wv.done_ids || '').split(';').filter(Boolean);
    return ids.map((id) => (A().rowsOk('activities') || []).find((x) => String(x.activity_id) === id)).filter(Boolean);
  }
  function liftLog(date, redraw) {
    if (lifts.has(date)) return lifts.get(date);
    lifts.set(date, null);
    (async () => {
      let doc = null;
      try { const db = await CX.store(); const d = await db.doc('lift_log/' + date).get(); doc = d && d.exists ? { date, ...d.data() } : false; } catch (e) { doc = false; }
      lifts.set(date, doc); if (redraw) redraw();
    })();
    return null;
  }
  // the facts of the activity, endurance
  function endurance(r, wv, as) {
    const disc = wv.done_disc, min = as.reduce((s, x) => s + (n0(x.duration_min) || 0), 0) || n0(wv.done_minutes) || 0;
    const mov = as.reduce((s, x) => s + (n0(x.moving_min) || n0(x.duration_min) || 0), 0) || min;
    const mi = as.reduce((s, x) => s + (n0(x.distance_mi) || 0), 0), hr = n0((as[0] || {}).avg_hr), mx = Math.max(0, ...as.map((x) => n0(x.max_hr) || 0)) || null;
    const w = n0((as[0] || {}).avg_power_w), np = n0((as[0] || {}).norm_power_w), ft = as.reduce((s, x) => s + (n0(x.ascent_ft) || 0), 0);
    const f = { min, mov, hr, mx, w, np, ft, mi, disc, yd: disc === 'swim' && mi ? Math.round(mi * 1760 / 25) * 25 : null };
    f.pace = disc === 'swim' && f.yd ? mmss(mov / (f.yd / 100)) + ' per 100 yd' : disc === 'run' && mi ? mmss(mov / mi) + ' per mi' : null;
    f.speed = disc === 'bike' && mi ? (mi / (mov / 60)).toFixed(1) + ' mph' : null;
    return f;
  }
  // plan checks: [ok|warn, label, text]; each compares with a number the plan row carries
  function checks(r, wv, f) {
    const out = [], lo = n0(r.fallback_minutes), plan = n0(r.minutes), hi = n0(r.upper_minutes), m = f.min;
    if (wv.status === 'swapped') out.push(['warn', 'Sport', `a ${wv.done_disc === 'bike' ? 'ride' : wv.done_disc} in place of the ${r.type}`]);
    else if (wv.status === 'fallback') out.push(['ok', 'Sport', `the ${wv.done_disc === 'bike' ? 'ride' : wv.done_disc} the plan allows instead`]);
    if (m) {
      if (hi && m > hi * 1.1) out.push(['warn', 'Time', `${hm(m)}, over Max ${hm(hi)}`]);
      else if (lo && m < lo * 0.85) out.push(['warn', 'Time', `${hm(m)}, under Min ${hm(lo)}`]);
      else out.push(['ok', 'Time', `${hm(m)}${plan ? ', Plan ' + hm(plan) : ''}`]);
    }
    const cap = n0(r.hr_cap);
    if (cap && f.hr) out.push(f.hr > cap ? ['warn', 'Easy', `HR ${Math.round(f.hr)} avg, over the ${cap} cap`] : ['ok', 'Easy', `HR ${Math.round(f.hr)} avg, cap ${cap}`]);
    const py = yd(r.title) || yd(r.plan_say), my = yd(r.max_say);
    if (f.yd && py) {
      if (my && f.yd > my * 1.1) out.push(['warn', 'Distance', `${comma(f.yd)} yd, Max ${comma(my)}`]);
      else if (f.yd < py * 0.85) out.push(['warn', 'Distance', `${comma(f.yd)} yd, Plan ${comma(py)}`]);
      else out.push(['ok', 'Distance', `${comma(f.yd)} yd, Plan ${comma(py)}`]);
    }
    return out;
  }
  // lift facts from the lift log: lifts with a typed set, lifts skipped
  function liftFacts(r, doc) {
    const a = A(), ex = a.kind('lift_ex').filter((x) => x.routine === doc.routine);
    // the log's own ids first: a routine's slot codes can change after the day was logged (6.209.0 moved pull-ups to the warm-up)
    const all = [...a.kind('lift_ex'), ...a.kind('lift_xlib')];
    const nm = (slot) => { const id = (doc.ids || {})[slot]; const e = (id && all.find((x) => x.id === id && x.name)) || (!id && ex.find((x) => x.ex === slot)); return (e && e.name) || (id ? id.replace(/_/g, ' ') : slot); };
    const sets = doc.sets || {}, typed = Object.keys(sets).sort((x, y) => (x === 'W' ? '0' : x) < (y === 'W' ? '0' : y) ? -1 : 1).filter((k) => (sets[k] || []).some((s) => n0(s.reps))), skipped = (doc.skipped || []).filter((k) => !typed.includes(k));
    const rows = typed.map((k) => [nm(k), (sets[k] || []).filter((s) => n0(s.reps)).map((s) => (n0(s.lb) ? `${s.lb}×${s.reps}` : `${s.reps}`)).join(', ') + ((sets[k] || []).some((s) => n0(s.lb)) ? '' : ' reps')]);
    return { typed, skipped: skipped.map(nm), rows, rpe: n0(doc.rpe) };
  }
  function line(c, s, k, v) {
    const a = A(), l = a.el('div', 'dc-chk'); l.dataset.s = s;
    l.append(a.el('span', 'dc-chk-i', s === 'ok' ? '✓' : '!'), a.el('b', 'dc-chk-k', k), a.el('span', 'dc-chk-v', v)); c.append(l);
  }
  function kv(box, k, v) { if (v === null || v === undefined || v === '') return; const a = A(), d = a.el('div', 'dc-kv'); d.append(a.el('span', 'dc-kv-k', k), a.el('span', 'dc-kv-v', String(v))); box.append(d); }
  function note(r) {
    return A().kind('session_note').find((x) => x.date === r.date && Number(x.order) === Number(r.order)) || null;
  }
  // the card; rate(r, wv, rated) is app.js's rating control so the Rate fix stays in one place
  function card(r, w, wv, opts) {
    const a = A(), { el, mark } = a, c = el('div', 'dc-card'), wvw = `date=${wv.date}&kind=plan&order=${wv.order}`;
    c.dataset.where = w;
    const sum = el('p', 'dc-sum'), chk = el('div', 'dc-chks'), det = el('div', 'dc-det'), foot = el('div', 'dc-foot');
    det.hidden = true;
    let rated = n0(wv.rpe);
    const ids = String(wv.done_ids || '').split(';').filter(Boolean);
    const live = ids.map((id) => (CX.live && CX.live.get(id)) || null).find(Boolean); if (live && n0(live.rpe) !== null) rated = n0(live.rpe);
    if (wv.done_disc === 'strength') {
      const doc = liftLog(r.date, opts && opts.redraw), as = acts(wv), gm = as.reduce((s, x) => s + (n0(x.duration_min) || 0), 0) || n0(wv.done_minutes);
      const f = doc ? liftFacts(r, doc) : null;
      if (f && f.rpe !== null && rated === null) rated = f.rpe;
      const bits = [gm ? hm(gm) : null, f ? `${f.typed.length} lifts logged` : null].filter(Boolean);
      sum.append(mark(el('span', null, bits.join(' · ') || String(wv.done_text)), 'week_view', 'done_text', wvw));
      if (gm) { const lo = n0(r.fallback_minutes), hi = n0(r.upper_minutes), p = n0(r.minutes); line(chk, (lo && gm < lo * 0.85) || (hi && gm > hi * 1.1) ? 'warn' : 'ok', 'Time', `${hm(gm)}${p ? ', Plan ' + hm(p) : ''}`); }
      if (f && f.skipped.length) line(chk, 'warn', 'Skipped', f.skipped.join(', '));
      else if (f) line(chk, 'ok', 'Lifts', 'every planned lift logged');
      else if (doc === false) line(chk, 'warn', 'Lifts', 'none logged on the Lift page');
      if (f) for (const [k, v] of f.rows) kv(det, k, v);
    } else {
      const as = acts(wv), f = endurance(r, wv, as);
      const bits = [hm(f.min), f.yd ? comma(f.yd) + ' yd' : f.mi ? f.mi.toFixed(1) + ' mi' : null, f.w ? Math.round(f.w) + ' W' : null, f.hr ? 'HR ' + Math.round(f.hr) : null].filter(Boolean);
      sum.append(mark(el('span', null, bits.join(' · ')), 'activities', null, 'activity_id=' + (ids[0] || ''), 'duration, distance, power, avg HR'));
      for (const [s, k, v] of checks(r, wv, f)) line(chk, s, k, v);
      // rep lines (the athlete, Dec 23, 2026: "Raw (grade adj) • heart rate"): `rep` rows from intervals.py rep_rows, flagged against the Target
      const reps = a.kind('rep').filter((x) => x.date === r.date && Number(x.order) === Number(r.order)).sort((x, y) => x.n - y.n);
      if (reps.length) { line(chk, 'ok', 'Reps', 'raw (grade adj) • HR'); for (const x of reps) line(chk, x.flag ? 'warn' : 'ok', 'Rep ' + x.n, x.line + (x.flag ? ' · ' + x.flag : '')); }
      kv(det, 'Moving', f.mov ? hm(f.mov) : null); kv(det, 'Distance', f.yd ? comma(f.yd) + ' yd' : f.mi ? f.mi.toFixed(2) + ' mi' : null);
      kv(det, 'Pace', f.pace); kv(det, 'Speed', f.speed); kv(det, 'Heart rate', f.hr ? `${Math.round(f.hr)} avg${f.mx ? ', ' + Math.round(f.mx) + ' max' : ''}` : null);
      kv(det, 'Power', f.w ? `${Math.round(f.w)} W avg${f.np ? ', ' + Math.round(f.np) + ' W normalized' : ''}` : null); kv(det, 'Climb', f.ft ? comma(f.ft) + ' ft' : null);
    }
    kv(det, 'Planned', r.plan_say || a.noTime(r.title));
    const nt = note(r), cl = el('p', 'dc-coach');
    if (nt) { cl.append(el('b', null, 'Coach '), mark(el('span', null, nt.say), 'coach', 'say', `kind=session_note&date=${nt.date}&order=${nt.order}`)); if (nt.more) kv(det, 'Coach', nt.more); }
    else { cl.classList.add('is-wait'); cl.append(el('b', null, 'Coach '), el('span', null, 'line comes with the next data refresh')); }
    // rating: the same control the Done today box had (the Rate fix decides what it opens and where it sits)
    // the same words and button as the Done line (6.211.1): Rate opens the form on this session (forms.js CX.openRate)
    if (rated !== null) foot.append(mark(el('span', 'dc-rated', `You rated it ${rated} of 10`), 'week_view', 'rpe', wvw));
    else { const go = el('button', 'ck-btn ck-btn--quiet td-rate', 'Rate how hard it felt'); go.type = 'button'; go.addEventListener('click', () => (CX.openRate ? CX.openRate(ids[0]) : a.show('checkins', true))); foot.append(go); }
    const btn = el('button', 'td-more dc-more', 'Details'); btn.type = 'button';
    const set = (open) => { det.hidden = !open; btn.setAttribute('aria-expanded', String(open)); btn.textContent = open ? 'Less' : 'Details'; if (open) opened.add(w); else opened.delete(w); };
    set(opened.has(w)); btn.addEventListener('click', () => set(det.hidden));
    if (det.children.length) foot.append(btn);
    { const dw = el('span', 'ck-notice-w dc-w'); dw.append(a.icon('check'), 'Done'); sum.prepend(dw, ' '); } // the Done word of the per session Done line (6.211.1)
    c.append(sum, chk, cl, foot, det);
    return c;
  }
  // app.js renderToday: one session today draws its card in the Done box; the box then keeps only what no card shows
  function slot(box, done, redraw) {
    const a = A(), st = a.state, pl = a.dayRows().filter((r) => r.date === a.TODAY && r.type !== 'rest'), one = !st.multi && pl.length === 1 && of(pl[0]);
    box.classList.toggle('dc-box', !!one);
    if (one) { box.append(card(pl[0], `kind=day&date=${pl[0].date}&order=${pl[0].order}`, one, { redraw })); st.sized = false; }
    return a.alpha('done_card') ? done.filter((r) => r.kind !== 'plan' || !of(r)) : done;
  }
  // app.js two-a-day loop: draw the card for a finished session (state.sized false: renderBound hides the lead's sizes and More info), and whether any is finished
  function put(box, r, w, i, redraw) { const dn = of(r); if (!dn) return false; box.append(card(r, w, dn, { redraw })); if (!i) A().state.sized = false; return true; }
  const any = (rows) => rows.some((r) => of(r));
  CX.doneCard = { of, card, slot, put, any, checks, endurance, liftFacts };
})();
