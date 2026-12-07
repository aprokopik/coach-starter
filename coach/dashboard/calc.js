// 6.77.5 dataset memo (the athlete, Nov 15, 2026: 4 s to load, Week "done today" blank for 3 s, Fitness tile 1.5 s, its buttons 3 s).
// His phone's open record: 1,054 dash.data calls took 38 s of main thread work, and one stall held the page 13.5 s. The live
// runtime runs a calc again (and hands back a fresh read-only copy) on every dash.data call; the harness mock cached them, so
// tests never saw it. Each dataset is now read once per data change: the memo clears when new data arrives (onData, registered
// here before every page handler but openlog.js's).
// 6.216.2 (the athlete, Dec 6, 2026: "Do it", after his open records showed about 300 dataset reads per open, 75% of the draw,
// and 506 reads in a 12 s open): a loading or missing answer is kept too, until the next onData. The harness counted 127
// of 146 coach reads in one open as repeat reads while coach was still loading (Today's rowsOk); the status only changes
// with new data, and new data always comes with onData, which clears the memo.
// 6.222.1 (the athlete, Dec 7, 2026: "build it", after his open records showed the calcs rerunning on every draw: week_view 0.2 to
// 0.5 s, fitness up to 0.6 s, the night calcs 0.25 to 0.4 s, all again on the second draw when only activities arrived):
// new data now clears only what it can change. Each onData reads the three files once (they go into the memo) and
// compares their marks (sig, below) with the last draw, with the day; a calc keeps its answer while none of its inputs, followed through
// other calcs, changed. A dataset that is neither a file nor a calc is read again on every draw, as before.
(() => {
  try {
    const raw = dash.data.bind(dash), def = dash.calc.bind(dash), FILES = ['coach', 'recovery', 'activities'];
    const ins = new Map(); let memo = new Map(), last = new Map(), day = '';
    dash.calc = (id, d) => { ins.set(id, (d && d.inputs) || []); return def(id, d); };
    // a file's mark: its status, row count, first two rows (coach.json's build row, with built_at_utc, comes first after
    // words.js drops the words row) and last five (each Garmin pull appends days and activities and stamps the newest day
    // with last_changed_utc). Reading the whole file into text cost 30 ms a draw in the harness, about as much as it saves.
    const sig = (r) => { if (!r) return ''; const d = Array.isArray(r.data) ? r.data : [];
      return [r.status, d.length, JSON.stringify(d.slice(0, 2)), JSON.stringify(d.slice(-5))].join('|'); };
    dash.onData(() => {
      const now = new Map(), was = memo, today = new Date().toDateString(), moved = new Set(); memo = new Map();
      for (const id of FILES) { const r = raw(id); if (r) memo.set(id, r); now.set(id, sig(r)); if (now.get(id) !== last.get(id)) moved.add(id); }
      const fresh = day === today; last = now; day = today;
      const dirty = (id, seen = new Set()) => { if (FILES.includes(id)) return moved.has(id); if (!ins.has(id) || seen.has(id)) return true;
        seen.add(id); return ins.get(id).some((i) => dirty(i, new Set(seen))); };
      if (fresh) for (const [id, r] of was) if (ins.has(id) && !dirty(id)) memo.set(id, r);
    });
    dash.data = (id) => { if (memo.has(id)) return memo.get(id); const r = raw(id); if (r) memo.set(id, r); return r; };
  } catch (e) { /* the runtime's dash object is fixed: reads stay direct */ }
})();
// calc.js: shared helpers (window.CX) and the dash.calc definitions every page reads. Loaded first.
(() => {
  // Shared helpers and the calculations every page reads.
  const N = (v) => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? null : Number(v);
  const dayN = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
  const isoN = (n) => new Date(Math.round(n) * 86400000).toISOString().slice(0, 10);
  const monday = (s) => { const n = dayN(s); return isoN(n - ((new Date(n * 86400000).getUTCDay() + 6) % 7)); };
  // Shared number formatting (Phase 5, Nov 4, 2026): round half up, decimal-safe. toFixed and d3.format round the binary
  // value, so a stored 10.95 (10.9499... in binary) showed as 10.9; the 15-digit pass drops that noise first, then ties go
  // away from zero (10.95 -> 11.0, -2.25 -> -2.3). round gives a number, fixed a string like toFixed, fmt a d3 formatter
  // ('.1f', ',.0f') that rounds this way first. Every shown figure goes through these, never a bare toFixed.
  const round = (x, k = 0) => { x = Number(x); if (!isFinite(x)) return x; const f = 10 ** k; return Math.sign(x) * Math.round(Number((Math.abs(x) * f).toPrecision(15))) / f; };
  const fixed = (x, k = 0) => { const v = Number(x); if (!isFinite(v)) return v.toFixed(k); const r = round(v, k); return (v < 0 && r === 0 ? '-' : '') + r.toFixed(k); };
  const fmt = (spec) => { const f = d3.format(spec), m = /\.(\d+)f$/.exec(spec); return m ? (v) => f(round(v, Number(m[1]))) : f; };
  // Units (Nov 16, 2026): coach.json comes in the person's units (units.py); U converts only what the page computes from
  // the Garmin files. A metric coach.json has a {kind: 'units', system: 'metric'} row. Calcs pass their coach input (see).
  const U = (() => {
    let seen = null, m = false;
    const see = (rows) => { if (Array.isArray(rows) && rows !== seen) { seen = rows; m = rows.some((r) => r && r.kind === 'units' && r.system === 'metric'); } return m; };
    const on = () => { try { const d = dash.data('coach'); if (d && d.status === 'ok') see(d.data); } catch (e) { /* not loaded */ } return m; };
    const c = (f) => (x) => (x == null || !on() ? x : f(x)), l = (a, b) => () => (on() ? b : a);
    return { see, metric: on, dist: c((x) => x * 1.609344), distU: l('mi', 'km'), pace: c((x) => x / 1.609344), paceU: l('/mi', '/km'),
      elev: c((x) => x * 0.3048), elevU: l('ft', 'm'), wt: c((x) => x * 0.45359237), wtU: l('lb', 'kg'), speed: c((x) => x * 1.609344),
      speedU: l('mph', 'km/h'), swimU: l('/100 yd', '/100 m'), yd: c((x) => x * 0.9144), ydU: l('yd', 'm') };
  })();
  // a night is in once its sleep syncs; before that the day's row holds only the evening before (the athlete, Nov 20, 2026)
  const lastNight = (rows) => (rows.filter((r) => r.sleep_h !== '' && r.sleep_h != null).pop() || rows[rows.length - 1]).date;
  // 6.179.1 (the athlete, Nov 29, 2026: VO2max reached Top third Nov 28, no level up): a level counts from the reading that began the
  // current stay in it; a stay that began within 90 days of the last reading in it is the same stay (the athlete's card, Nov 29);
  // a level held before that comes back as `back` ("Back to Top third", the athlete: "treat them more like back to"); a first
  // reading is a start. app.js levelUps uses it; markers.py _entered is the twin. Here because app.js is at its cap.
  const levelEntered = (rows, e, beyond) => {
    if (!rows.length || !beyond(rows[rows.length - 1].value, e)) return null;
    let j = rows.length - 1; while (j >= 0 && beyond(rows[j].value, e)) j -= 1; if (j < 0) return null;
    const first = rows[j + 1]; const since = dayN(first.date) - 90; const held = rows.slice(0, j + 1).filter((r) => beyond(r.value, e));
    return held.some((r) => dayN(r.date) >= since) ? null : { ...first, back: held.length > 0 };
  };
  window.CX = Object.assign(window.CX || {}, { N, dayN, isoN, monday, round, fixed, fmt, U, levelEntered });
  // the fitness tiles' line words (6.171.0): Run pace at the anchor is the median of 42 days, bike power the 28-day mean
  window.CX.AV = { run: 'Middle of 6 weeks', bike: '28-day average', win: '6 weeks', rule: 'calc.js fitness: run avg28, median of 42 days, 3+ runs' };

  dash.calc('night', {
    title: 'Last night vs your normal',
    description: 'The latest night of each recovery metric against the mean and SD of the 28 days before it; stress is the day before. A band needs 14 nights.',
    inputs: ['recovery'],
    fn: (recovery) => {
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const round = (x, k) => (x === null ? null : Math.round(x * 10 ** k) / 10 ** k);
      const rows = recovery.filter((r) => r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
      if (!rows.length) return [];
      const lastDay = day(lastNight(rows));
      const defs = [
        ['sleep_h', 'Sleep', 'h', 1, 1, 0], ['sleep_score', 'Sleep score', '', 0, 1, 0], ['hrv_overnight_ms', 'HRV', 'ms', 0, 1, 0],
        ['resting_hr', 'Resting HR', 'bpm', 0, -1, 0], ['body_battery_high', 'Body Battery', '', 0, 1, 0],
        ['body_battery_charged', 'Recharge', '', 0, 1, 0], ['stress_avg', 'Stress, day before', '', 0, -1, 1],
      ];
      return defs.map(([metric, label, unit, digits, better, lag]) => {
        const target = lastDay - lag;
        const cur = rows.find((r) => day(r.date) === target);
        const value = cur ? val(cur[metric]) : null;
        const base = rows.filter((r) => day(r.date) < target && day(r.date) >= target - 28).map((r) => val(r[metric])).filter((v) => v !== null);
        const n = base.length;
        const mean = n ? base.reduce((s, v) => s + v, 0) / n : null;
        const sd = n > 1 ? Math.sqrt(base.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) : null;
        return { metric, label, unit, better, date: new Date(target * 86400000).toISOString().slice(0, 10), value: round(value, digits),
          mean: round(mean, 1), sd: round(sd, 2), n, z: value !== null && sd && n >= 14 ? round((value - mean) / sd, 1) : null };
      });
    },
  });

  // Last night in one number (Phase 6, the athlete Nov 5, 2026, option A): the mean of last night's SD distances (z, as the tiles
  // show them) for sleep hours, sleep score, HRV and resting HR, each signed by its `better` so higher is better for all four
  // (resting HR flips). A metric without a band (z null: fewer than 14 nights, or not synced) is left out; `used` says how
  // many counted. Computed once here; the Today gauge only reads it.
  // raw watch values only while alpha readiness_score is on (the athlete, Nov 21, 2026: "remove the Garmin black box scores"):
  // the sleep score leaves the last night number and the 7 nights
  const rawOnly = (coach) => Array.isArray(coach) && coach.some((r) => r && r.kind === 'alpha' && r.id === 'readiness_score');
  dash.calc('night_gauge', {
    title: 'Last night in one number',
    description: "Mean of last night's SD distances from the 28-day normal for sleep hours, sleep score, HRV and resting HR, resting HR sign flipped so higher is better; metrics without a band (under 14 nights) are left out.",
    inputs: ['night', 'coach'],
    fn: (night, coach) => {
      const keys = rawOnly(coach) ? ['sleep_h', 'hrv_overnight_ms', 'resting_hr'] : ['sleep_h', 'sleep_score', 'hrv_overnight_ms', 'resting_hr'];
      const rows = keys.map((k) => night.find((r) => r.metric === k)).filter(Boolean);
      if (!rows.length) return [];
      const zs = rows.filter((r) => N(r.z) !== null && N(r.value) !== null).map((r) => N(r.z) * (N(r.better) < 0 ? -1 : 1));
      const mean = zs.length ? round(zs.reduce((a, b) => a + b, 0) / zs.length, 1) : null;
      return [{ key: 'last_night', date: rows[0].date, value: mean === 0 ? 0 : mean, used: zs.length, of: keys.length, metrics: keys.join(';'), lo: -2, hi: 2 }];
    },
  });

  dash.calc('weight_trend', {
    title: 'Weight with rolling averages',
    description: 'Each weigh-in in lb with the mean of all weigh-ins in the trailing 4 and 7 calendar days (that day included).',
    inputs: ['recovery', 'coach'],
    fn: (recovery, coach) => {
      CX.U.see(coach);
      const rows = recovery.filter((r) => r.weight_lb !== '' && r.weight_lb != null && !isNaN(Number(r.weight_lb))).sort((a, b) => (a.date < b.date ? -1 : 1));
      const day = (d) => Date.parse(d + 'T00:00:00Z') / 86400000;
      const avg = (i, days) => {
        const end = day(rows[i].date);
        const win = rows.slice(0, i + 1).filter((x) => end - day(x.date) < days).map((x) => Number(x.weight_lb));
        return Math.round(win.reduce((s, v) => s + v, 0) / win.length * 10) / 10;
      };
      const w = (x) => (CX.U.metric() ? Math.round(CX.U.wt(x) * 10) / 10 : x);
      return rows.map((r, i) => ({ date: r.date, weight_lb: w(Number(r.weight_lb)), avg4: w(avg(i, 4)), avg7: w(avg(i, 7)) }));
    },
  });

  dash.calc('weekly', {
    title: 'Training per week',
    description: 'Mon–Sun weeks: Garmin hours by discipline (walks and sauna left out), plus strength and not-yet-synced sessions logged on the dashboard, and from rated sessions the effort load (RPE × minutes) and the effort mix: minutes rated easy (Very easy, Easy), steady (Steady) and hard (Hard, Very hard).',
    inputs: ['activities', 'coach'],
    fn: (activities, coach) => {
      CX.U.see(coach);
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const iso = (n) => new Date(Math.round(n) * 86400000).toISOString().slice(0, 10);
      const mon = (s) => { const n = day(s); return iso(n - ((new Date(n * 86400000).getUTCDay() + 6) % 7)); };
      const disc = (t, nm) => { t = String(t || '').toLowerCase(); if (/sauna/i.test(String(nm || ''))) return 'sauna'; if (/swim/.test(t)) return 'swim'; if (/(cycl|ride|bik|zwift)/.test(t)) return 'bike'; if (/run/.test(t)) return 'run'; if (/strength/.test(t)) return 'strength'; if (/hik/.test(t)) return 'hike'; if (/walk/.test(t)) return 'walk'; return 'other'; };
      const out = {};
      const wk = (w) => (out[w] = out[w] || { week: w, bike: 0, run: 0, swim: 0, strength: 0, hike: 0, other: 0, total: 0, sessions: 0, load: 0, rated: 0, easy_min: 0, steady_min: 0, hard_min: 0 });
      const seen = new Set();
      for (const a of activities) {
        const d = String(a.local_start || '').slice(0, 10); const k = disc(a.type, a.name);
        if (!d || k === 'walk' || k === 'sauna') continue;
        const h = (val(a.duration_min) || 0) / 60; const w = wk(mon(d));
        w[k] += h; w.total += h; w.sessions += 1; seen.add(d + '|' + k);
      }
      for (const f of coach.filter((r) => r.kind === 'feel_session')) {
        const w = wk(mon(f.date));
        if (String(f.activity_id).startsWith('manual-') && !['walk', 'other'].includes(f.discipline) && !seen.has(f.date + '|' + f.discipline)) {
          const h = (val(f.minutes) || 0) / 60; w[f.discipline in w ? f.discipline : 'other'] += h; w.total += h; w.sessions += 1;
        }
        if (val(f.srpe_load) !== null) { w.load += val(f.srpe_load); w.rated += 1; }
        // effort mix (the athlete, Nov 15, 2026, picked "Easy, steady, hard minutes"): the answer words, never a hidden number.
        // Words store as 2 3 4 6 8; older 1 to 10 answers fall in the same three groups (up to 3 easy, 4 and 5 steady, 6 up hard)
        { const e = val(f.rpe), m = val(f.minutes); if (e !== null && m) w[e <= 3 ? 'easy_min' : e < 6 ? 'steady_min' : 'hard_min'] += m; }
      }
      const weeks = Object.keys(out).sort();
      if (!weeks.length) return [];
      for (let n = day(weeks[0]); n <= day(weeks[weeks.length - 1]); n += 7) wk(iso(n));
      const r2 = (x) => Math.round(x * 100) / 100;
      return Object.values(out).sort((a, b) => (a.week < b.week ? -1 : 1)).map((w) => ({ ...w, bike: r2(w.bike), run: r2(w.run), swim: r2(w.swim), strength: r2(w.strength), hike: r2(w.hike), other: r2(w.other), total: r2(w.total), load: Math.round(w.load), easy_min: Math.round(w.easy_min), steady_min: Math.round(w.steady_min), hard_min: Math.round(w.hard_min) }));
    },
  });

  dash.calc('week_view', {
    title: 'Week plan vs done',
    description: 'Each planned session matched to the Garmin activity, or the session logged on the dashboard, of the same discipline that day (or its fallback discipline); other sessions are listed as unplanned.',
    inputs: ['coach', 'activities'],
    fn: (coach, activities) => {
      CX.U.see(coach);
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const iso = (n) => new Date(Math.round(n) * 86400000).toISOString().slice(0, 10);
      const mon = (s) => { const n = day(s); return iso(n - ((new Date(n * 86400000).getUTCDay() + 6) % 7)); };
      const disc = (t, nm) => { t = String(t || '').toLowerCase(); if (/sauna/i.test(String(nm || ''))) return 'sauna'; if (/swim/.test(t)) return 'swim'; if (/(cycl|ride|bik|zwift)/.test(t)) return 'bike'; if (/run/.test(t)) return 'run'; if (/strength/.test(t)) return 'strength'; if (/hik/.test(t)) return 'hike'; if (/walk/.test(t)) return 'walk'; return 'other'; };
      const word = { bike: 'Ride', run: 'Run', swim: 'Swim', strength: 'Strength', hike: 'Hike', walk: 'Walk', other: 'Session' };
      const plans = coach.filter((r) => r.kind === 'day');
      const anc = coach.find((r) => r.kind === 'hr_anchor') || {}; // the athlete's own easy limits (hr_anchor.py)
      const feel = coach.filter((r) => r.kind === 'feel_session');
      const rated = {}; for (const f of feel) if (f.activity_id) rated[String(f.activity_id)] = f;
      const sessions = [];
      for (const a of activities) {
        const k = disc(a.type, a.name); const d = String(a.local_start || '').slice(0, 10);
        if (!d || k === 'sauna') continue;
        sessions.push({ id: String(a.activity_id), date: d, disc: k, min: val(a.duration_min), hr: val(a.avg_hr), mi: val(a.distance_mi), ft: val(a.ascent_ft), start: String(a.local_start) });
      }
      for (const f of feel) {
        if (!String(f.activity_id).startsWith('manual-')) continue;
        if (sessions.some((s) => s.date === f.date && s.disc === f.discipline && !s.manual)) continue;
        sessions.push({ id: String(f.activity_id), date: f.date, disc: f.discipline, min: val(f.minutes), hr: null, manual: true, start: f.date + ' 23:59' });
      }
      const text = (ss) => ss.map((s) => [word[s.disc] || 'Session', s.min !== null ? Math.round(s.min) + ' min' : null, s.mi ? fixed(U.dist(s.mi), 1) + ' ' + U.distU() : null, s.hr ? 'HR ' + Math.round(s.hr) : null, s.manual ? 'logged' : null].filter(Boolean).join(' · ')).join(' + ');
      const out = [];
      const dates = [...new Set([...plans.map((p) => p.date), ...sessions.map((s) => s.date)])].sort();
      for (const d of dates) {
        const ps = plans.filter((p) => p.date === d).sort((a, b) => (a.order || 0) - (b.order || 0));
        const ss = sessions.filter((s) => s.date === d).sort((a, b) => (a.start < b.start ? -1 : 1));
        const used = new Set(); const rows = [];
        for (const p of ps) {
          const r = { week: mon(d), date: d, kind: 'plan', order: p.order || 0, pillar: val(p.pillar), type: p.type, title: p.title, minutes: val(p.minutes), upper_minutes: val(p.upper_minutes), fallback_minutes: val(p.fallback_minutes), alt_type: p.alt_type || '', intensity: p.intensity || '', key: p.key === true || p.key === 'true', why: p.why || '', detail: p.detail || '', status: 'none', done_disc: '', done_minutes: null, done_text: '', done_ids: '', rpe: null, vs_plan: '', pain: null, flags: '' };
          if (p.type === 'rest') r.status = 'rest';
          else if (p.type === 'test' && !(p.alt_type && ss.some((s) => !used.has(s.id) && s.disc === p.alt_type))) r.status = 'gate'; // a test is done by a ride or run of its alt_type that day (6.159.4)
          else {
            const want = p.type === 'race' ? 'run' : p.type === 'test' ? p.alt_type : p.type;
            let m = ss.filter((s) => !used.has(s.id) && s.disc === want); let how = 'done';
            if (!m.length && p.alt_type) { m = ss.filter((s) => !used.has(s.id) && s.disc === p.alt_type); how = 'fallback'; }
            if (m.length) { m.forEach((s) => used.add(s.id)); r.status = how; r.matched = m; }
          }
          rows.push(r);
        }
        for (const r of rows) {
          if (r.status !== 'none' || ['rest', 'test', 'walk'].includes(r.type)) continue;
          const s = ss.find((x) => !used.has(x.id) && x.disc !== 'walk');
          if (s) { used.add(s.id); r.status = 'swapped'; r.matched = [s]; }
        }
        // A key rest day (the athlete, Nov 3, 2026) is broken by any training that day; walking is allowed
        for (const r of rows) if (r.type === 'rest' && r.key && ss.some((x) => x.disc !== 'walk')) r.status = 'rest_broken';
        for (const s of ss) if (!used.has(s.id) && s.disc !== 'walk') rows.push({ week: mon(d), date: d, kind: 'extra', order: 99, type: s.disc, title: '', minutes: null, upper_minutes: null, fallback_minutes: null, alt_type: '', intensity: '', key: false, detail: '', status: 'extra', pillar: null, done_disc: s.disc, matched: [s], done_minutes: null, done_text: '', done_ids: '', rpe: null, vs_plan: '', pain: null, flags: '' });
        for (const r of rows) {
          const m = r.matched || []; delete r.matched;
          if (!m.length) { out.push(r); continue; }
          r.done_disc = m[0].disc; r.done_minutes = Math.round(m.reduce((s, x) => s + (x.min || 0), 0)); r.done_text = text(m); r.done_ids = m.map((x) => x.id).join(';');
          const f = m.map((x) => rated[x.id]).find(Boolean);
          if (f) { r.rpe = val(f.rpe); r.vs_plan = f.vs_plan || ''; r.pain = val(f.pain); }
          const flags = [];
          const hrMax = { run: Number(anc.guard_run) || 150, bike: Number(anc.guard_bike) || 135 }[r.done_disc];
          if (r.intensity === 'easy' && hrMax && m.some((x) => x.hr && x.hr > hrMax + +(anc.guard_band ?? 5))) flags.push('hr_high');
          if (r.kind === 'plan' && r.upper_minutes && r.done_minutes > r.upper_minutes * 1.1) flags.push('over');
          const floor = r.alt_type ? r.minutes : r.fallback_minutes;
          if (r.kind === 'plan' && r.status === 'done' && floor && r.done_minutes < floor * 0.85) flags.push('short');
          r.flags = flags.join(';');
          out.push(r);
        }
      }
      return out;
    },
  });

  dash.calc('feel_series', {
    title: 'Feel check with 14-day averages',
    description: 'Daily feel check (Reported) with the average of the 14 days before each morning for energy and legs; chat answers given as a range count at its midpoint.',
    inputs: ['coach'],
    fn: (coach) => {
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const rows = coach.filter((r) => r.kind === 'feel_day' && r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
      const avg = (r, k) => { const xs = rows.filter((q) => day(q.date) < day(r.date) && day(q.date) >= day(r.date) - 14).map((q) => val(q[k])).filter((v) => v !== null); return xs.length >= 3 ? Math.round(xs.reduce((s, v) => s + v, 0) / xs.length * 10) / 10 : null; };
      return rows.map((r) => ({ date: r.date, sleep_q: val(r.sleep_q), energy: val(r.energy), legs: val(r.legs), stress: val(r.stress), pain: val(r.pain), pain_site: r.pain_site || '', energy_avg14: avg(r, 'energy'), legs_avg14: avg(r, 'legs') }));
    },
  });

  // Last 7 nights on the sigma bands (the athlete, Nov 15, 2026, sigma options page, my pick 4 built ahead of his tap): the same
  // number as night_gauge, run for each of the last 7 nights. Each night's metric is measured against the 28 days before
  // that night (n >= 14, z rounded to 0.1 as calc.js night does), signed so higher is better, then averaged and rounded to
  // 0.1, so the last row always equals night_gauge. A night with no metric that has a band gives value null.
  dash.calc('night_week', {
    title: 'Last 7 nights vs your normal',
    description: "Each of the last 7 nights in one number: the mean of that night's SD distances from the 28 days before it for sleep hours, sleep score, HRV and resting HR (flipped), as night_gauge does for last night.",
    inputs: ['recovery', 'coach'],
    fn: (recovery, coach) => {
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const rows = recovery.filter((r) => r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
      if (!rows.length) return [];
      const keys = [['sleep_h', 1], ['sleep_score', 1], ['hrv_overnight_ms', 1], ['resting_hr', -1]].filter(([m]) => !rawOnly(coach) || m !== 'sleep_score');
      const lastDay = dayN(lastNight(rows)), out = [];
      for (let k = 6; k >= 0; k--) {
        const t = lastDay - k, cur = rows.find((r) => dayN(r.date) === t), zs = [];
        for (const [m, better] of keys) {
          const v = cur ? val(cur[m]) : null; if (v === null) continue;
          const base = rows.filter((r) => dayN(r.date) < t && dayN(r.date) >= t - 28).map((r) => val(r[m])).filter((x) => x !== null);
          const n = base.length; if (n < 14) continue;
          const mean = base.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
          if (sd) zs.push(Math.round((v - mean) / sd * 10) / 10 * better); // rounded exactly as calc.js night rounds z
        }
        const mean = zs.length ? round(zs.reduce((a, b) => a + b, 0) / zs.length, 1) : null;
        out.push({ key: isoN(t), date: isoN(t), value: mean === 0 ? 0 : mean, used: zs.length, of: keys.length });
      }
      return out;
    },
  });

  dash.calc('recovery_roll', {
    title: 'Recovery with your rolling band',
    description: 'Nightly sleep hours, HRV and resting HR with the mean ± 1 SD of the 28 days before each night, once 14 nights exist.',
    inputs: ['recovery'],
    fn: (recovery) => {
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const rows = recovery.filter((r) => r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
      const keys = [['sleep_h', 'sleep'], ['hrv_overnight_ms', 'hrv'], ['resting_hr', 'rhr']];
      return rows.map((r) => {
        const o = { date: r.date };
        for (const [k, p] of keys) {
          const xs = rows.filter((q) => day(q.date) < day(r.date) && day(q.date) >= day(r.date) - 28).map((q) => val(q[k])).filter((v) => v !== null);
          const m = xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
          const sd = xs.length > 1 ? Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (xs.length - 1)) : null;
          o[p] = val(r[k]); o[p + '_mean'] = xs.length >= 14 ? Math.round(m * 100) / 100 : null; o[p + '_sd'] = xs.length >= 14 ? Math.round(sd * 100) / 100 : null;
        }
        return o;
      });
    },
  });

  dash.calc('volume', {
    title: 'Volume by week and sport',
    description: 'Mon–Sun weeks per sport from Garmin: hours, distance (miles; swims in yards) and climb (ft), with each week’s longest session. Run includes trail runs, bike includes Zwift, hike/walk combines hikes and walks (the athlete, Oct 18); sauna is left out; strength, and sessions logged on the dashboard before they synced, count toward time only.',
    inputs: ['activities', 'coach'],
    fn: (activities, coach) => {
      CX.U.see(coach);
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const iso = (n) => new Date(Math.round(n) * 86400000).toISOString().slice(0, 10);
      const mon = (s) => { const n = day(s); return iso(n - ((new Date(n * 86400000).getUTCDay() + 6) % 7)); };
      const disc = (t, nm) => { t = String(t || '').toLowerCase(); if (/sauna/i.test(String(nm || ''))) return 'sauna'; if (/swim/.test(t)) return 'swim'; if (/(cycl|ride|bik|zwift)/.test(t)) return 'bike'; if (/run/.test(t)) return 'run'; if (/strength/.test(t)) return 'strength'; if (/hik/.test(t)) return 'hike'; if (/walk/.test(t)) return 'walk'; return 'other'; };
      const out = {};
      const get = (w, s) => (out[w + '|' + s] = out[w + '|' + s] || { week: w, sport: s, sessions: 0, hours: 0, dist: 0, climb_ft: 0, longest_min: 0, longest_min_date: '', longest_dist: 0, longest_dist_date: '', top_climb_ft: 0, top_climb_date: '' });
      const seen = new Set();
      for (const a of activities) {
        const d = String(a.local_start || '').slice(0, 10); const s = disc(a.type, a.name);
        if (!d || s === 'sauna') continue;
        const r = get(mon(d), s === 'walk' ? 'hike' : s); const min = val(a.duration_min) || 0;
        const dist = s === 'swim' ? (val(a.distance_mi) || 0) * 1760 : (val(a.distance_mi) || 0);
        const ft = s === 'swim' ? 0 : (val(a.ascent_ft) || 0);
        r.sessions += 1; r.hours += min / 60; r.dist += dist; r.climb_ft += ft;
        if (min > r.longest_min) { r.longest_min = min; r.longest_min_date = d; }
        if (dist > r.longest_dist) { r.longest_dist = dist; r.longest_dist_date = d; }
        if (ft > r.top_climb_ft) { r.top_climb_ft = ft; r.top_climb_date = d; }
        seen.add(d + '|' + s);
      }
      for (const f of coach.filter((x) => x.kind === 'feel_session' && String(x.activity_id).startsWith('manual-'))) {
        const s = ['bike', 'run', 'swim', 'strength', 'hike'].includes(f.discipline) ? f.discipline : null;
        if (!s || seen.has(f.date + '|' + s)) continue;
        const r = get(mon(f.date), s); const min = val(f.minutes) || 0;
        r.sessions += 1; r.hours += min / 60; if (min > r.longest_min) { r.longest_min = min; r.longest_min_date = f.date; }
      }
      const rd = (x, k) => Math.round(x * 10 ** k) / 10 ** k;
      return Object.values(out).sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : a.sport < b.sport ? -1 : 1))
                .map((r) => { const D = (x) => (r.sport === 'swim' ? CX.U.yd(x) : CX.U.dist(x)); return { ...r, hours: rd(r.hours, 2), dist: rd(D(r.dist), r.sport === 'swim' ? 0 : 2), climb_ft: Math.round(CX.U.elev(r.climb_ft)), longest_min: Math.round(r.longest_min), longest_dist: rd(D(r.longest_dist), r.sport === 'swim' ? 0 : 2), top_climb_ft: Math.round(CX.U.elev(r.top_climb_ft)) }; });
    },
  });

  dash.calc('fitness', {
    title: 'Fitness markers per session',
    description: 'Run: flat runs (under 60 ft climb per mile, 20+ min, 7–16 min/mi, not on the day of an FTP or ramp test or the day after), read from their steady miles (coach.json steady_run row, coach/tools/steady_run.py: laps after the first, each within 20 bpm of the run anchor, 2 or more), pace scaled to the run anchor A: pace × (HR − RHR) ÷ (A − RHR); a run with no lap file counts when its average HR is within 10 of the anchor. Run avg28 is the middle value (median) of the 42 days up to the run (3+ runs). Bike: Zwift rides of 30+ min, not tests, HR 20 under to 35 over the bike anchor, average power scaled to the bike anchor B: power × (B − RHR) ÷ (HR − RHR). The anchors are the athlete’s own easy heart rates (coach.json hr_anchor row, coach/tools/hr_anchor.py). RHR is the mean resting HR of the 15 days centred on the session. Bike avg28 is the mean of the 28 days up to the ride (2+ rides). Estimated.',
    inputs: ['activities', 'recovery', 'coach'],
    fn: (activities, recovery, coach) => {
      CX.U.see(coach);
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const anc = (coach || []).find((r) => r.kind === 'hr_anchor') || {};
      const A = val(anc.run) || 150, B = val(anc.bike) || 130;
      const rLo = val(anc.pace_lo) || A - 10, rHi = val(anc.pace_hi) || A + 10, bLo = val(anc.bike_lo) || B - 20, bHi = val(anc.bike_hi) || B + 35;
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const rd = (x, k) => Math.round(x * 10 ** k) / 10 ** k;
      const rhr = recovery.map((r) => ({ d: day(r.date), v: val(r.resting_hr) })).filter((r) => r.v !== null && !isNaN(r.d));
      const rhrAt = (d) => { const xs = rhr.filter((r) => Math.abs(r.d - d) <= 7).map((r) => r.v); return xs.length >= 3 ? xs.reduce((s, v) => s + v, 0) / xs.length : null; };
      const out = [];
      // steady miles per run (6.171.0): 'id:pace:hr:laps;...', 'id:' when the lap file holds none
      const stRow = (coach || []).find((r) => r.kind === 'steady_run'); const steady = new Map();
      String((stRow && stRow.runs) || '').split(';').filter(Boolean).forEach((x) => { const [id, p, h] = x.split(':'); steady.set(id, p ? { p: Number(p), h: Number(h) } : null); });
      const tests = new Set(activities.filter((a) => /(ftp|ramp) test/i.test(String(a.name || ''))).map((a) => day(String(a.local_start || '').slice(0, 10))));
      for (const a of activities) {
        const t = String(a.type || '').toLowerCase(); const d = String(a.local_start || '').slice(0, 10); if (!d) continue;
        const hr = val(a.avg_hr); if (hr === null) continue;
        const R = rhrAt(day(d)); if (R === null) continue;
        if (/run/.test(t) && !/treadmill|virtual/.test(t)) {
          if (tests.has(day(d)) || tests.has(day(d) - 1)) continue;
          const mi = val(a.distance_mi), ft = val(a.ascent_ft) || 0, min = val(a.moving_min) || val(a.duration_min);
          if (!mi || !min || min < 20) continue;
          let pace = min / mi, h = hr;
          if (pace < 7 || pace > 16 || ft / mi >= 60) continue;
          const sid = String(a.activity_id);
          if (steady.has(sid)) { const st = steady.get(sid); if (!st) continue; pace = st.p; h = st.h; } else if (hr < rLo || hr > rHi) continue;
          out.push({ date: d, marker: 'run', value: rd(CX.U.pace(pace * (h - R) / (A - R)), 3), anchor: A, raw: rd(CX.U.pace(pace), 3), hr: h, rhr: rd(R, 1), miles: rd(CX.U.dist(mi), 2), id: String(a.activity_id), name: String(a.name || '') });
        } else if (/virtual_ride/.test(t) || /zwift/i.test(String(a.name || ''))) {
          const p = val(a.avg_power_w), min = val(a.duration_min);
          if (!p || !min || min < 30 || hr < bLo || hr > bHi || /(ftp|ramp) test/i.test(a.name)) continue;
          out.push({ date: d, marker: 'bike', value: rd(p * (B - R) / (hr - R), 1), anchor: B, raw: p, hr, rhr: rd(R, 1), minutes: Math.round(min), id: String(a.activity_id), name: String(a.name || '') });
        }
      }
      out.sort((a, b) => (a.date < b.date ? -1 : 1));
      for (const r of out) {
        const run = r.marker === 'run', W = run ? 42 : 28; // run: middle value of 42 days, 3+ runs (6.171.0); bike: 28-day mean
        const xs = out.filter((q) => q.marker === r.marker && day(q.date) <= day(r.date) && day(q.date) > day(r.date) - W).map((q) => q.value).sort((p, q) => p - q);
        const mid = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
        r.avg28 = xs.length >= (run ? 3 : 2) ? rd(run ? mid : xs.reduce((s, v) => s + v, 0) / xs.length, 3) : null; r.n28 = xs.length;
      }
      return out;
    },
  });

  dash.calc('scorecard', {
    title: 'Goal scorecard',
    description: 'Each goal’s latest value against its target or its own recent past: weight vs the plan path; weekly hours vs your hours budget; 28-day resting HR, HRV and sleep vs the 28 days before; Garmin VO2max vs about 90 days earlier; logged strength and swims over the last 28 days.',
    inputs: ['weight_trend', 'weekly', 'recovery', 'activities', 'coach'],
    fn: (weight_trend, weekly, recovery, activities, coach) => {
      const val = (v) => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);
      const day = (s) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000;
      const r1 = (x) => (x === null ? null : Math.round(x * 10) / 10);
      const mean = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
      const out = [];
      // Weight vs the plan path
      const wt = weight_trend; const last = wt[wt.length - 1];
      const path = coach.filter((r) => r.kind === 'weight').sort((a, b) => (a.date < b.date ? -1 : 1));
      if (last) {
        const t = day(last.date); let pa = null;
        for (let i = 0; i < path.length; i++) {
          const b = path[i]; if (t > day(b.date)) continue;
          const a = path[i - 1] || b; const f = day(b.date) === day(a.date) ? 1 : (t - day(a.date)) / (day(b.date) - day(a.date));
          const lerp = (k) => Number(a[k]) + (Number(b[k]) - Number(a[k])) * Math.max(0, Math.min(1, f));
          pa = { lo: lerp('lo'), mid: lerp('mid'), hi: lerp('hi') }; break;
        }
        const week = wt.filter((r) => day(r.date) <= t - 7).pop();
        // The goal range and date come from the weight target row (home: coach/athlete/profile.json), never typed here.
        const tg = coach.find((r) => r.kind === 'target' && r.key === 'weight' && r.lo != null && r.hi != null);
        const by = tg && tg.start ? new Date(String(tg.start).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
        const goalNote = tg ? `${Number(tg.lo)}–${Number(tg.hi)}${by ? ' by ' + by : ''}` : '';
        const status = !pa ? 'info' : last.avg7 > pa.hi + 0.3 ? 'watch' : last.avg7 < pa.lo - 0.3 ? 'watch' : 'on';
        const msg = !pa ? 'No plan path for this date' : status === 'on' ? 'On plan' : last.avg7 > pa.hi ? 'Above the plan band' : 'Below plan: losing faster';
        out.push({ goal: 'weight', short: 'weight', label: 'Weight, 7-day avg', value: last.avg7, unit: 'lb', delta: week ? r1(last.avg7 - week.avg7) : null, delta_unit: 'lb vs a week ago', better: -1, status, status_text: msg,
          note: [pa ? `Plan ${fixed(pa.mid, 1)} today` : '', goalNote].filter(Boolean).join(' · '), spark: wt.filter((r) => day(r.date) > t - 42).map((r) => r.avg7) });
      }
      const wk = weekly.slice(0, -1).slice(-4);
      if (wk.length) {
        const avg = r1(mean(wk.map((w) => w.total)));
        // the budget is the hours target row (home: coach/athlete/profile.json budget_hours), never typed here
        const hb = coach.find((r) => r.kind === 'target' && r.key === 'hours' && r.lo != null && r.hi != null);
        const hbT = hb ? `${Number(hb.lo)}–${Number(hb.hi)} h` : '';
        out.push({ goal: 'volume', short: 'training volume', label: 'Training, 4-week avg', value: avg, unit: 'h/wk', delta: null, delta_unit: '', better: 1, status: 'info', status_text: !hb ? '' : avg >= hb.lo && avg <= hb.hi ? `Inside the ${hbT} budget` : avg < hb.lo ? `Under the ${hbT} budget` : `Above the ${hbT} budget, which is not a ceiling`,
          note: '', spark: weekly.slice(-9, -1).map((w) => w.total) });
      }
      // Recovery 28 days vs the 28 before
      const rec = recovery.filter((r) => r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
      if (rec.length) {
        const end = day(rec[rec.length - 1].date);
        const win = (k, from, to) => rec.filter((r) => day(r.date) > end - from && day(r.date) <= end - to).map((r) => val(r[k])).filter((v) => v !== null);
        const pairs = [['resting_hr', 'rhr', 'Resting HR, 28-day avg', 'bpm', -1, 'resting HR'], ['hrv_overnight_ms', 'hrv', 'HRV, 28-day avg', 'ms', 1, 'HRV'], ['sleep_h', 'sleep', 'Sleep, 28-day avg', 'h', 1, 'sleep']];
        for (const [k, goal, label, unit, better, short] of pairs) {
          const now = win(k, 28, 0), before = win(k, 56, 28);
          if (now.length < 14) continue;
          const v = r1(mean(now)); const dlt = before.length >= 14 ? r1(mean(now) - mean(before)) : null;
          let status = 'info', st = dlt === null ? '' : Math.abs(dlt) < (goal === 'sleep' ? 0.2 : 1) ? 'Steady vs the 28 days before' : (Math.sign(dlt) === better ? 'Improving' : 'Slipping') + ' vs the 28 days before';
          if (goal === 'sleep') { status = v >= 6.5 ? 'on' : 'watch'; st = v >= 6.5 ? 'At or above your normal 6.5–6.75 h' : 'Under your normal 6.5–6.75 h'; }
          out.push({ goal, short, label, value: v, unit, delta: dlt, delta_unit: unit + ' vs prior 28 days', better, status, status_text: st, note: goal === 'sleep' ? 'Garmin reads ~30–45 min high' : '', spark: rec.filter((r) => day(r.date) > end - 28).map((r) => val(r[k])).filter((x) => x !== null) });
        }
      }
      // VO2max (Garmin estimate)
      const vo = coach.filter((r) => r.kind === 'vo2max').sort((a, b) => (a.date < b.date ? -1 : 1));
      const vr = vo.filter((r) => val(r.vo2max_run) !== null);
      if (vr.length) {
        const lastV = vr[vr.length - 1]; const then = vr.filter((r) => day(r.date) <= day(lastV.date) - 85).pop();
        out.push({ goal: 'vo2', short: 'VO2max', label: 'VO2max, running', value: r1(val(lastV.vo2max_run)), unit: '', delta: then ? r1(val(lastV.vo2max_run) - val(then.vo2max_run)) : null, delta_unit: 'vs ~3 months ago', better: 1, status: 'info', status_text: 'Garmin estimate', note: '', spark: vr.slice(-12).map((r) => val(r.vo2max_run)) });
      }
      // Minimum-week habits over the last 28 days of data
      const dates = [...activities.map((a) => String(a.local_start || '').slice(0, 10)), ...coach.filter((r) => r.kind === 'feel_session').map((r) => r.date)].filter(Boolean).sort();
      if (dates.length) {
        const end = day(dates[dates.length - 1]);
        const strength = coach.filter((r) => r.kind === 'feel_session' && r.discipline === 'strength' && day(r.date) > end - 28).length
          + activities.filter((a) => /strength/i.test(String(a.type)) && day(String(a.local_start).slice(0, 10)) > end - 28).length;
        const swims = activities.filter((a) => /swim/i.test(String(a.type)) && day(String(a.local_start).slice(0, 10)) > end - 28).length;
        out.push({ goal: 'strength', short: 'strength', label: 'Strength, last 4 weeks', value: strength, unit: 'logged', delta: null, delta_unit: '', better: 1, status: strength >= 8 ? 'on' : 'watch', status_text: strength >= 8 ? 'Meets 2 a week' : `${strength} of 8 logged`, note: 'Target 2 a week. Log it on the Lifts tab (or Rate a session on Today).', spark: [] });
        out.push({ goal: 'swim', short: 'swims', label: 'Swims, last 4 weeks', value: swims, unit: 'swims', delta: null, delta_unit: '', better: 1, status: swims >= 2 ? 'on' : 'watch', status_text: swims >= 2 ? 'Meets 2 per month' : `${swims} of 2 a month`, note: '', spark: [] });
      }
      return out;
    },
  });
})();
