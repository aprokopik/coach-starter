// micro.js: the 90 day no sweat challenge card on Today (alpha micro_challenge, 6.243.0). the athlete, Dec 15, 2026: "Lets start
// this as a 90 day challenge and give me a card on today to input. It should drive me to what to do. Each day and check each
// when complete since i should not enter extra reps"; earlier: "I would want to not sweat and do it very quickly".
// The coach writes each day's card (coach/tools/micro.py: rows micro_day for today and tomorrow, micro_meta). A check day
// shows each move with its reps and a tick; a test day asks one all out set of each test move as a number. Every tap turns
// green at once (the athlete, Dec 6: instant gratification) and saves micro_log/<day> {date, done, test, saved_at} behind it;
// micro.py ingest copies it into coach/micro_log.csv at the morning run. app.js is at its cap, so this file runs inside
// CX.renderReview (review.js), which app.js calls on every Today draw; the card is made here, just under the Ready card.
(() => {
  const CX = window.CX;
  const A = () => CX.app;
  const $ = (id) => document.getElementById(id);
  const alpha = (id) => !!(A() && A().kind('alpha').some((b) => b.id === id));
  const TIER_W = { grey: 'Grey', silver: 'Silver', gold: 'Gold' }, TIER_S = { grey: '3d', silver: '3w', gold: '3m' }; // the habit ladder's coins (habits2.js)
  const st = { day: '', doc: null, read: false, busy: false, err: false, draft: {}, open: new Set(), fold: true };

  const json = (v, d) => { try { return typeof v === 'string' ? JSON.parse(v) : v || d; } catch (e) { return d; } };
  async function load(day) {
    if (st.day === day && st.read) return;
    st.day = day; st.read = true; st.doc = null; st.draft = {}; st.open = new Set(); st.fold = true;
    try { const db = await CX.store(); const d = await db.doc('micro_log/' + day).get(); st.doc = d.exists ? d.data() : null; } catch (e) { st.doc = null; }
  }
  async function save() {
    const doc = { date: st.day, done: [...((st.doc && st.doc.done) || [])], test: { ...((st.doc && st.doc.test) || {}) }, saved_at: new Date().toISOString() };
    st.doc = doc; st.err = false;
    try { const db = await CX.store(); await db.doc('micro_log/' + st.day).set(doc); } catch (e) { st.err = true; }
    paint();
  }
  // the daily target a test sets (the same rule as micro.py target: pct of the test, never closer than rir reps, at least 1)
  const aim = (n, a) => (n && a.pct ? Math.max(1, Math.min(Math.round(n * Number(a.pct)), n - Number(a.rir || 3))) : null);

  function card() {
    let c = $('t-mc');
    if (c) return c;
    const { el } = A(), anchor = $('t-hero') || $('t-workout'); // just under the Ready card (the athlete, Dec 15, 2026: "Put this just undr the ready card")
    if (!anchor) return null;
    c = el('article', 'ck-tile td-mc'); c.id = 't-mc'; c.setAttribute('aria-labelledby', 't-mc-h');
    anchor.after(c);
    return c;
  }

  // folded like the morning check-in (the athlete, Dec 15, 2026: "Or it totally collapses but flags for somethig. To do like morning
  // checkins"): folded, the card is its title, what is next and a bar; a tap on the title opens the sets
  function head(c, row, meta, next) {
    const { el, mark } = A(), h = el('div', 'ck-tile-head td-mc-head');
    h.setAttribute('role', 'button'); h.tabIndex = 0; h.setAttribute('aria-controls', 't-mc-body'); h.setAttribute('aria-expanded', String(!st.fold));
    const tg = () => { st.fold = !st.fold; paint(); const f = !st.fold && $('t-mc-body') && $('t-mc-body').querySelector('button, input'); if (f) f.focus(); };
    h.addEventListener('click', tg); h.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tg(); } });
    const t = mark(el('h2', 'ck-h3 td-mc-ttl', `${meta.name || '90 day challenge'} · Day ${row.n}`), 'coach', 'name', 'kind=micro_meta'); t.id = 't-mc-h';
    h.append(t);
    if (meta.tier) { const coin = el('span', 'hb-coin is-sm t-' + meta.tier); coin.append(el('b', null, TIER_S[meta.tier] || '')); coin.setAttribute('aria-label', (TIER_W[meta.tier] || meta.tier) + ' tier'); mark(coin, 'coach', 'tier', 'kind=micro_meta'); h.append(coin); }
    h.append(el('span', 'ask-n td-mc-n' + (next.done ? ' is-done' : ''), next.text));
    c.append(h);
    if (next.bar.length) { const pr = el('div', 'qc-prog td-mc-prog'); pr.setAttribute('aria-hidden', 'true'); for (const b of next.bar) pr.append(el('i', b)); c.append(pr); }
  }

  function tick(it, done) {
    const { el } = A(), b = el('button', 'td-mc-row' + (done ? ' is-done' : '')); b.type = 'button';
    b.setAttribute('aria-pressed', String(done));
    const box = el('span', 'td-mc-box'); box.setAttribute('aria-hidden', 'true'); box.append(el('b', null, done ? '✓' : ''));
    const t = el('span', 'td-mc-t'), main = el('span', 'td-mc-w');
    main.append(el('b', null, String(it.reps)), ' ' + it.name + (it.lb ? ` · ${it.lb} lb` : ''));
    t.append(main); // one line a move (the athlete, Dec 15, 2026: "Can we make this more condensed?"); the cue sits in the tap's title and on test days
    if (it.how) b.title = it.how;
    b.append(box, t);
    b.addEventListener('click', () => {
      const d = new Set((st.doc && st.doc.done) || []);
      if (d.has(it.id)) d.delete(it.id); else d.add(it.id); if (it.round) st.open.delete(it.round);
      st.doc = { ...(st.doc || {}), done: [...d] }; paint(); save();
      // the tick that finishes a round folds the whole card after a beat, so the green lands first (the athlete, Dec 15, 2026: "I want it to collaps when morning is complete")
      const rk = it.round || '', mates = json(st.row.items, []).filter((x) => x.kind === 'check' && (x.round || '') === rk);
      if (d.has(it.id) && mates.every((x) => d.has(x.id))) setTimeout(() => { st.fold = true; paint(); }, 700);
    });
    return b;
  }

  function testRow(it) {
    const { el } = A(), key = it.id.replace(/^test_/, ''), saved = st.doc && st.doc.test && st.doc.test[key];
    const row = el('div', 'td-mc-test' + (saved ? ' is-done' : ''));
    const id = 't-mc-' + key, lb = el('label', 'td-mc-tl'); lb.htmlFor = id;
    lb.append(el('b', null, it.name), el('span', 'ck-sub td-mc-how', it.how + (it.last ? `. Last test: ${it.last}` : '')));
    const inp = el('input', 'ck-input td-mc-in'); inp.id = id; inp.type = 'number'; inp.inputMode = 'numeric'; inp.min = '0'; inp.max = '200';
    inp.placeholder = 'Reps'; inp.value = st.draft[key] != null ? st.draft[key] : saved || '';
    inp.addEventListener('input', () => { st.draft[key] = inp.value; });
    row.append(lb, inp);
    const n = Number(saved);
    const aims = (it.aims || []).filter((a) => aim(n, a));
    if (saved && it.sets && aims.length) row.append(el('p', 'ck-sub td-mc-next', `Daily ${it.sets.toLowerCase()}: ` + aims.map((a) => (a.round ? `${aim(n, a)} ${a.round.toLowerCase()}` : String(aim(n, a)))).join(', ')));
    return row;
  }

  // the folded line: what is left today, the way the check-in shows "1 of 6"
  function nextUp(row, items, ds, ck) {
    if (row.mode === 'off') return { text: 'Lift day, nothing to do', done: true, bar: [] };
    const tests = items.filter((i) => i.kind === 'test'), tested = tests.every((i) => st.doc && st.doc.test && st.doc.test[i.id.replace(/^test_/, '')] !== undefined);
    const bar = ck.map((i) => (ds.has(i.id) ? 'on' : ''));
    if (!tested) return { text: 'Test day', done: false, bar: [...tests.map(() => 'now'), ...bar] };
    const rounds = []; for (const it of ck) { const k = it.round || ''; let g = rounds.find((x) => x.k === k); if (!g) { g = { k, name: it.round_name || '', items: [] }; rounds.push(g); } g.items.push(it); }
    const open = rounds.find((g) => !g.items.every((i) => ds.has(i.id)));
    if (!open) return { text: 'Done', done: true, bar };
    const n = open.items.filter((i) => ds.has(i.id)).length, kept = rounds.some((g) => g !== open && g.items.every((i) => ds.has(i.id)));
    const i0 = bar.indexOf(''); if (i0 >= 0) bar[i0] = 'now';
    return { text: `${open.name || 'Sets'} ${n} of ${open.items.length}`, done: false, bar }; // no "bonus" here: the title row stays one line at 375 px (onerow.js); the open card says it
  }

  function paint() {
    const c = $('t-mc'); if (!c || !st.row) return;
    const { el } = A(), row = st.row, meta = st.meta, items = json(row.items, []);
    c.replaceChildren();
    const ds = new Set((st.doc && st.doc.done) || []), ck = items.filter((i) => i.kind === 'check');
    head(c, row, meta, nextUp(row, items, ds, ck));
    c.classList.toggle('is-fold', st.fold);
    const body = el('div', 'td-mc-body'); body.id = 't-mc-body'; body.setAttribute('data-source', 'coach'); body.setAttribute('data-where', 'kind=micro_day&date=' + row.date); body.setAttribute('data-derived', 'micro items');
    if (row.mode === 'off') {
      body.append(el('p', 'td-mc-off', 'Lift day: your lift covers it. Nothing to do here today.'));
      c.append(body); return;
    }
    const doneSet = new Set((st.doc && st.doc.done) || []);
    if (row.mode === 'test') {
      body.append(el('p', 'td-mc-lead', 'Test day. One all out set of each, then type the reps. Your daily targets come from this.'));
      const tests = items.filter((i) => i.kind === 'test');
      for (const it of tests) body.append(testRow(it));
      const sv = el('button', 'ck-btn ck-btn--primary td-mc-save', tests.some((i) => st.doc && st.doc.test && st.doc.test[i.id.replace(/^test_/, '')] !== undefined) ? 'Update test' : 'Save test'); sv.type = 'button';
      sv.addEventListener('click', () => {
        const t = { ...((st.doc && st.doc.test) || {}) };
        for (const it of tests) { const k = it.id.replace(/^test_/, ''), v = st.draft[k]; if (v !== undefined && v !== '' && Number(v) >= 0) t[k] = Math.round(Number(v)); }
        st.doc = { ...(st.doc || {}), test: t }; st.draft = {}; paint(); save();
      });
      body.append(sv);
    }
    const checks = items.filter((i) => i.kind === 'check');
    // one group a round (the athlete, Dec 15, 2026: "light morning and harder evening ... a promis to do one"); a test day has one
    const groups = [];
    for (const it of checks) { const k = it.round || ''; let g = groups.find((x) => x.k === k); if (!g) { g = { k, name: it.round_name || '', how: it.round_how || '', items: [] }; groups.push(g); } g.items.push(it); }
    if (checks.length && row.mode === 'test') body.append(el('p', 'td-mc-lead', 'Then tick these off:'));
    for (const g of groups) {
      const gd = g.items.every((i) => doneSet.has(i.id));
      // a finished round folds to one green line (the athlete, Dec 15, 2026: "I want it to collaps when morning is complete"); a tap opens it to fix a tick
      if (g.name && gd && !st.open.has(g.k)) {
        const b = el('button', 'td-mc-fold'); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
        const box = el('span', 'td-mc-box'); box.setAttribute('aria-hidden', 'true'); box.append(el('b', null, '✓'));
        b.append(box, el('b', null, `${g.name} done`), el('span', 'ck-sub', ` · ${g.items.length} of ${g.items.length}`));
        b.addEventListener('click', () => { st.open.add(g.k); paint(); });
        body.append(b); continue;
      }
      if (g.name) {
        const h = el(gd ? 'button' : 'p', 'td-mc-rh' + (gd ? ' is-done' : '')); h.append(el('b', null, g.name), el('span', 'ck-sub', ' · ' + g.how));
        if (gd) { h.type = 'button'; h.setAttribute('aria-expanded', 'true'); h.addEventListener('click', () => { st.open.delete(g.k); paint(); }); }
        body.append(h);
      }
      const ul = el('div', 'td-mc-list'); ul.setAttribute('role', 'group'); ul.setAttribute('aria-label', g.name ? g.name + ' sets' : "Today's sets");
      for (const it of g.items) ul.append(tick(it, doneSet.has(it.id)));
      body.append(ul);
    }
    const tested = items.filter((i) => i.kind === 'test').every((i) => st.doc && st.doc.test && st.doc.test[i.id.replace(/^test_/, '')] !== undefined);
    const kept = groups.filter((g) => g.items.every((i) => doneSet.has(i.id))).length;
    const line = el('p', 'td-mc-st'); line.setAttribute('role', 'status');
    const k = Number(meta.done || 0) + 1, days = `${k} day${k === 1 ? '' : 's'} kept so far.`;
    if (tested && (kept === groups.length || (row.mode === 'check' && kept >= 1))) {
      line.classList.add('is-done');
      line.textContent = groups.length > 1 && kept === groups.length ? `Day ${row.n} done, both rounds. ${days}` : groups.length > 1 ? `Day ${row.n} kept. ${groups.find((g) => !g.items.every((i) => doneSet.has(i.id))).name} round is a bonus.` : `Day ${row.n} done. ${days}`;
    } else line.textContent = row.mode === 'test' && !tested ? 'All out on the test sets only.' : groups.length > 1 ? 'One round keeps the day. Both is a bonus.' : 'Stop 2 to 3 reps short. Space them out, no sweat.';
    if (st.err) line.textContent = 'Not saved. Tap again to retry.';
    body.append(line);
    c.append(body);
  }

  // ride along on review.js's Today hook (loaded before this file); app.js looks CX.renderReview up on every draw
  const rv = CX.renderReview;
  CX.renderReview = function () { CX.renderMicro(); return rv ? rv.apply(this, arguments) : undefined; };

  CX.renderMicro = async function () {
    const old = $('t-mc');
    if (!A() || !alpha('micro_challenge')) { if (old) old.hidden = true; return; }
    const { TODAY, kind } = A(), row = kind('micro_day').find((r) => r.date === TODAY), meta = kind('micro_meta')[0];
    if (!row || !meta) { if (old) old.hidden = true; return; }
    const c = card(); if (!c) return;
    c.hidden = false; st.row = row; st.meta = meta;
    await load(TODAY);
    paint();
  };
})();
