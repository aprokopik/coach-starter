// openlog.js: how long the dashboard takes to open on the viewer's own phone (6.76.0; the athlete, Nov 15, 2026: "it took at
// least 6 seconds when I opened the app on my home screen on my phone till the coach readiness score showed up").
// A thread cannot open the live page, so the page times itself. Loaded FIRST (before calc.js), so it sees everything after.
// One store document per day, `open_log/<YYYY-MM-DD>` {opens: [...], saved_at}, at most 12 opens kept; timings only,
// nothing the athlete entered. Read with ArtifactData; never copied into the repo.
// 6.77.1: also saves when the app closes before 20 s, and records frame and page heights.
// 6.77.0 (the athlete's first live record, Nov 15: the page's data was ready 40 ms after its code started, yet the screen stayed
// part black and taps did nothing for 6 to 7 s, and the record took 8 s to save): every time is now in ms from this
// file's start (the page's own clock started long before, as the app keeps the frame alive), and each open also records
//   stalls   every gap of 250 ms or more in a 100 ms heartbeat for 20 s: the page's main thread was busy (no taps, no paint)
//   store    (6.77.0 only; removed in 6.77.2, the wrapper broke store writes on the phone)
//   errors   6.77.2: uncaught errors and rejected promises; taps: each tap, its delay and target; lvx: level up screen state
//   data     calls to the datasets (dash.data): count and total ms, and when each dataset first arrived
//   draws    each data draw (dash.onData handlers): when and how long
//   parts    6.216.1: ms per named drawing function (below)
// What happens before the page code starts (the app opening, sign in, the page files arriving) is not seen here.
(() => {
  const T0 = performance.now(), ms = () => Math.round(performance.now() - T0);
  const rec = { v: 3, at: new Date().toISOString(), page_age_ms: Math.round(T0), data: {}, ready_ms: null, w: window.innerWidth, h: window.innerHeight,
    stalls: [], store: [], dash: { calls: 0, ms: 0, ids: {} }, draws: [] };
  const readyCheck = () => { const r = document.getElementById('t-ready'); if (rec.ready_ms === null && r && r.textContent && r.textContent !== '—') rec.ready_ms = ms(); };
  // heartbeat: a late tick means the main thread was busy for that long
  let last = performance.now(), beats = 0;
  const hb = setInterval(() => { const n = performance.now(), gap = n - last; last = n; beats++; readyCheck(); if (saved) return;
    if (gap >= 250 && rec.stalls.length < 40) rec.stalls.push([Math.round(n - T0 - gap), Math.round(gap)]);
    if (beats >= 200) clearInterval(hb); }, 100);
  // 6.77.2: the store is no longer wrapped. Since 6.77.0 wrapped it (a Proxy around window.claude.use('db')), not one store
  // write from the athlete's phone arrived (no open record, no level up seen), so the page now uses the store untouched.
  // page errors: every uncaught error and rejected promise, so a failure on the phone shows in the record
  rec.errors = [];
  window.addEventListener('error', (e) => { if (rec.errors.length < 10) rec.errors.push([ms(), String(e.message || e.type).slice(0, 200), String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0)]); });
  window.addEventListener('unhandledrejection', (e) => { if (rec.errors.length < 10) rec.errors.push([ms(), 'promise: ' + String(e.reason && (e.reason.message || e.reason.code) || e.reason).slice(0, 200), '']); });
  // taps: each tap and how long until the page handled it, so a dead button shows
  rec.taps = []; document.addEventListener('click', (e) => { const t = e.target && e.target.closest ? e.target.closest('button, a, [role=tab]') : null, what = t ? (t.id || t.className || t.tagName).toString().slice(0, 40) : 'none';
    if (rec.taps.length < 20) rec.taps.push([ms(), Math.round(performance.now() - e.timeStamp), what]);
    try { localStorage.setItem(CRUMB, JSON.stringify({ at: new Date().toISOString(), ms: ms(), tap: what })); } catch (err) { /* no storage */ } }, true);
  // crash note (6.234.1; the athlete, Dec 10, 2026: Weight under Health closed the page with no error recorded). The last tap is kept
  // in localStorage and cleared when the page is hidden or closed the normal way; one still there at the next open is the tap
  // before the page died (prev_crash). charts.js adds which chart was drawing (crash: CKC.crash).
  const CRUMB = 'cx-ol-lasttap';
  try { const p = JSON.parse(localStorage.getItem(CRUMB) || 'null'); if (p) rec.prev_crash = p; localStorage.removeItem(CRUMB); } catch (e) { /* no storage */ }
  const crumbOff = () => { try { localStorage.removeItem(CRUMB); } catch (e) { /* no storage */ } };
  // parts (6.216.1; the athlete, Dec 6, 2026, after the hidden chart skip saved 0.4 s in the harness but nothing on his phone: "Do
  // that"): ms per named drawing function for the first 10 s, so the phone names what its draw spends. Wrapped at the first
  // data draw, when every page file has run: the render* and draw* functions on window.CX and CX.app, CX.t3.after and every
  // chart function on window.CKC. A call through a name a file copied earlier is not seen, and the part of a draw no wrapped
  // function covers is "page". parts: { name: [total ms, own ms (less the wrapped parts it called), calls] }, the 15 largest.
  rec.parts = {}; const stack = [];
  const wrapAll = () => {
    const wrap = (o, k, nm) => { const f = o && o[k]; if (typeof f !== 'function' || f.__ol) return;
      const g = function (...a) { if (saved) return f.apply(this, a); const s = performance.now(); stack.push(0); try { return f.apply(this, a); } finally {
        const d = performance.now() - s, kid = stack.pop(); if (stack.length) stack[stack.length - 1] += d;
        const p = rec.parts[nm] || (rec.parts[nm] = [0, 0, 0]); p[0] += d; p[1] += d - kid; p[2]++; } };
      g.__ol = true; try { o[k] = g; } catch (e) { /* frozen */ } };
    const CX = window.CX || {}, own = /^(render|draw)/;
    for (const k of Object.keys(CX)) if (own.test(k)) wrap(CX, k, k);
    if (CX.app) for (const k of Object.keys(CX.app)) if (own.test(k)) wrap(CX.app, k, 'app.' + k);
    if (CX.t3) wrap(CX.t3, 'after', 't3.after');
    if (window.CKC) for (const k of Object.keys(window.CKC)) wrap(window.CKC, k, 'chart.' + k);
  };
  const parts = () => { const all = Object.entries(rec.parts).map(([k, v]) => [k, Math.round(v[0]), Math.round(v[1]), v[2]]); all.sort((a, b) => b[2] - a[2]);
    rec.parts = Object.fromEntries(all.slice(0, 15).map(([k, t, o, n]) => [k, [t, o, n]])); };
  // open mark (6.246.1): a crash before the 10 s save left no trace (Dec 16 opens). Each open writes `open_log/<day>-last`
  // {at, stage} as it starts ("start"), when Today first draws ("drawn") and again when its record saves ("saved"); the next open reads it first, and a
  // mark from another open that never reached "saved" goes in this record as prev_died {at, stage, ms}.
  const CXol = (window.CXol = window.CXol || {});
  const dbOf = async () => (window.claude && typeof window.claude.use === 'function' ? window.claude.use('db') : null);
  const lastRef = (db) => db.doc('open_log/' + new Date().toISOString().slice(0, 10) + '-last');
  const mark = async (stage) => { try { const db = await dbOf(); if (db) await lastRef(db).set({ at: rec.at, stage, ms: ms() }); } catch (e) { /* trace only */ } };
  (async () => { try { const db = await dbOf(); if (!db) return; const d = await lastRef(db).get(); const v = d && d.exists ? d.data() : null;
    if (v && v.at !== rec.at && v.stage !== 'saved') rec.prev_died = { at: v.at, stage: v.stage, ms: v.ms }; } catch (e) { /* trace only */ } mark('start'); })();
  // the datasets and each draw
  try {
    const data = dash.data.bind(dash), onData = dash.onData.bind(dash);
    // ids (6.216.2): calls and ms per dataset, so the phone names the dataset its reads spend on
    dash.data = (id) => { const s = performance.now(); const r = data(id); const d = performance.now() - s; rec.dash.calls++; rec.dash.ms += d;
      const q = rec.dash.ids[id] || (rec.dash.ids[id] = [0, 0]); q[0]++; q[1] += d; return r; };
    // One draw as the data lands (6.246.1; the athlete, Dec 16, 2026: the page died on his iPhone right as the last dataset arrived
    // and Today drew a second time; he picked "Lighter open on phone"). Every page file's onData handler goes through here, so
    // the handlers run together, in the order they were registered, once per batch: the first batch waits until all three
    // datasets are in or HOLD ms after the first arrival, whichever comes first, and a later one waits GAP ms after the last
    // draw ended, so two full draws never overlap in memory and arrivals in the same moment make one draw.
    const HOLD = 1500, GAP = 300, hs = [], due = new Set(), ids = ['coach', 'recovery', 'activities'];
    let first = null, endAt = 0, timer = null, drawn = false;
    const settled = () => ids.every((id) => { const d = data(id); return d && /^(ok|error)$/.test(d.status); });
    const flush = () => {
      timer = null; const run = hs.filter((h) => due.has(h)); due.clear();
      for (const h of run) { const s = ms(); try { h(); } catch (e) { setTimeout(() => { throw e; }); } finally { const d = ms() - s; if (rec.draws.length < 60 && d >= 5) rec.draws.push([s, d]); } }
      endAt = performance.now();
      if (!drawn && run.length) { drawn = true; mark('drawn'); }
    };
    const plan = () => {
      if (timer) clearTimeout(timer);
      const n = performance.now(); if (first === null) first = n;
      const wait = !drawn ? (settled() ? 0 : Math.max(0, first + HOLD - n)) : Math.max(0, endAt + GAP - n);
      timer = setTimeout(flush, wait);
    };
    dash.onData = (fn) => { hs.push(fn); return onData(() => { due.add(fn); plan(); }); };
    CXol.flushNow = () => { if (due.size) { if (timer) clearTimeout(timer); flush(); } };
    onData(() => {
      // 6.216.2: the live runtime can run this at once, before any other page file has run (Dec 6 records: parts empty),
      // so the wrap waits for the first draw that has the page's helpers (window.CX.app, app.js)
      if (!wrapAll.done && window.CX && window.CX.app) { wrapAll.done = true; try { wrapAll(); } catch (e) { /* timing only */ } }
      for (const id of ['coach', 'recovery', 'activities']) { const d = data(id); if (d && d.status === 'ok' && rec.data[id] === undefined) rec.data[id] = ms(); }
      setTimeout(readyCheck, 0); // after the page's own draw, which registers after this file
    });
  } catch (e) { /* the runtime's dash object is fixed: no draw timing */ }
  let saved = false;
  async function save() {
    if (saved) return; saved = true; clearInterval(hb);
    rec.dash.ms = Math.round(rec.dash.ms); rec.dash.ids = Object.fromEntries(Object.entries(rec.dash.ids).map(([k, v]) => [k, [v[0], Math.round(v[1])]]).sort((a, b) => b[1][1] - a[1][1]).slice(0, 12)); rec.saved_ms = ms(); try { parts(); } catch (e) { rec.parts = {}; } rec.lvx = (() => { const b = document.getElementById('t-lvup'); return b ? (b.hidden ? 'closed' : 'open') : 'none'; })(); rec.h_now = window.innerHeight; rec.doc_h = document.documentElement.scrollHeight;
    try { const c = window.CKC && window.CKC.crash; if (c && (c.last || Object.keys(c.map).length)) rec.crash = { last: c.last, strikes: c.map }; } catch (e) { /* charts not loaded */ }
    try {
      const nav = performance.getEntriesByType('navigation')[0];
      if (nav) rec.page_dom_ms = Math.round(nav.domContentLoadedEventEnd - T0) || null;
      const res = performance.getEntriesByType('resource').filter((r) => r.startTime >= T0 - 60000);
      rec.fetches = res.length;
      rec.slowest = res.slice().sort((a, b) => b.duration - a.duration).slice(0, 6).map((r) => ({ start_ms: Math.round(r.startTime - T0), ms: Math.round(r.duration), kb: Math.round((r.transferSize || r.encodedBodySize || 0) / 1024), what: String(r.name).split('?')[0].split('/').slice(-2).join('/') }));
    } catch (e) { /* timing lists missing */ }
    try {
      const db = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('db') : null; if (!db) return;
      const day = rec.at.slice(0, 10), ref = db.doc('open_log/' + day);
      let opens = []; try { // 6.77.4: the runtime hands back read-only data, so the list is copied before the push (Safari: "Attempted to assign to readonly property")
       const d = await ref.get(); const v = d && d.exists ? d.data() : null; opens = v && Array.isArray(v.opens) ? [...v.opens] : v && typeof v.opens === 'string' ? JSON.parse(v.opens) : []; } catch (e) { opens = []; }
      opens.push(rec); await ref.set({ opens: JSON.stringify(opens.slice(-12)), saved_at: new Date().toISOString() }); mark('saved'); // 6.77.3: as JSON text, plain fields only (no v2 or v3 record ever arrived, cause unknown)
    } catch (e) { // 6.77.3: say why a record did not save, in one flat doc, so the next miss names its cause
      try { const db = await window.claude.use('db'); await db.doc('open_log/' + rec.at.slice(0, 10) + '-error').set({ at: rec.at, error: String(e && (e.message || e.code) || e).slice(0, 300), saved_at: new Date().toISOString() }); } catch (e2) { /* nothing more to try */ }
    }
  }
  // 6.77.1: an open closed before 20 s still saves (the athlete's Nov 15 open left none); h and doc_h tell a frame as tall as the page
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { crumbOff(); save(); } });
  window.addEventListener('pagehide', () => { crumbOff(); save(); });
  setTimeout(save, 10000); // 6.77.2: at 10 s (the 6.76.0 record saved at 8 s; none saved at 20 s)
})();
