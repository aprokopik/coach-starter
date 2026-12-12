// Crash guard: its own block after the library (only window.CKC), so a publish appends it to the shipped build.
(function () {
  'use strict';
  var CKC = window.CKC;
  // ---------- crash guard (6.234.1; the athlete, Dec 10, 2026: "The app is crashing whenever i select weight under health") ----------
  // A chart that makes the phone's browser kill the page leaves no error behind (open_log errors [], page reloaded). So
  // each chart writes its key to localStorage before it draws, and the note is cleared after the next painted frame. A note
  // still there at the next open names the charts that were drawing when the page died, with a strike each (kept 14 days):
  // one strike draws that chart plain (line charts lose bands, boxes, strips, blocks and thresholds), two strikes pause it
  // with a sentence. openlog.js reports CKC.crash in the open record, so the next crash names its own chart and step.
  var CGN = 'cx-chart-drawing', CGM = 'cx-chart-crash', cgKeys = [], cgOn = false;
  var cgGet = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  var cgSet = function (k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* no storage: no guard */ } };
  CKC.crash = (function () {
    var last = cgGet(CGN), map = cgGet(CGM) || {}, now = Date.now(), k;
    for (k in map) if (!map[k] || !(now - map[k].t < 14 * 864e5)) delete map[k];
    if (last && Array.isArray(last.keys)) last.keys.forEach(function (key) { map[key] = { n: ((map[key] && map[key].n) || 0) + 1, t: now, step: last.step || '' }; });
    cgSet(CGM, map); cgSet(CGN, null);
    return { last: last, map: map };
  })();
  var cgLevel = function (key) { var m = CKC.crash.map[key]; return m ? m.n : 0; };
  // step: where the draw is, so a strike says whether the script ('draw') or the browser's paint ('paint') was running
  function cgMark(key, step) {
    if (key && cgKeys.indexOf(key) < 0) cgKeys.push(key);
    cgSet(CGN, { keys: cgKeys, step: step, at: new Date().toISOString() });
    if (cgOn) return; cgOn = true;
    // cleared once two frames have painted after the draw
    requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () { cgKeys = []; cgOn = false; cgSet(CGN, null); }, 0); }); });
  }
  window.addEventListener('pagehide', function () { cgKeys = []; cgSet(CGN, null); });
  var CG_PLAIN = 'Simple view: the full chart closed the page on this phone, so its shading is off for now.';
  // Held plain (6.234.2; the athlete, Dec 11, 2026): the phone loses the localStorage note when the page dies, so a Weight crash never
  // became a strike. These charts draw plain on every phone until the layer that crashes is found and fixed.
  // each held chart lists the layers it keeps (the athlete, Dec 11: "I want my target range": Weight keeps its target box)
  // 6.236.2 test (Dec 11, still crashing with the simple view): Weight drawn not at all, to learn whether the chart is the cause
  var CG_HOLD = {}, CG_HELD = 'Simple view while the full chart is fixed for your phone: plan band and deficit shading are off.';
  var CG_TEST = 'Weight chart off for one test: if this page stays open, the chart is what crashes your phone.';
  var CG_OFF = 'Chart paused on this phone: it closed the page twice. It comes back with the fix, or in 14 days.';
  function plainOf(s, keep) {
    var o = Object.assign({}, s, { plain: true, bands: undefined, boxes: undefined, strips: undefined, blocks: undefined, tbands: undefined, hbands: undefined,
      sublines: undefined, thresholds: undefined, series: (s.series || []).map(function (q) { return Object.assign({}, q, { dashed: false }); }) });
    (keep || []).forEach(function (k) { o[k] = s[k]; });
    return o;
  }
  // Memory leaks (6.237.0; the athlete, Dec 11, 2026: the page also died on Fitness, on BMI and on first load; his recording
  // showed Weight open fine with its chart off, then the page died a few taps later). The library's width memo observes every
  // chart box and never lets go, so each redraw kept the whole old panel alive (harness: about 400 nodes and 12 listeners more
  // per Health tap, never freed). Every observe is noted here, and after each chart draw the observed boxes no longer in the
  // page are unobserved, so the old panels can be freed. Patched on the prototype, it covers every ResizeObserver on the page.
  // The library's chart registry (reg, for redraws on resize) is a Map that drops a box only on a resize, so every box ever
  // drawn stayed in it with its whole old panel: the boxes drawn here are noted and those no longer in the page are cleared.
  var cgHosts = [], roSeen = [], roSweep = function () {};
  var cgSweep = function (host) {
    if (host && host.nodeType === 1 && cgHosts.indexOf(host) < 0) cgHosts.push(host);
    cgHosts = cgHosts.filter(function (h) { if (h.isConnected) return true; try { CKC.clear(h); } catch (e) { /* gone */ } return false; });
    roSweep();
  };
  if (window.ResizeObserver) {
    var roProto = window.ResizeObserver.prototype, roObserve = roProto.observe;
    roProto.observe = function (t, o) { roSeen.push([this, t]); return roObserve.call(this, t, o); };
    roSweep = function () { roSeen = roSeen.filter(function (p) { if (p[1].isConnected) return true; try { p[0].unobserve(p[1]); } catch (e) { /* gone */ } return false; }); };
  }
  function guard(type, f) {
    return function (host, s) {
      s = s || {}; var key = s.key || type, n = cgLevel(key), held = CG_HOLD[key] && n < 2;
      if (held) n = CG_HOLD[key] === 'pause' ? 2 : 1;
      if (n >= 2 && host) return paused(host, held);
      if (n === 1 && type === 'line' && !s.plain) s = plainOf(s, held && CG_HOLD[key]);
      cgMark(key, 'draw');
      var r = f.call(this, host, s);
      cgMark(key, 'paint'); cgSweep(host);
      if (n === 1 && host && host.appendChild) { var p = document.createElement('p'); p.className = 'ck-note note'; p.textContent = held ? CG_HELD : CG_PLAIN; p.setAttribute('data-rule', held ? 'charts.js crash guard: held plain until the fix' : 'charts.js crash guard: one strike draws plain'); host.appendChild(p); }
      return r;
    };
  }

  // the chart paused: what CKC's note() does, from outside the library
  function paused(host, held) {
    CKC.clear(host); host.classList.add('ck', 'ck-chart');
    Array.prototype.slice.call(host.querySelectorAll(':scope > .ck-chart-svg, :scope > .ck-chart-cap, :scope > .ck-chart-key, :scope > .ck-tip, :scope > .ck-note')).forEach(function (c) { c.remove(); });
    var p = document.createElement('p'); p.className = 'ck-note note'; p.textContent = held ? CG_TEST : CG_OFF; p.setAttribute('role', 'note'); p.setAttribute('data-rule', 'charts.js crash guard: two strikes pause the chart'); host.appendChild(p);
    return { withheld: true, sentence: p.textContent };
  }
  // every drawing chart goes through the guard
  ['line', 'spark', 'bar', 'share', 'whisker', 'custom'].forEach(function (k) { CKC[k] = guard(k, CKC[k]); });

  // ---------- Weight's two calcs worked out in the page (6.238.1; the athlete, Dec 12, 2026, 6:43 AM ET: "Now its crashing again") ----------
  // The open record names the Weight tap again (prev_crash hp-m-weight). Weight is the only panel that asks the host for
  // weight_trend and scorecard, and scorecard reads weekly, recovery, activities and coach: work the host's runtime does
  // outside the page, which no harness here runs the way the phone does. So dash.data answers those two ids itself, from
  // recovery and coach already loaded at open, with the same numbers as calc.js (weight_trend; scorecard's weight row,
  // the only row the page reads). Any other id goes to the host as before.
  var wtOrig = null, wtMemo = null;
  var wtDay = function (s) { return Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') / 86400000; };
  var wtFix = function (x, k) { var v = Number(x), m = Math.pow(10, k), r = Math.round(v * m) / m; return (v < 0 && r === 0 ? '-' : '') + r.toFixed(k); };
  function wtLocal() {
    var rec = wtOrig('recovery'), co = wtOrig('coach'), U = window.CX && window.CX.U;
    if (!rec || rec.status !== 'ok' || !Array.isArray(rec.data) || !co || co.status !== 'ok' || !Array.isArray(co.data)) return null;
    var met = !!(U && U.metric && U.metric());
    if (wtMemo && wtMemo.r === rec.data && wtMemo.c === co.data && wtMemo.m === met) return wtMemo;
    var rows = rec.data.filter(function (r) { return r.weight_lb !== '' && r.weight_lb != null && !isNaN(Number(r.weight_lb)); })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var w = function (x) { return met ? Math.round(U.wt(x) * 10) / 10 : x; };
    var avg = function (i, days) { var end = wtDay(rows[i].date), s = 0, n = 0;
      for (var j = 0; j <= i; j++) if (end - wtDay(rows[j].date) < days) { s += Number(rows[j].weight_lb); n++; }
      return Math.round(s / n * 10) / 10; };
    var wt = rows.map(function (r, i) { return { date: r.date, weight_lb: w(Number(r.weight_lb)), avg4: w(avg(i, 4)), avg7: w(avg(i, 7)) }; });
    var sc = [], last = wt[wt.length - 1];
    if (last) {
      var path = co.data.filter(function (r) { return r.kind === 'weight'; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var t = wtDay(last.date), pa = null;
      for (var i = 0; i < path.length; i++) {
        var b = path[i]; if (t > wtDay(b.date)) continue;
        var a = path[i - 1] || b, f = wtDay(b.date) === wtDay(a.date) ? 1 : (t - wtDay(a.date)) / (wtDay(b.date) - wtDay(a.date));
        var lerp = function (k) { return Number(a[k]) + (Number(b[k]) - Number(a[k])) * Math.max(0, Math.min(1, f)); };
        pa = { lo: lerp('lo'), mid: lerp('mid'), hi: lerp('hi') }; break;
      }
      var week = wt.filter(function (r) { return wtDay(r.date) <= t - 7; }).pop();
      var tg = co.data.find(function (r) { return r.kind === 'target' && r.key === 'weight' && r.lo != null && r.hi != null; });
      var by = tg && tg.start ? new Date(String(tg.start).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
      var goalNote = tg ? Number(tg.lo) + '–' + Number(tg.hi) + (by ? ' by ' + by : '') : '';
      var status = !pa ? 'info' : last.avg7 > pa.hi + 0.3 ? 'watch' : last.avg7 < pa.lo - 0.3 ? 'watch' : 'on';
      var msg = !pa ? 'No plan path for this date' : status === 'on' ? 'On plan' : last.avg7 > pa.hi ? 'Above the plan band' : 'Below plan: losing faster';
      sc.push({ goal: 'weight', short: 'weight', label: 'Weight, 7-day avg', value: last.avg7, unit: 'lb', delta: week ? Math.round((last.avg7 - week.avg7) * 10) / 10 : null,
        delta_unit: 'lb vs a week ago', better: -1, status: status, status_text: msg,
        note: [pa ? 'Plan ' + wtFix(pa.mid, 1) + ' today' : '', goalNote].filter(Boolean).join(' · '),
        spark: wt.filter(function (r) { return wtDay(r.date) > t - 42; }).map(function (r) { return r.avg7; }) });
    }
    wtMemo = { r: rec.data, c: co.data, m: met, wt: wt, sc: sc };
    return wtMemo;
  }
  (function hook(n) {
    var d = window.dash;
    if (!d || typeof d.data !== 'function') { if (n < 600) setTimeout(function () { hook(n + 1); }, 25); return; }
    if (d.data.cgLocal) return;
    var orig = d.data; wtOrig = function (id) { return orig.call(d, id); };
    var f = function (id) {
      if (id === 'weight_trend' || id === 'scorecard') { var r = null; try { r = wtLocal(); } catch (e) { r = null; }
        if (r) return { status: 'ok', data: id === 'weight_trend' ? r.wt : r.sc }; }
      return orig.apply(this, arguments);
    };
    f.cgLocal = true;
    try { d.data = f; } catch (e) { /* read only: tried below */ }
    if (d.data !== f) { try { Object.defineProperty(d, 'data', { value: f, configurable: true, writable: true }); } catch (e) { /* host keeps it */ } }
  })(0);
})();
