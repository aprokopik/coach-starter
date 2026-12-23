// words.js 6.192.0: puts back the words coach.json keeps once (the athlete, Dec 4, 2026: "No limit raise", picked A and B).
// coach.json holds each repeated text once in its first row {kind: 'words', list} and writes §<n> in its place, in the
// kinds norm, mpt, lab_marker and marker only (coach/tools/coach_json.py, the one home). This wraps dash.data before
// calc.js and every page file read a row, so each reader sees every field as built. The runtime's own calcs never read
// those kinds (calc.js reads plan, day, feel, weight, alpha, hr_anchor and steady_run rows). Loaded after store.js.
(() => {
  const MARK = String.fromCharCode(167), TOKEN = new RegExp(MARK + '(\\d+)', 'g');
  const SHARED = new Set(['norm', 'mpt', 'lab_marker', 'marker', 'marker_scales']);
  // the runtime hands nested fields over as JSON text (DASHBOARD.md), so the list can arrive as a string
  const listOf = (w) => {
    if (!w) return null; if (Array.isArray(w.list)) return w.list;
    try { const l = JSON.parse(w.list); return Array.isArray(l) ? l : null; } catch (e) { return null; }
  };
  const CX0 = () => (window.CX = window.CX || {});
  const decode = (rows) => {
    const list = listOf(rows.find((r) => r && r.kind === 'words')); if (!list) return rows;
    const put = (v) => (typeof v === 'string' && v.indexOf(MARK) >= 0 ? v.replace(TOKEN, (m, n) => (list[+n] !== undefined ? list[+n] : m)) : v);
    const out = [];
    for (const r of rows) {
      if (!r || r.kind === 'words') continue;
      if (!SHARED.has(r.kind)) { out.push(r); continue; }
      const c = {}; for (const k in r) c[k] = put(r[k]); out.push(c);
    }
    return out;
  };
  // Two files (6.249.0; dashboard crash on open, Dec 16 to 17, 2026): `coach` holds the rows Today shows and ends with a
  // {kind: 'split'} row; `coach_more` holds the rows only Plan and Progress show (coach_json.py MORE). Reading a dataset
  // loads it, so coach_more is read only after CX.coachMore() (tabs3.js: leaving Today, or the seven tab layout); until it
  // lands every reader sees core alone, and the runtime's onData then draws again with both. A coach dataset with no
  // split row is the whole file, read as before.
  // The reading notes of each marker's scales (source, anchor, population) and the older chart points wait in
  // coach_more too (6.253.0; the athlete, Dec 22, 2026): a {kind: 'marker_scales', key, notes} row goes back into its marker's
  // scales (a new row object; the rows as read stay as read). Today's level ups read the ladders, which stay in core.
  const pj = (v) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch (e) { return null; } };
  const join = (core, more) => {
    const nt = new Map(); for (const r of more) if (r && r.kind === 'marker_scales') nt.set(r.key, r.notes);
    const put = (r) => {
      const sc = pj(r.scales), n = pj(nt.get(r.key)); if (!Array.isArray(sc) || !n) return r;
      return Object.assign({}, r, { scales: JSON.stringify(sc.map((x) => (x && n[x.id] ? Object.assign({}, x, n[x.id]) : x))) });
    };
    const out = nt.size ? core.map((r) => (r && r.kind === 'marker' && nt.has(r.key) && r.scales ? put(r) : r)) : core.slice();
    for (const r of more) if (!(r && r.kind === 'marker_scales')) out.push(r);
    return out;
  };
  let want = false;
  try {
    const raw = dash.data.bind(dash); let seen = null, seenM = null, done = null;
    const isSplit = (a) => { const l = a[a.length - 1]; return !!(l && l.kind === 'split'); };
    dash.data = (id) => {
      const d = raw(id);
      if (id !== 'coach' || !d || d.status !== 'ok' || !Array.isArray(d.data)) return d;
      const split = isSplit(d.data), m = split && want ? raw('coach_more') : null;
      const more = m && m.status === 'ok' && Array.isArray(m.data) ? m.data : null;
      if (d.data !== seen || more !== seenM) {
        seen = d.data; seenM = more;
        done = decode(d.data); if (split) done = done.filter((r) => r.kind !== 'split');
        if (more) done = join(done, decode(more));
      }
      return Object.assign({}, d, { data: done });
    };
    CX0().coachMore = () => { if (want) return; want = true; try { raw('coach_more'); } catch (e) { /* no such dataset: core alone */ } };
  } catch (e) { /* the runtime's dash object is fixed: rows stay as written */ }
  (window.CX = window.CX || {}).words = decode;
})();
