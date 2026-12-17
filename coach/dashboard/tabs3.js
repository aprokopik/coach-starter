// Three tabs: Today, Plan, Progress (alpha three_tabs, 6.198.0; the athlete, Dec 4, 2026: "consider how we can reduce tabs at the
// bottom of the screen", build plan step 1: structure). With the switch on, the seven pages stay what they are for the
// code that draws them, and this file gives them three homes:
//   Today    = the Today page, plus the check-ins (one "Check-ins due" line that opens the Morning check-in, the surveys
//              and Rate a session in place), a Lift button in the top line, and This week so far (the Week totals circles and their panel).
//   Plan     = the Week page: week arrows on top, Next week on its check days, then the season, roadmap and check-in times.
//   Progress = the Season page: the next race with Finish line behind it, then one card each for Fitness, Health,
//              Habits and Records. Each card is the only door to its page.
// Lifts, Fitness and Health open one tap in, with a back button; the tab bar stays.
// Every card keeps its id and its own drawing code: this file only moves the card and asks its page to draw. With the
// switch off nothing here runs and the page is the seven tab page.
(function () {
  'use strict';
  const CX = window.CX, A = () => CX.app, $ = (id) => document.getElementById(id);
  // data-tabs="7" on <html> keeps the seven tab page whatever the switch says: the harness sets it, so the older page
  // checks keep testing the layout friends still see; harness/tabs3.js opens the page with ?tabs=3
  const on = () => document.documentElement.dataset.tabs !== '7' && !!(A() && A().alpha && A().alpha('three_tabs'));
  const HOME = { today: 'today', plan: 'week', progress: 'races' }; // the page each tab shows
  const UP = { today: 'today', checkins: 'today', lifts: 'today', week: 'plan', trends: 'progress', goals: 'progress', races: 'progress' };
  const BACK = { lifts: 'today', trends: 'progress', goals: 'progress' }; // pages one tap in, and the tab they go back to
  const NAME = { today: 'Today', plan: 'Plan', progress: 'Progress' };
  let built = false, busy = false, last = null, ciOpen = false, fin = false, rec = null, wkOpen = false, dirty = true, hadDue = false;
  const el = (t, c, x) => A().el(t, c, x);
  const icon = (n, c) => CX.ck.icon(n, c);
  const btn = (cls, fn) => { const b = el('button', cls); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const nextWeek = () => { const a = A(); return a.isoN(a.dayN(a.monday(a.TODAY)) + 7); };
  const go = (h) => { fin = false; if (CX.habits) CX.habits.reset(); A().show(HOME[h], true, true); };
  const flUp = () => document.querySelector('#r-fl .fl-back');
  const watch = (node, opts, fn) => { try { new MutationObserver(fn).observe(node, opts); } catch (e) { /* the first state stays */ } };
  // Opens on the last layout (6.215.0, F36; the athlete, Dec 6, 2026, on the tab bar waiting for the coach data: "feels like it takes
  // longer to load"): this device remembers whether three_tabs was on (localStorage cx-t3), and until the switches are known
  // the bar shows Today, Plan and Progress as inert stand-ins (theme.css .t3-pre); build() swaps in the real tabs, and with
  // the switch off the stand-ins hide once html.sw-known is set (app.js render)
  const remember = (v) => { try { localStorage.setItem('cx-t3', v ? '1' : '0'); } catch (e) { /* this device only */ } };
  { let pre = false; try { pre = localStorage.getItem('cx-t3') === '1'; } catch (e) { pre = false; }
    const nav = document.querySelector('.cx-tabs');
    if (pre && nav && document.documentElement.dataset.tabs !== '7') {
      document.documentElement.classList.add('t3-pre');
      for (const h of Object.keys(HOME)) { const b = document.createElement('button'); b.type = 'button'; b.className = 't3-tab t3-pre-tab'; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); b.setAttribute('aria-selected', String(h === 'today')); b.textContent = NAME[h]; nav.append(b); } } }

  // ---------- one-time build: the tab bar and each card's new home ----------
  function build() {
    built = true; document.documentElement.classList.add('t3');
    document.querySelectorAll('.t3-pre-tab').forEach((b) => b.remove()); document.documentElement.classList.remove('t3-pre');
    const nav = document.querySelector('.cx-tabs'), keys = Object.keys(HOME);
    keys.forEach((h, i) => {
      const b = btn('t3-tab', () => go(h)); b.id = 't3-' + h; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', HOME[h]); b.append(NAME[h]);
      b.addEventListener('keydown', (e) => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const n = keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]; go(n); $('t3-' + n).focus(); });
      nav.append(b);
    });
    const dot = el('span', 't3-dot'); dot.id = 't3-dot'; dot.hidden = true; dot.setAttribute('aria-hidden', 'true'); $('t3-today').append(dot);
    // one back button, one level up each tap (the athlete, Dec 4, 2026, on two stacked back buttons): a race's Finish line page goes
    // back to the race list, the list to Progress; finishline.js's own "All races" button is hidden and tapped from here
    const back = btn('t3-back', () => { if (A().state.page === 'races' && CX.habits && CX.habits.full()) { CX.habits.close(); return; } if (fin) { const up = flUp(); if (up) up.click(); else fin = false; chrome(); window.scrollTo(0, 0); } else go(BACK[A().state.page] || 'today'); }); back.id = 't3-back'; back.hidden = true;
    document.querySelector('.cx-bar').after(back);
    buildToday(); buildPlan(); buildProgress();
    if (window.dash && window.dash.onData) window.dash.onData(() => { dirty = true; });
  }

  function fold(id, title, kid) {
    const d = el('details', 't3-fold'); d.id = id; const s = el('summary'), n = el('span', 'ck-sub t3-fold-n'); n.id = id + '-n';
    s.append(el('b', null, title), n, icon('chevron', 'ck-chev')); d.append(s, kid); return d;
  }

  function buildToday() {
    // Check-ins: one line, then the Morning check-in, the surveys and Rate a session, each answered in place
    const grp = el('article', 'ck-tile t3-ci'); grp.id = 't3-ci'; $('t-ci').before(grp);
    const head = btn('t3-ci-h', () => { ciOpen = !ciOpen; chrome(); }); head.id = 't3-ci-h'; head.setAttribute('aria-controls', 't3-ci-b');
    const hn = el('span', 'ck-sub'); hn.id = 't3-ci-n'; const ht = el('b'); ht.id = 't3-ci-t';
    head.append(el('span', 'td-ci-dot'), ht, hn, icon('chevron', 'ck-chev'));
    const body = el('div', 't3-ci-b'); body.id = 't3-ci-b'; body.hidden = true;
    body.append($('t-qc'), fold('t3-sv', 'Surveys', $('ci-sv')), fold('t3-rate', 'Rate a session', $('t-session')));
    grp.append(head, body);
    watch($('t-ci'), { attributes: true, attributeFilter: ['data-n', 'hidden'] }, counts);
    watch($('fs-act'), { childList: true, subtree: true, characterData: true }, counts);
    watch($('ci-surveys'), { childList: true }, counts);
    // Lift: one filled button in the page's top line, on Today every day (the athlete, Dec 5, 2026: "lift button a little more
    // prominent on the today page", picked D of five placements). The week's count stays on the Strength circle alone.
    const lift = btn('ck-btn ck-btn--primary ck-btn--sm t3-lift', () => A().show('lifts', true, true)); lift.id = 't3-lift';
    lift.append(icon('strength'), 'Lift'); document.querySelector('#cx-top .cx-titlerow').append(lift);
    // This week so far: the Week totals circles and their panel, closed until a circle is tapped
    const tot = $('w-totals'), pan = $('w-load');
    pan.classList.add('t3-shut'); // shut from the first draw, so app.js drawLoad leaves its chart until a circle opens it
    tot.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('.wk-tab'); if (!t) return;
      wkOpen = !(wkOpen && tot.dataset.t3 === t.id); tot.dataset.t3 = t.id; week();
    });
    // Friday to Sunday: one line that goes to Plan, where next week is confirmed or changed
    const nwl = btn('ck-tile t3-nwl', () => go('plan')); nwl.id = 't3-nwl'; nwl.hidden = true;
    nwl.append(el('span', 'td-ci-dot'), el('b', null, 'Next week is ready to confirm'), el('span', 'ck-sub', 'Plan'), icon('go'));
    watch($('t-nw'), { attributes: true, attributeFilter: ['hidden'] }, () => { nwl.hidden = $('t-nw').hidden; plan(); });
    $('t-workout').after(tot, pan, nwl);
    $('t-deck').prepend($('w-race')); // race week banner
  }

  function buildPlan() {
    const wk = $('week'), h = (t) => el('h2', 'ck-h2 t3-h', t);
    $('w-stale').after($('t-nw'));
    wk.append(h('Season'), $('r-tl'), $('r-hub'), $('r-season').parentNode, h('Check-in times'), $('ct')); // .sn-split holds the season list and the roadmap
    for (const id of ['w-prev', 'w-next']) $(id).addEventListener('click', plan);
  }

  function card(id, ic, title, to) {
    const c = el('article', 'ck-tile t3-card'); c.id = id;
    const hd = btn('t3-card-h', to), sub = el('span', 'ck-sub'); sub.id = id + '-n';
    hd.append(icon(ic), el('b', null, title), sub, icon('go')); c.append(hd);
    return c;
  }

  function buildProgress() {
    const rc = $('races'), race = $('r-race');
    const title = el('h2', 'ck-h2 t3-title', 'Progress'); race.before(title);
    watch($('r-fl'), { childList: true }, () => { if (fin) chrome(); }); // the back button names the level above: the race list or Progress
    // Finish line is what the race card opens to
    const fl = btn('t3-fl', () => { fin = true; rec = null; pick('finish'); if (flUp()) flUp().click(); chrome(); window.scrollTo(0, 0); }); fl.id = 't3-fl'; fl.hidden = true;
    fl.append(el('b', null, 'Finish line'), el('span', 'ck-sub', 'If raced today'), icon('go')); race.append(fl);
    const fit = card('t3-fit', 'fitness', 'Fitness', () => A().show('trends', true, true));
    const goals = el('div', 't3-goals'); goals.id = 't3-goals'; const blk = el('div'); blk.id = 't3-blk'; blk.hidden = true; const nx = el('div', 't3-next'); nx.id = 't3-next'; fit.append(goals, blk, nx);
    nx.addEventListener('click', () => A().show('trends', true, true));
    const hl = card('t3-hl', 'health', 'Health', () => A().show('goals', true, true));
    const row = el('div', 't3-pil'); row.id = 't3-pil'; hl.append(row);
    // Habits: the card is its own page, so it opens in place
    const adh = $('t-adh'), ah = adh.querySelector('.ck-tile-head');
    const tog = btn('t3-adh-tog', () => { adh.classList.toggle('t3-open'); tog.setAttribute('aria-expanded', String(adh.classList.contains('t3-open'))); });
    tog.setAttribute('aria-label', 'More about these habits'); tog.setAttribute('aria-expanded', 'false'); tog.append(icon('chevron', 'ck-chev')); ah.append(tog);
    // Records: Season so far, Hall of fame and Badges open under the card
    const rcd = el('article', 'ck-tile t3-card'); rcd.id = 't3-rec';
    const rh = el('div', 't3-card-h'); rh.append(icon('badge'), el('b', null, 'Records')); const rb = el('div', 't3-recb');
    for (const [k, t] of [['records', 'Hall of fame'], ['badges', 'Badges'], ['sofar', 'Season so far']]) {
      const b = btn('t3-recbtn', () => { rec = rec === k ? null : k; pick(rec); chrome(); }); b.dataset.k = k; b.append(t); rb.append(b);
    }
    rcd.append(rh, rb);
    race.after(fit, hl, adh, rcd, $('r-st'));
    rc.dataset.t3 = '';
  }

  // open one panel of the Season summary card (block.js keeps which one is open); null folds it
  function pick(k) {
    for (const inp of document.querySelectorAll('#r-st-tabs input[type=radio]')) {
      if (inp.value === k && !inp.checked) { inp.checked = true; inp.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (!k && inp.checked) { inp._was = true; inp.click(); }
    }
  }

  // ---------- what follows each draw ----------
  function counts() {
    const ci = $('t-ci'); if (!ci || !$('t3-ci-t')) return;
    const due = ci.hidden ? 0 : Number(ci.dataset.n) || 0;
    // not rated: sessions of today and the two days before it (the form's own labels: "Wed Dec 2 · ride · 60 min · rated")
    const a = A(), days = [0, 1, 2].map((i) => d3.utcFormat('%a %b %-d')(a.P(a.isoN(a.TN - i))) + ' ·');
    const un = [...$('fs-act').options].filter((o) => o.value && o.value !== '__manual' && !/· rated$/.test(o.textContent) && days.some((d) => o.textContent.startsWith(d))).length;
    const sv = document.querySelectorAll('#ci-surveys > article.ci-card').length, n = due + un;
    $('t3-ci-t').textContent = n ? 'Check-ins due' : 'Check-ins'; $('t3-ci-n').textContent = n ? String(n) : 'All done';
    $('t3-ci').classList.toggle('is-due', !!n);
    // the last one due was just answered: the open group shuts, so the card leaves Today at once (the athlete, Dec 5, 2026); never
    // while a question still shows in it (the athlete, Dec 7, 2026: the morning check-in shut after its first answer)
    const asking = !!$('t3-ci-b').querySelector('#t-qc:not([hidden]) #t-qc-q, [id^="ci-"][id$="-qh"]');
    if (!n && hadDue && ciOpen && !asking) { ciOpen = false; chrome(); }
    hadDue = !!n;
    $('t3-sv-n').textContent = sv ? `${sv} due` : 'None due'; $('t3-rate-n').textContent = un ? `${un} not rated` : 'All rated';
    $('t3-dot').hidden = !due;
  }
  function week() { // Today: the circles' panel stays shut until a circle is tapped
    const tot = $('w-totals'); $('w-load').classList.toggle('t3-shut', !wkOpen);
    const h = tot.querySelector('h2'); if (h) h.textContent = 'This week so far';
    if (!wkOpen) for (const t of tot.querySelectorAll('.wk-tab')) t.setAttribute('aria-selected', 'false');
    else if ($('w-load').dataset.stale) A().drawLoad(); // the chart skipped while shut draws on open
  }
  function lift() {
    const a = A(), row = a.kind('outcome_week').find((x) => x.start === a.monday(a.TODAY));
    const tgt = row ? a.N(row.lifts_target != null ? row.lifts_target : row.lifts_planned) || 2 : 2;
    $('t3-lift').setAttribute('aria-label', `Lift, ${row ? a.N(row.lifts_done) || 0 : 0} of ${tgt} this week`);
  }
  function plan() { // Next week's card shows on next week only, in place of that week's list
    const nw = $('t-nw'); $('week').classList.toggle('t3-nwon', !!nw && !nw.hidden && A().state.week === nextWeek());
  }
  function cards() {
    // the block's goals as three small tiles, read from the block card block.js draws (the same figures and states)
    const gs = $('t3-goals'); gs.replaceChildren();
    for (const k of document.querySelectorAll('#t3-blk .bk-kpi')) {
      const nm = k.querySelector('.bk-kpi-t > span:last-child'), v = k.querySelector('.bk-row > span'), st = k.querySelector('.bk-state'), g = el('div', 't3-goal');
      g.append(el('span', 'ck-sub', nm ? nm.textContent.replace(/ at \d+ bpm$/, '') : ''), el('b', null, v ? v.textContent : '')); if (st) g.append(st.cloneNode(true)); gs.append(g);
    }
    const nx = $('t3-next'), m = $('mx-next'); nx.replaceChildren();
    if (m) { const c = el('div', 'mx-next'); c.innerHTML = m.innerHTML; nx.append(c); }
    const row = $('t3-pil'), ps = [...document.querySelectorAll('#hp-sum .hp-rbtn')]; row.replaceChildren();
    for (const b of ps) { const s = el('span', 'hp-rbtn'); s.dataset.s = b.dataset.s; s.innerHTML = b.innerHTML; row.append(s); }
    $('t3-hl-n').textContent = ps.length ? `${ps.filter((b) => b.dataset.s === 'good').length} of ${ps.length} in range` : '';
    $('t3-fit-n').textContent = 'Block goals'; $('t3-fl').hidden = $('r-st-fl').hidden;
  }
  function chrome() {
    const pg = A().state.page, home = UP[pg] || 'today';
    for (const h of Object.keys(HOME)) { const t = $('t3-' + h), s = h === home; t.setAttribute('aria-selected', String(s)); t.tabIndex = s ? 0 : -1; }
    const hab = pg === 'races' && !!(CX.habits && CX.habits.full());
    const back = $('t3-back'), to = pg === 'races' && (fin || hab) ? 'progress' : BACK[pg];
    back.hidden = !to;
    if (to) {
      back.replaceChildren(icon('chevron', 'ck-chev'), fin && flUp() ? 'Finish line' : NAME[to]);
      // the back button rides in the pinned range row on Fitness and Health, so it stays on screen while the page scrolls
      // (alpha pinned_back, 6.217.0; the athlete, Dec 6, 2026: "persistant back button on fitness and health metrics with the time
      // line selector"); the same one button moves, never a second one
      const dock = A().alpha('pinned_back') && $(pg).querySelector(':scope > .ft-span');
      if (dock) dock.prepend(back); else $(pg).prepend(back);
    }
    $('t3-lift').hidden = pg !== 'today';
    const rc = $('races'); rc.classList.toggle('t3-fin', fin); rc.classList.toggle('t3-hab', hab); rc.classList.toggle('t3-st', fin || !!rec);
    for (const b of document.querySelectorAll('.t3-recbtn')) b.setAttribute('aria-pressed', String(rec === b.dataset.k));
    $('t3-ci-b').hidden = !ciOpen; $('t3-ci-h').setAttribute('aria-expanded', String(ciOpen)); $('t3-ci').classList.toggle('is-open', ciOpen);
    // surveys that are due answer on Today; the done and not due ones sit at the foot of Health
    const sv = $('ci-sv'), want = pg === 'goals' ? $('hp') : $('t3-sv'); if (sv.parentNode !== want) want.append(sv);
  }

  CX.t3 = {
    // show(): the Check-in page is the group on Today now
    // habits2.js: the Habits card opens its own page in place on Progress, with the one back button (the athlete, Dec 7, 2026)
    habits(v) { if (!on()) { if (CX.renderPlanCard) CX.renderPlanCard(); return; } fin = false; rec = null; A().show('races', true, true); },
    // the rows only Plan and Progress show load the first time the athlete leaves Today (words.js coachMore, 6.249.0)
    page(p) { if (p !== 'today' && p !== 'checkins' && CX.coachMore) CX.coachMore(); if (!on()) return p; if (p !== 'races' && CX.habits) CX.habits.reset(); if (p === 'checkins') { ciOpen = true; return 'today'; } if (p !== 'races') fin = false; return p; },
    // render(): draw what else this home holds, then set the bar, the back button and the folds
    after() {
      // seven tabs (three tabs off): every tab is one tap away, so the rest of the rows load at once (6.249.0)
      if (!on()) { if (CX.coachMore && window.dash && dash.data('coach').status === 'ok') CX.coachMore(); if (document.documentElement.dataset.tabs !== '7' && window.dash && dash.data('coach').status === 'ok') remember(false); return; }
      if (busy || !CX.ck) return; if (!built) { build(); remember(true); }
      const a = A(), pg = a.state.page;
      busy = true;
      try {
        if (pg === 'today') { a.state.week = a.monday(a.TODAY); a.renderWeek(); if (CX.renderCheckins) CX.renderCheckins(); lift(); week(); }
        else if (pg === 'week') {
          if (last !== 'week') { a.state.week = nextWeek(); a.renderWeek(); }
          if (CX.renderRaces) CX.renderRaces(); if (CX.renderTasks) CX.renderTasks(); if (CX.renderReview) CX.renderReview(); plan();
        } else if (pg === 'races') {
          if (dirty || !$('mx-next')) { dirty = false; a.renderTrends(); a.renderGoals(); }
          if (CX.renderBlock) CX.renderBlock($('t3-blk')); if (CX.renderPlanCard) CX.renderPlanCard(); cards();
        }
      } finally { busy = false; }
      last = pg; counts(); chrome();
    },
  };
})();
