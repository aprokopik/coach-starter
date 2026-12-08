// habits2.js: Habits to build with three levels (6.220.0 prototype, alpha habits_v2). the athlete, Dec 7, 2026: "I want 3 days,
// 3 weeks, 3 months. That's the core 3 levels for habit building ... making sure people get appropriate respect and kudos at
// various stages", "a coach recommended option for when you complete all 3 months of the habit, based off of goals and
// performance objectives and health", "a small badge library of habits". Earlier (Dec 6): "This is habbit builder not lift
// tracker" and "Humans unfortunately tend to need instant gratification".
// Dec 7: tiers Grey (3 days), Silver (3 weeks), Gold (3 months), Diamond (1 year or a levelled up habit); the Progress card stays one
// line a habit (coin, on track pill, next chance, road to the next tier) and opens its own page for the rest.
// Function first. Each habit on its page: its level coins,
// this week against its goal (a lift green the moment its set saves), the road to the next level, one note, a when, then
// cue; a kudos line for a level reached in the last 7 days; at 3 months the coach's pick (Level up, Graduate or Hold) with
// its reason and the next habit. Under the habits: the badge library, 3 per habit. Taps write store docs habit_choice/<id>,
// habit_cue/<id>, habit_pick/<id>, applied by the morning run (habits.py). Rows: habit_state, habit_badge, habit_owned,
// habit_meta (coach/tools/habits.py state).
(() => {
  const CX = window.CX;
  const A = () => CX.app;
  const MAX = 3;
  const local = { choice: {}, cue: {}, pick: {}, open: null, lib: false, seen: {} };
  try { local.seen = JSON.parse(localStorage.getItem('cx-hb-seen') || '{}'); } catch (e) { local.seen = {}; }
  async function put(col, id, doc) { try { const db = await CX.store(); await db.doc(col + '/' + id).set({ ...doc, saved_at: new Date().toISOString() }); return true; } catch (e) { return false; } }
  const meta = () => { const m = A().kind('habit_meta')[0]; const j = (x, d) => { try { return typeof x === 'string' ? JSON.parse(x) : x || d; } catch (e) { return d; } }; return m ? { pick: j(m.pick, null), levels: j(m.levels, []), cat: j(m.catalog, {}), kudos: j(m.kudos, {}) } : { levels: [], cat: {}, kudos: {} }; };
  const lvOf = (h) => String(h.levels || '').split(';').filter(Boolean).map((x) => { const [id, on] = x.split('|'); return { id, on }; });

  // this week's count, with lifts saved on the Lifts tab since the build (lifts.js CX.liftDaysLive)
  function thisWeek(h) {
    const { TODAY, monday, dayN } = A();
    const base = h.this_week === '' || h.this_week == null ? null : Number(h.this_week);
    if (h.id !== 'lift' || typeof CX.liftDaysLive !== 'function') return base;
    const ow = A().kind('outcome_week').find((x) => x.start === monday(TODAY));
    const days = new Set(String(ow ? ow.lifts_days || '' : '').split(';').filter(Boolean));
    for (const d of CX.liftDaysLive()) if (dayN(d) >= dayN(monday(TODAY)) && dayN(d) <= dayN(TODAY)) days.add(d);
    return Math.max(base || 0, days.size);
  }
  // Tiers (the athlete, Dec 7, 2026: "use our color tier, gray, silver, gold, diamond"; "Ideally, I'm not having to ask"; then "start
  // with a light gray or a darker gray for the 3 days and shift everything up. So diamond would be for some kind of next level
  // on the habit, or maybe if they've done it for a year"): none yet an empty outline, 3 days Grey, 3 weeks Silver, 3 months
  // Gold, 1 year Diamond (habits.json bonus level); a levelled up habit (stage 2+) says Level 2 in words; each tile wears one colour, its reached tier
  const TIER = ['none', 'grey', 'silver', 'gold', 'diamond'], TIER_W = ['None', 'Grey', 'Silver', 'Gold', 'Diamond'];
  const LV_T = { spark: 1, groove: 2, owned: 3, year: 4 }, LV_S = { spark: '3d', groove: '3w', owned: '3m', year: '1y' };
  function coin(t, label, cls) { const { el } = A(); const c = el('span', 'hb-coin t-' + t + (cls ? ' ' + cls : '')); c.append(el('b', null, label || '')); return c; }
  function badge(level, on, small) { return coin(on ? TIER[LV_T[level]] : 'none', LV_S[level] || '', (small ? 'is-sm' : '') + (on ? ' is-on' : '')); }
  // "Am I on track? What can I do better?" (the athlete, Dec 7, 2026): the week's status and the next planned chance
  function model(h, M) {
    const { TODAY, dayN, monday, fDow, P } = A();
    const lv = lvOf(h), reached = lv.filter((x) => x.on).length, nextL = lv.find((x) => !x.on);
    const tgt = h.unit === 'all' ? 1 : Number(h.target) || 0, n = thisWeek(h), run = Number(h.run) || 0;
    const metNow = h.unit === 'all' ? String(h.this_met) === '1' : n != null && n >= tgt;
    const sunday = dayN(monday(TODAY)) + 6, left = sunday - dayN(TODAY) + 1, todo = Math.max(0, tgt - (n || 0));
    const kindOf = { lift: (r) => r.type === 'strength', cardio: (r) => r.type && !['strength', 'rest', 'race'].includes(r.type), easy: (r) => r.intensity === 'easy', mobility: (r) => r.type === 'yoga' };
    const plan = (A().dayRows ? A().dayRows() : []).filter((r) => r.date && dayN(r.date) >= dayN(TODAY) && dayN(r.date) <= sunday && (kindOf[h.id] || (() => false))(r) && !['done', 'skipped'].includes(r.status));
    const nextP = plan[0] || null;
    let state, line;
    if (h.unit === 'all') {
      state = n === 0 ? 'behind' : metNow ? 'done' : 'ontrack';
      line = n === 0 ? 'One ran hard. Keep the rest easy; a miss once keeps your run.' : nextP ? `Next easy day ${nextP.date === TODAY ? 'today' : fDow(P(nextP.date))}: keep it under the HR cap.` : 'No easy days left this week.';
    } else if (metNow) { state = 'done'; line = `Done for the week${n > tgt ? `, ${n} of ${tgt}` : ''}. This week counts.`; }
    else {
      const chances = h.per === 'day' ? left : h.unit === 'h' ? left : Math.max(plan.length, 0);
      state = todo <= (h.unit === 'h' ? left : chances) ? (todo < left ? 'ontrack' : 'tight') : 'behind';
      const unit = h.unit === 'h' ? ' h' : h.unit === 'nights' ? (todo === 1 ? ' night' : ' nights') : (todo === 1 ? '' : '');
      line = `${todo}${unit} to go, ${left} day${left === 1 ? '' : 's'} left` + (nextP ? `. Next: ${nextP.date === TODAY ? 'today' : fDow(P(nextP.date))}, ${nextP.title}` : h.id === 'lift' ? '. No lift planned yet: add one on any free day.' : '');
    }
    // the road to the next tier: 3 days, then 3 weeks, then 3 months (a week that is already met counts now: instant credit)
    const to = nextL ? (M.levels.find((l) => l.id === nextL.id) || {}) : null;
    const have = run + (metNow && h.unit !== 'all' ? 1 : 0);
    const frac = !to ? 1 : to.days ? Math.min(1, h.unit === 'all' ? (metNow ? 2 : 1) / 3 : (n || 0) / Math.max(1, Math.min(to.days, tgt || to.days))) : Math.min(1, have / (to.weeks || 1));
    const left2 = !to ? 0 : to.days ? null : Math.max(0, (to.weeks || 0) - have);
    const dw = (r) => r.date === TODAY ? 'today' : fDow(P(r.date));
    const short = state === 'done' ? (h.unit === 'all' ? 'All easy so far' : 'Done for the week')
      : h.unit === 'all' ? (n === 0 ? 'One ran hard' : nextP ? `Keep ${dw(nextP) === 'today' ? 'today' : dw(nextP)} easy` : 'All easy so far')
      : `${todo}${h.unit === 'h' ? ' h' : ''} to go` + (nextP ? `, next ${dw(nextP)}` : `, ${left} day${left === 1 ? '' : 's'} left`);
    return { lv, reached, nextL, tgt, n, run, metNow, state, line, short, to, have, frac, left2, tier: TIER[reached], tierW: TIER_W[reached], nextT: TIER[Math.min(4, reached + 1)], nextW: TIER_W[Math.min(4, reached + 1)] };
  }
  const STATE_W = { done: 'Done this week', ontrack: 'On track', tight: 'Tight', behind: 'Behind' };

  // the Habits page (the athlete, Dec 7, 2026: "the detail page ... need aestetic work"): each habit a tile in one colour (its
  // reached tier) with the top edge bar
  function row(h, M) {
    // compact (the athlete, Dec 7, 2026, on taller tiles: "Too big per habit. Too much visual space."): three short lines a habit,
    // the coin, the tier road with what is next, this week; the note, cue and kudos words open on a tap
    const { el, TODAY, dayN, fDay, P } = A(); const m = model(h, M);
    const box = el('div', 'hb-d'); box.dataset.habit = h.id; box.dataset.tier = m.tier;
    const lv = m.lv, reached = lv.filter((x) => x.on), last = reached[reached.length - 1];
    const open = local.open === h.id;
    const edge = el('span', 'hb-edge'); edge.setAttribute('aria-hidden', 'true'); const ef = el('i'); ef.style.width = Math.round(m.frac * 100) + '%'; edge.append(ef); box.append(edge);
    const hd = el('button', 'hb-d-h'); hd.type = 'button'; hd.setAttribute('aria-expanded', String(open));
    const tx = el('span', 'hb-c-tx'); const nm = el('b', 'hb-c-n', h.name); if (Number(h.stage) > 1) nm.append(el('span', 'hb-c-st', 'Level ' + h.stage));
    tx.append(nm, el('span', 'hb-c-sub', h.title));
    hd.append(coin(m.tier, m.reached ? LV_S[m.lv[m.reached - 1].id] : '', 'hb-c-coin'), tx, el('span', 'hb-c-pill s-' + m.state, m.state === 'done' ? 'Done' : STATE_W[m.state]));
    hd.addEventListener('click', () => { local.open = open ? null : h.id; CX.renderPlanCard(); });
    box.append(hd);
    // the tier road on one line: small coins joined by a line, then what is next
    const rw = el('div', 'hb-d-road'); const road = el('div', 'hb-road4'); road.setAttribute('role', 'img');
    road.setAttribute('aria-label', lv.map((x, i) => `${TIER_W[i + 1]} at ${(M.levels[i] || {}).name}: ${x.on ? 'reached ' + fDay(P(x.on)) : 'not yet'}`).join('; '));
    lv.forEach((x, i) => {
      if (i) road.append(el('i', 'hb-r-line' + (x.on ? ' is-on' : '')));
      const st = el('span', 'hb-r-st' + (x.on ? ' is-on' : m.nextL && m.nextL.id === x.id ? ' is-next' : ''));
      const c = coin(x.on ? TIER[i + 1] : 'none', LV_S[x.id] || '', 'is-sm'); if (x.on) c.title = `${TIER_W[i + 1]}, ${fDay(P(x.on))}`; st.append(c); road.append(st);
    });
    rw.append(road, el('span', 'hb-d-next', !m.to ? '1 year steady' : m.to.days ? `${m.nextW} at 3 days` : `${m.nextW} in ${m.left2} wk`));
    box.append(rw);
    // this week on one line: the boxes, then where it stands and the next chance
    const wk = el('div', 'hb-week'); wk.setAttribute('role', 'img');
    const n = m.n, tgt = m.tgt;
    if (h.unit === 'all') wk.append(el('i', m.metNow ? 'on' : n === 0 ? 'miss' : null));
    else { const d = n || 0, cells = h.unit === 'h' ? Math.max(tgt, Math.ceil(d)) : Math.max(tgt, d); for (let k = 0; k < cells; k++) wk.append(el('i', k < Math.floor(d) ? 'on' : (k < d ? 'half' : null))); }
    wk.setAttribute('aria-label', 'This week: ' + m.short); wk.append(el('span', 'hb-wk-t', m.short)); box.append(wk);
    // a level reached in the last 7 days: one line of respect (the big pop-up carries the rest)
    if (last && dayN(last.on) >= dayN(TODAY) - 7 && !local.seen[h.id + last.id]) {
      const k = el('div', 'hb-kudos'); k.append(el('b', null, `${TIER_W[LV_T[last.id]]} reached ${fDay(P(last.on))}`));
      const x = el('button', 'hb-x', 'Nice'); x.type = 'button'; x.addEventListener('click', (e) => { e.stopPropagation(); local.seen[h.id + last.id] = 1; try { localStorage.setItem('cx-hb-seen', JSON.stringify(local.seen)); } catch (er) { /* private mode */ } CX.renderPlanCard(); });
      k.append(x); box.append(k);
    }
    // at 3 months: the coach's pick, from goals, performance and health (habits.py recommend); always shown, it asks for a tap
    if (h.rec) {
      const ch = local.choice[h.id], off = el('div', 'hb-offer');
      const lab = { levelup: `Level up to ${h.unit === 'h' ? h.next + ' h' : h.next}`, graduate: 'Graduate, keep it as is', hold: 'Hold here for now' };
      if (ch) off.append(el('p', null, ch === 'levelup' ? `Level up asked: ${h.next} from Monday. New level, new 3 days, 3 weeks, 3 months.` : ch === 'graduate' ? 'Graduated. It moves to Yours, and the slot opens.' : 'Holding here. The coach asks again in 4 weeks.'));
      else {
        off.append(el('p', 'hb-offer-h', 'Coach pick: ' + lab[h.rec]), el('p', 'hb-offer-why', h.rec_why));
        const acts = el('div', 'hb-acts');
        const mk = (id, primary) => { const b = el('button', 'ck-btn ck-btn--sm' + (primary ? '' : ' ck-btn--secondary'), lab[id]); b.type = 'button'; b.addEventListener('click', async (e) => { e.stopPropagation(); local.choice[h.id] = id; await put('habit_choice', h.id, { id: h.id, choice: id, coach: h.rec, from: h.target, to: id === 'levelup' ? h.next : h.target }); CX.renderPlanCard(); }); return b; };
        acts.append(mk(h.rec, true));
        for (const id of ['levelup', 'graduate', 'hold']) if (id !== h.rec && !(id === 'levelup' && h.next == null)) acts.append(mk(id, false));
        off.append(acts);
      }
      box.append(off);
    }
    if (!open) return box;
    // opened: the full line, one note, the cue, the dates each tier was reached
    const more = el('div', 'hb-d-more');
    more.append(el('p', 'hb-d-line', m.line));
    const note = h.last === 'missed once' && !m.metNow ? 'Missed once last week. Your run holds if this week counts.'
      : h.last === 'restart' && !m.metNow ? 'New run. Your badges stay; the weeks count from here.' : '';
    if (note) more.append(el('p', 'hb-d-note', note));
    if (reached.length) more.append(el('p', 'hb-d-note', reached.map((x) => `${TIER_W[LV_T[x.id]]} ${fDay(P(x.on))}`).join(' · ') + (m.to && !m.to.days ? ` · week ${Math.min(m.have, m.to.weeks)} of ${m.to.weeks}` : '')));
    const cue = local.cue[h.id] != null ? local.cue[h.id] : h.cue;
    if (cue) more.append(el('p', 'hb-cue', 'When, then: ' + cue));
    else {
      const b = el('button', 'hb-chipbtn', '+ When, then cue'); b.type = 'button';
      b.addEventListener('click', (e) => {
        e.stopPropagation(); const f = el('div', 'hb-cuef'); const inp = el('input', 'ck-input'); inp.placeholder = 'After work Tue and Sat, I lift'; inp.maxLength = 60;
        const s = el('button', 'ck-btn ck-btn--sm', 'Save'); s.type = 'button';
        s.addEventListener('click', async () => { const t = inp.value.trim(); if (!t) return; local.cue[h.id] = t; await put('habit_cue', h.id, { id: h.id, cue: t }); CX.renderPlanCard(); });
        f.append(inp, s); b.replaceWith(f); inp.focus();
      });
      more.append(b);
    }
    box.append(more);
    return box;
  }

  // an open slot: the coach's pick first (habit_meta pick, habits.py: the first of the coach's ranked list not on and not
  // yours; the athlete, Dec 7, 2026: "for add habit id like to see a coach reccomendation"), the rest one tap away
  function slotTile(M, used, free) {
    const { el } = A(); const box = el('div', 'hb-d hb-slot'); box.dataset.tier = 'none';
    const picked = Object.keys(local.pick);
    const add = async (id) => { local.pick[id] = 1; await put('habit_pick', id, { id }); CX.renderPlanCard(); };
    const pk = !picked.length && M.pick && M.pick.id && !used.has(M.pick.id) ? M.pick : null, pc = pk ? M.cat[pk.id] || {} : null;
    // one line: the open slot with the coach's pick and its Start button; the reason under it, short
    const hd = el('div', 'hb-d-h'); const tx = el('span', 'hb-c-tx');
    tx.append(el('b', 'hb-c-n', picked.length ? 'Starting Monday' : pk ? pc.name || pk.id : 'Open slot'),
      el('span', 'hb-c-sub', picked.length ? picked.map((id) => (M.cat[id] || {}).name || id).join(', ') : pk ? 'Coach pick' : `${free} of ${MAX} free`));
    hd.append(coin('none', '+', 'hb-c-coin'), tx);
    if (pk) { const b = el('button', 'ck-btn ck-btn--primary ck-btn--sm hb-start', 'Start'); b.type = 'button'; b.addEventListener('click', () => add(pk.id)); hd.append(b); }
    box.append(hd);
    if (picked.length) return box;
    if (pk) box.append(el('p', 'hb-d-note', pk.why));
    const others = Object.entries(M.cat).filter(([k]) => !used.has(k) && (!pk || k !== pk.id));
    if (others.length) {
      const t = el('button', 'hb-chipbtn', local.slotOpen ? 'Hide the others' : `Other habits (${others.length})`); t.type = 'button';
      t.addEventListener('click', () => { local.slotOpen = !local.slotOpen; CX.renderPlanCard(); }); box.append(t);
      if (local.slotOpen) {
        const list = el('div', 'hb-acts');
        for (const [id, c] of others) { const b = el('button', 'ck-btn ck-btn--secondary ck-btn--sm', c.title.replace('{n}', c.default)); b.type = 'button'; b.addEventListener('click', () => add(id)); list.append(b); }
        box.append(list);
      }
    }
    return box;
  }

  function library(M, hs, owned) { // the small badge library: one row per habit, a coin per level when earned
    const { el, kind, fDay, P } = A();
    // only habits you started (the athlete, Dec 7, 2026: "only ones I start"), never the whole catalog
    const earned = kind('habit_badge'), ids = [...new Set([...hs.map((h) => h.id), ...owned.map((o) => o.id), ...earned.map((x) => x.habit)])];
    const wrap = el('div', 'hb-lib');
    const hd = el('div', 'hb-sec-h'); hd.append(el('b', null, 'Badges'), el('span', null, `${earned.length} of ${ids.length * M.levels.length}`)); wrap.append(hd);
    const g = el('div', 'hb-lib-g');
    for (const id of ids) {
      const r = el('div', 'hb-lib-r'); r.append(el('span', 'hb-lib-n', (M.cat[id] || {}).name || id));
      for (const L of M.levels) { const e = earned.find((x) => x.habit === id && x.level === L.id); const c = el('span', 'hb-lib-c'); c.append(badge(L.id, !!e, true), el('small', null, e ? fDay(P(e.on)) : L.name)); r.append(c); }
      g.append(r);
    }
    wrap.append(g); return wrap;
  }

  // the Progress card: one line per habit, minimal (the athlete, Dec 7, 2026: "don't want this becoming a very large card in itself
  // ... if it needs to open up for more details, it can open up to its own tab"). Coin = tier reached, then the habit and
  // where the week stands, then the pill that answers "am I on track?", then the road to the next tier.
  function cRow(h, M) {
    const { el, TODAY, dayN } = A(); const m = model(h, M);
    const last = m.lv.filter((x) => x.on).slice(-1)[0];
    const fresh = last && dayN(last.on) >= dayN(TODAY) - 7 && !local.seen[h.id + last.id];
    const r = el('button', 'hb-c'); r.type = 'button'; r.dataset.habit = h.id; r.dataset.state = m.state; r.dataset.tier = m.tier;
    r.style.setProperty('--p', String(Math.round(m.frac * 100)));
    const c = coin(m.tier, m.reached ? LV_S[m.lv[m.reached - 1].id] : '', 'hb-c-coin' + (fresh ? ' is-new' : ''));
    const tx = el('span', 'hb-c-tx'); const nm = el('b', 'hb-c-n', h.name || h.title); if (Number(h.stage) > 1) nm.append(el('span', 'hb-c-st', 'Level ' + h.stage)); tx.append(nm); // a levelled up habit says so in words; the tile keeps one colour
    const L = fresh ? M.levels.find((l) => l.id === last.id) || {} : null;
    tx.append(el('span', 'hb-c-sub', fresh ? `${m.tierW} reached` : m.short));
    const pill = el('span', 'hb-c-pill s-' + m.state, m.state === 'done' ? 'Done' : STATE_W[m.state]);
    const road = el('span', 'hb-c-road', !m.to ? '1 year steady' : m.to.days ? `${m.nextW} at 3 days` : `${m.nextW} in ${m.left2} week${m.left2 === 1 ? '' : 's'}`);
    // the bar is the tile's own top edge, full width left to right, like the Fitness tiles' framed level bar (theme.css
    // c4-levelbar; the athlete, Dec 7, 2026: "how the bar is integrated with the framing or goes from full left to right"):
    // it fills in the next tier's colour toward that tier
    const bar = el('span', 'hb-edge'); bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', !m.to ? 'All three levels reached' : `${m.nextW} level ${Math.round(m.frac * 100)}% of the way`);
    const f = el('i'); f.style.width = Math.round(m.frac * 100) + '%'; bar.append(f);
    r.append(c, tx, pill, bar, road);
    r.setAttribute('aria-label', `${h.name || h.title}: ${m.reached ? m.tierW + ' level' : 'no level yet'}${Number(h.stage) > 1 ? ', stage ' + h.stage : ''}, ${STATE_W[m.state]}, ${m.short}`);
    r.addEventListener('click', () => openFull(true));
    return r;
  }
  function openFull(v) { local.full = v; if (CX.t3 && CX.t3.habits) CX.t3.habits(v); else CX.renderPlanCard(); window.scrollTo(0, 0); }
  CX.habits = { full: () => !!local.full, close: () => openFull(false), reset: () => { local.full = false; } };


  // habit level ups on the Fitness level up screen (app.js levelUps/renderKudos; the athlete, Dec 7, 2026: "need big cudos and maybe
  // the same pop up for habit levels achived as fitness levels"): a level reached in the last 7 days, the habit's highest one,
  // in its tier colours with confetti; Thanks, coach files it as seen on every device (the shared cx-lvseen list)
  const SH = (L) => String(L.name).replace(/ (days?|weeks?|months?|years?)$/, (x, w) => w[0]);
  CX.habitUps = function () {
    const a = A(); if (!a || !a.alpha('habits_v2')) return [];
    const M = meta(), HI = { lift: 'strength', sleep_reg: 'sleep', cardio: 'bike', easy: 'run' }, out = [];
    for (const h of a.kind('habit_state')) {
      const lv = lvOf(h); let k = -1; lv.forEach((x, i) => { if (x.on && a.dayN(x.on) > a.dayN(a.TODAY) - 7) k = i; });
      const L = M.levels[k]; if (k < 0 || !L) continue;
      const kud = String(M.kudos[L.id] || '').replace('{who}', (M.cat[h.id] || {}).who || 'it is yours'), nx = M.levels[k + 1];
      out.push({ id: `habit-${h.id}|${L.id}|${lv[k].on}`, key: `habit-${h.id}`, label: h.name || h.title, habit: TIER[k + 1], date: lv[k].on, goal: null,
        num: SH(L), head: `${TIER_W[k + 1]} habit, ${L.name}!`, icon: HI[h.id] || 'streak', mean: h.title, area: 'Habits',
        why: () => { const p = a.el('p', 'td-lvx-why'); p.append(kud, ...(nx ? [' Next: ', a.el('b', null, `${TIER_W[k + 2]} at ${nx.name}`), '.'] : [])); return p; },
        path: () => { // the four tiers: 3 days Grey, 3 weeks Silver, 3 months Gold, 1 year Diamond
          const ol = a.el('ol', 'td-lvp td-lvp--habit'); ol.setAttribute('aria-label', M.levels.map((x, i) => `${x.name}, ${TIER_W[i + 1]}, ${i < k ? 'reached' : i === k ? 'new' : 'next'}`).join('; '));
          M.levels.forEach((x, i) => { const li = a.el('li', 'td-lvp-n is-' + (i < k ? 'done' : i === k ? 'new' : 'lock')); li.setAttribute('aria-hidden', 'true'); li.append(a.el('span', 'td-lvp-d', SH(x)), a.el('span', 'td-lvp-l', TIER_W[i + 1])); if (i) ol.append(a.el('li', 'td-lvp-bar' + (i <= k ? ' is-done' : ''))); ol.append(li); });
          return ol;
        } });
    }
    return out;
  };

  CX.renderHabits2 = function () {
    const { $, el, kind } = A();
    const card = $('t-adh'), body = $('t-adh-body');
    const hs = kind('habit_state').slice().sort((a, b) => Number(a.order) - Number(b.order)), owned = kind('habit_owned');
    if (!hs.length && !owned.length) return false;
    const M = meta();
    body.replaceChildren(); card.hidden = false; card.classList.add('hb-card'); card.classList.toggle('hb-full', !!local.full);
    const live = hs.filter((h) => local.choice[h.id] !== 'graduate');
    if (!local.full) { // the Progress card: three lines and a way in
      $('t-adh-h').textContent = 'Habits';
      // one row of three small tiles, like the Health card's row (the athlete, Dec 7, 2026: "how should the progress page look now?");
      // an open slot is a dashed tile with the coach's pick
      const list = el('div', 'hb-clist hb-row3'); for (const h of live) list.append(cRow(h, M));
      const earned = kind('habit_badge').length, free = MAX - live.length;
      const used = new Set([...live.map((h) => h.id), ...owned.map((o) => o.id)]);
      const pk = M.pick && M.pick.id && !used.has(M.pick.id) ? M.pick : null; const picked = Object.keys(local.pick);
      for (let i = 0; i < free; i++) {
        const o = el('button', 'hb-c hb-open'); o.type = 'button'; o.dataset.tier = 'none';
        const nm = i === 0 && picked.length ? (M.cat[picked[0]] || {}).name || picked[0] : i === 0 && pk ? (M.cat[pk.id] || {}).name || pk.id : 'Open slot';
        const tx = el('span', 'hb-c-tx'); tx.append(el('b', 'hb-c-n', nm));
        o.append(coin('none', '+', 'hb-c-coin'), tx, el('span', 'hb-c-pill', i === 0 && picked.length ? 'Monday' : i === 0 && pk ? 'Coach pick' : 'Add'));
        o.addEventListener('click', () => openFull(true)); list.append(o);
      }
      body.append(list);
      const more = el('button', 'hb-more'); more.type = 'button';
      more.append(el('span', null, `Levels, badges${live.some((h) => h.rec) ? ', coach pick' : ''}`), el('span', 'hb-more-n', `${earned} badge${earned === 1 ? '' : 's'}`));
      more.addEventListener('click', () => openFull(true)); body.append(more);
      return true;
    }
    $('t-adh-h').textContent = 'Habits to build';
    const list = el('div', 'hb-dlist'); for (const h of live) list.append(row(h, M));
    const free = MAX - live.length;
    if (free > 0) list.append(slotTile(M, new Set([...live.map((h) => h.id), ...owned.map((o) => o.id)]), free));
    body.append(list);
    if (owned.length) { const sh = el('div', 'hb-owned'); sh.append(el('span', 'hb-slot-h', 'Yours: ')); for (const o of owned) sh.append(el('span', 'hb-chip', o.name)); body.append(sh); }
    body.append(library(M, hs, owned));
    return true;
  };
})();
