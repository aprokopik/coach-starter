// micro.js: the 90 day no sweat challenge card on Today (alpha micro_challenge, 6.243.0). the athlete, Dec 15, 2026: "Lets start
// this as a 90 day challenge and give me a card on today to input. It should drive me to what to do. Each day and check each
// when complete since i should not enter extra reps"; earlier: "I would want to not sweat and do it very quickly".
// The coach writes each day's card (coach/tools/micro.py: rows micro_day for today and tomorrow, micro_meta). A check day
// shows each move with its reps and a tick; a test day asks one all out set of each test move as a number. Every tap turns
// green at once (the athlete, Dec 6: instant gratification) and saves micro_log/<day> {date, done, test, saved_at} behind it;
// micro.py ingest copies it into coach/micro_log.csv at the morning run. app.js is at its cap, so this file runs inside
// CX.renderReview (review.js), which app.js calls on every Today draw; the card is made here, under This week.
(() => {
  const CX = window.CX;
  const A = () => CX.app;
  const $ = (id) => document.getElementById(id);
  const alpha = (id) => !!(A() && A().kind('alpha').some((b) => b.id === id));
  const TIER_W = { grey: 'Grey', silver: 'Silver', gold: 'Gold' }, TIER_S = { grey: '3d', silver: '3w', gold: '3m' }; // the habit ladder's coins (habits2.js)
  const st = { day: '', doc: null, read: false, busy: false, err: false, draft: {} };

  const json = (v, d) => { try { return typeof v === 'string' ? JSON.parse(v) : v || d; } catch (e) { return d; } };
  async function load(day) {
    if (st.day === day && st.read) return;
    st.day = day; st.read = true; st.doc = null; st.draft = {};
    try { const db = await CX.store(); const d = await db.doc('micro_log/' + day).get(); st.doc = d.exists ? d.data() : null; } catch (e) { st.doc = null; }
  }
  async function save() {
    const doc = { date: st.day, done: [...((st.doc && st.doc.done) || [])], test: { ...((st.doc && st.doc.test) || {}) }, saved_at: new Date().toISOString() };
    st.doc = doc; st.err = false;
    try { const db = await CX.store(); await db.doc('micro_log/' + st.day).set(doc); } catch (e) { st.err = true; }
    paint();
  }
  // the daily target a test sets (the same rule as micro.py target: pct of the test, never closer than rir reps, at least 1)
  const aim = (n, it) => (n && it.pct ? Math.max(1, Math.min(Math.round(n * Number(it.pct)), n - Number(it.rir || 3))) : null);

  function card() {
    let c = $('t-mc');
    if (c) return c;
    const { el } = A(), anchor = $('t-workout');
    if (!anchor) return null;
    c = el('article', 'ck-tile td-mc'); c.id = 't-mc'; c.setAttribute('aria-labelledby', 't-mc-h');
    anchor.after(c);
    return c;
  }

  function head(c, row, meta) {
    const { el, mark } = A(), h = el('div', 'ck-tile-head td-mc-head');
    h.append(el('h2', 'ck-eyebrow td-eb', '90 day challenge')); h.lastChild.id = 't-mc-h';
    const right = el('span', 'td-mc-n');
    const n = mark(el('span', null, `Day ${row.n} of ${meta.days || 90}`), 'coach', 'n', 'kind=micro_day&date=' + row.date);
    right.append(n);
    if (meta.tier) { const coin = el('span', 'hb-coin is-sm t-' + meta.tier); coin.append(el('b', null, TIER_S[meta.tier] || '')); coin.setAttribute('aria-label', (TIER_W[meta.tier] || meta.tier) + ' tier'); mark(coin, 'coach', 'tier', 'kind=micro_meta'); right.prepend(coin); }
    h.append(right); c.append(h);
  }

  function tick(it, done) {
    const { el } = A(), b = el('button', 'td-mc-row' + (done ? ' is-done' : '')); b.type = 'button';
    b.setAttribute('aria-pressed', String(done));
    const box = el('span', 'td-mc-box'); box.setAttribute('aria-hidden', 'true'); box.append(el('b', null, done ? '✓' : ''));
    const t = el('span', 'td-mc-t'), main = el('span', 'td-mc-w');
    main.append(el('b', null, String(it.reps)), ' ' + it.name + (it.lb ? ` · ${it.lb} lb` : ''));
    t.append(main); if (it.how) t.append(el('span', 'ck-sub td-mc-how', it.how));
    b.append(box, t);
    b.addEventListener('click', () => {
      const d = new Set((st.doc && st.doc.done) || []);
      if (d.has(it.id)) d.delete(it.id); else d.add(it.id);
      st.doc = { ...(st.doc || {}), done: [...d] }; paint(); save();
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
    if (saved && it.sets) row.append(el('p', 'ck-sub td-mc-next', `Daily from now on: ${aim(n, it)} ${it.sets.toLowerCase()}`));
    return row;
  }

  function paint() {
    const c = $('t-mc'); if (!c || !st.row) return;
    const { el } = A(), row = st.row, meta = st.meta, items = json(row.items, []);
    c.replaceChildren(); head(c, row, meta);
    const body = el('div', 'td-mc-body'); body.setAttribute('data-source', 'coach'); body.setAttribute('data-where', 'kind=micro_day&date=' + row.date); body.setAttribute('data-derived', 'micro items');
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
    if (checks.length) {
      if (row.mode === 'test') body.append(el('p', 'td-mc-lead', 'Then tick these off:'));
      const ul = el('div', 'td-mc-list'); ul.setAttribute('role', 'group'); ul.setAttribute('aria-label', "Today's sets");
      for (const it of checks) ul.append(tick(it, doneSet.has(it.id)));
      body.append(ul);
    }
    const tested = items.filter((i) => i.kind === 'test').every((i) => st.doc && st.doc.test && st.doc.test[i.id.replace(/^test_/, '')] !== undefined);
    const left = checks.filter((i) => !doneSet.has(i.id)).length;
    const line = el('p', 'td-mc-st'); line.setAttribute('role', 'status');
    if (!left && tested) { line.classList.add('is-done'); const k = Number(meta.done || 0) + 1; line.textContent = `Day ${row.n} done. ${k} day${k === 1 ? '' : 's'} kept so far.`; }
    else line.textContent = row.mode === 'test' && !tested ? 'All out on the test sets only.' : 'Stop 2 to 3 reps short. Space them out, no sweat.';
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
