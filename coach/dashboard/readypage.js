// readypage.js: the Readiness card on Today folds to the level word, and everything behind it opens one tap in on its own
// Readiness page (alpha ready_page, 6.245.0). the athlete, Dec 15, 2026: "Can we make the ready card slightly shorter vertically.
// Why this call doest seem very user facing when opened. Very hard to understand. This may also serve in a second drill down
// after selecting the readiness arrow to see the survey and watch data taking it off the home page"; picked C (word only,
// page behind it) "but make the word bigger".
// On Today: the level word (bigger), its meaning, the confidence bars and Survey and Watch ticks, and a chevron; a tap on
// the card or the chevron opens the page. On the page (Today with every other card hidden, a back button to Today): the
// score bar and bell, "Why <level> today" in plain labelled lines, the last 3 days and every survey and watch input.
// "Why this call" (the coach's own notes: z scores, file names, the pull log) leaves the page while this is on.
// Runs after ready.js inside CX.renderEarly, which app.js calls on every Today draw and ask.js after a survey save.
(() => {
  const CX = window.CX;
  const A = () => CX.app;
  const $ = (id) => document.getElementById(id);
  const st = { open: false };
  const on = () => !!(A() && A().alpha('ready_page'));
  // the same words as the vitals table and the feel meter: within 1 SD is usual, 2 SD or more is well above or below
  const wd = (z) => (z === null || z === undefined || Number.isNaN(z) ? null : Math.abs(z) < 1 ? 'usual for you' : (Math.abs(z) >= 2 ? 'well ' : '') + (z > 0 ? 'above usual' : 'below usual'));
  // Why <level> today: one line each for the survey, the watch, yesterday and today, from the rows the score reads
  // (ready_inputs from readiness.py, z scores with rhr and load sign flipped so that up is better; this morning's survey)
  function whyLines() {
    const { kind, N, TODAY } = A();
    const f0 = CX.feelToday, row = kind('feel_day').find((d) => d.date === TODAY), f = f0 && f0.saved_at ? f0 : row || null;
    const lines = [];
    if (f && N(f.energy) !== null) {
      const fz = CX.feelZ ? CX.feelZ(f) : null, p = N(f.pain) || 0;
      let s = `Energy ${N(f.energy)}, legs ${N(f.legs)}, rested ${N(f.sleep_q)}, stress ${N(f.stress)} of 5`;
      if (p > 0) s += `, pain ${p}`;
      const w = fz ? wd(fz.v) : null; lines.push(['Survey', w ? `${s}. ${w[0].toUpperCase()}${w.slice(1)}` : s]);
    } else lines.push(['Survey', 'Not done yet']);
    const wr = (kind('ready_inputs') || []).find((x) => x.date === TODAY);
    if (wr && (N(wr.hrv_ms) !== null || N(wr.rhr_bpm) !== null || N(wr.sleep_h) !== null)) {
      const raw = (z) => (N(z) === null ? null : -N(z)); // rhr and load arrive flipped (lower is better); say them as they are
      const part = [];
      if (N(wr.hrv_ms) !== null) part.push(`HRV ${N(wr.hrv_ms)} ms, ${wd(N(wr.hrv)) || 'no usual range yet'}`);
      if (N(wr.rhr_bpm) !== null) part.push(`rest HR ${N(wr.rhr_bpm)}, ${wd(raw(wr.rhr)) || 'no usual range yet'}`);
      if (N(wr.sleep_h) !== null) part.push(`sleep ${N(wr.sleep_h)} h, ${wd(N(wr.sleep)) || 'no usual range yet'}`);
      lines.push(['Watch', part.map((x) => x[0].toUpperCase() + x.slice(1)).join('. ')]);
      const tr = N(wr.load_trimp);
      if (tr !== null) lines.push(['Yesterday', tr === 0 ? 'Rest day' : `Training load ${tr}, ${wd(raw(wr.load)) || 'no usual range yet'}`]);
    } else lines.push(['Watch', 'Last night not synced yet']);
    const mean = ($('t-ready-m') && !$('t-ready-m').hidden && !$('t-ready-m').querySelector('button')) ? $('t-ready-m').textContent.trim() : '';
    const title = A().state.off ? '' : ($('t-title') ? $('t-title').textContent.trim() : '');
    if (mean) lines.push(['Today', title && title !== '—' ? `${mean}: ${title}` : mean]);
    return lines;
  }
  function paintWhy() {
    const { el } = A();
    let box = $('t-rp-why');
    if (!box) { box = el('div', 'rp-why'); box.id = 't-rp-why'; }
    const word = ($('t-ready') && $('t-ready').textContent.trim()) || '';
    const h = el('h3', 'rp-h', word && word !== '—' ? `Why ${word} today` : 'Why this read');
    const dl = el('dl', 'rp-dl');
    for (const [k, v] of whyLines()) dl.append(el('dt', null, k), el('dd', null, v));
    box.replaceChildren(h, dl);
    // inside the score section, between the bell and the last 3 days (renderScore redraws it each time, so place it again)
    const rs = $('t-rs'), days = rs && !rs.hidden && rs.querySelector('.td-rs-days');
    if (days) days.before(box); else { const mb = $('t-nm-btn'); if (mb) mb.before(box); }
  }
  function chev() {
    let b = $('t-rp-go');
    if (b) return b;
    const { el, icon } = A();
    b = el('button', 'rp-go'); b.id = 't-rp-go'; b.type = 'button'; b.setAttribute('aria-label', 'Open Readiness: why, survey and watch');
    b.append(icon('chevron', 'ck-chev'));
    b.addEventListener('click', (e) => { e.stopPropagation(); open(true); });
    return b;
  }
  function back() {
    let b = $('t-rp-back');
    if (b) return b;
    const { el, icon } = A();
    b = el('button', 'rp-back'); b.id = 't-rp-back'; b.type = 'button';
    b.append(icon('chevron', 'ck-chev'), 'Today');
    b.addEventListener('click', () => open(false));
    return b;
  }
  function open(v) {
    st.open = !!v; apply();
    window.scrollTo(0, 0);
    const f = st.open ? $('t-rp-back') : $('t-rp-go'); if (f) f.focus({ preventScroll: true, focusVisible: false }); // a tap shows no focus ring; the keyboard still lands here
  }
  function apply() {
    const root = document.documentElement, hero = $('t-hero'), pg = $('today');
    if (!on() || !hero || !pg) { delete root.dataset.rp; delete root.dataset.rpOpen; st.open = false; const g = $('t-rp-go'); if (g) g.remove(); const bk = $('t-rp-back'); if (bk) bk.remove(); return; }
    root.dataset.rp = '1';
    const main = hero.querySelector('.ck-call-main'), go = chev();
    if (main && go.parentNode !== main) main.append(go);
    const bk = back(), day = $('t-day'), anchor = day && day.parentNode === pg ? day : $('t-deck');
    if (anchor && bk.nextSibling !== anchor) anchor.before(bk);
    if (st.open) { root.dataset.rpOpen = '1'; const rs = $('t-rs'); if (rs) rs.open = true; paintWhy(); }
    else delete root.dataset.rpOpen;
    bk.hidden = !st.open; go.hidden = st.open;
    edge(hero);
  }
  // the score bar along the folded card's bottom edge (the athlete, Dec 15, 2026: "put the bar color code and day point at the very
  // bottom of the card framing, similar to what we do with fitness KPIs on the level bar"): a copy of the score section's bar,
  // its level segments and today's point, drawn by ready.js renderScore; none when there is no score today
  function edge(hero) {
    let e = $('t-rp-edge');
    const src = !st.open && $('t-rs') && !$('t-rs').hidden && $('t-rs').querySelector('.td-rs-scale .td-nm-bar');
    if (!src) { if (e) e.remove(); hero.classList.remove('rp-has-edge'); return; }
    if (!e) { e = A().el('div', 'rp-edge'); e.id = 't-rp-edge'; e.setAttribute('aria-hidden', 'true'); }
    const bar = src.cloneNode(true); bar.querySelectorAll('.td-nm-tk').forEach((t) => t.remove());
    e.replaceChildren(bar); if (e.parentNode !== hero) hero.append(e);
    hero.classList.add('rp-has-edge');
  }
  // a tap anywhere on the folded card opens the page, except on its own buttons (the check-in, the key session move days)
  document.addEventListener('click', (e) => {
    if (!on() || st.open) return;
    const hero = $('t-hero'); if (!hero || !hero.contains(e.target)) return;
    if (e.target.closest('button, a, input, label, summary, select, textarea')) return;
    open(true);
  });
  // leaving Today (a tab, the top bar) closes the page, so Today opens on the folded card next time
  document.addEventListener('click', (e) => { if (st.open && e.target.closest('#cx-bar, [role=tab], .cx-tabs')) { st.open = false; apply(); } }, true);
  const prev = CX.renderEarly;
  CX.renderEarly = (...a) => { if (prev) prev(...a); apply(); };
  CX.readyPage = { open: () => open(true), close: () => open(false), isOpen: () => st.open, lines: () => whyLines() };
})();
