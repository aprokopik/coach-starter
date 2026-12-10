// Rest timer on the Lifts tab (alpha rest_timer; the athlete, Dec 6, 2026: "Do you want to build in a optional timer for rests",
// picked option 2 "Bar above the tabs", "a little bigger"). A bar above the bottom tabs, shown only while lifting:
//   go    a paired lift is next in the same round: "Straight into <lift>", no countdown
//   rest  a countdown from the block's rest note, the next set named, +15 s and Skip
//   soon  the last 10 s, amber
//   up    time is up: the next set named, the time over counted, a beep while the page is open
// It starts when the reps of a set are typed and the box is left (change), and goes when the next set's reps are typed, on
// Skip or Hide, after the last set, or off the Lifts tab. Rest times come from the routine's block note (data-rest, written by
// lifts.js from lift_block note, codes kept): "~90 s between rounds" after a round, "45 s after the deadlift{2a}" after that
// lift; no note means straight on. Between blocks it is REST_BLOCK_S (set by hand; LIBRARY.md evidence map row "Rest timer").
// The count reads the clock, so a locked phone shows the right time when it wakes; it cannot beep while locked.
// 6.230.0 (the athlete, Dec 9, 2026: "I dont see the lift timer today", then "Dont start next block timer till i hit done"):
//   ready a slim bar shows as soon as the Lifts page has a set to do, so the timer is never hidden before the first set
//   wait  the last set of a block is typed: no countdown, the bar asks for the block's Done; Done starts the REST_BLOCK_S rest
// Hide keeps the bar away until the next set is typed; Skip goes back to ready.
(() => {
  'use strict';
  const REST_BLOCK_S = 90, SOON_S = 10, TICK_MS = 250;
  const alpha = (id) => !!(window.CX && window.CX.app && window.CX.app.kind('alpha').some((b) => b.id === id));
  let bar = null, dock = null, st = null, tick = null, actx = null, hidden = false;

  // "~90 s between rounds", "about 2 min between rounds", "Rest: 45 s after the deadlift{2a}, 60 s after face pulls{2c}"
  const secs = (n, u) => Math.round(Number(n) * (/^min/.test(u) ? 60 : 1));
  function parseRest(note) {
    const t = String(note || ''), after = {};
    const rm = /(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|min|mins|minutes)\b[^,{]*between rounds/i.exec(t);
    for (const x of t.matchAll(/(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|min|mins|minutes)\s+after\b[^{,]*\{(\w+)\}/gi)) after[x[3]] = secs(x[1], x[2].toLowerCase());
    return { round: rm ? secs(rm[1], rm[2].toLowerCase()) : 0, after };
  }
  const live = (r) => r && !r.classList.contains('off') && !r.classList.contains('done');
  const nameOf = (r) => { const n = r.querySelector('.ck-row-t'), o = r.querySelector('.lx-oname'); return ((n && n.textContent) || (o && o.value) || 'next lift').trim(); };
  const repsBox = (r, i) => r && r.querySelector(`input[data-f="reps"][data-i="${i}"]`);

  // What follows the set just typed: { mode: 'go' | 'rest', sec, row, i, label } or null when the session is over.
  function nextAfter(row, i) {
    const blk = row.closest('.lx-block'); if (!blk) return null;
    const rows = [...blk.querySelectorAll('.lx-row')].filter(live), k = rows.indexOf(row), rest = parseRest(blk.dataset.rest);
    const empty = (r, j) => { const b = repsBox(r, j); return b && b.value === '' ? b : null; };
    const own = rest.after[row.dataset.ex] || 0;
    for (const r of rows.slice(k + 1)) if (empty(r, i)) return { mode: own ? 'rest' : 'go', sec: own, row: r, i, label: nameOf(r) }; // the rest of this round
    for (const r of rows) if (empty(r, i + 1)) return { mode: own || rest.round ? 'rest' : 'go', sec: own || rest.round, row: r, i: i + 1, label: nameOf(r) }; // the next round
    for (const r of rows) for (let j = 0; j <= i; j++) if (empty(r, j)) return { mode: own || rest.round ? 'rest' : 'go', sec: own || rest.round, row: r, i: j, label: nameOf(r) }; // a set left behind
    let nb = blk.nextElementSibling; // the block is done: the next block with a set to do
    for (; nb; nb = nb.nextElementSibling) {
      if (!nb.classList.contains('lx-block')) continue;
      const r = [...nb.querySelectorAll('.lx-row')].filter(live).find((x) => empty(x, 0));
      if (r) { const h = nb.querySelector('.ck-eyebrow'); return { mode: 'wait', sec: REST_BLOCK_S, row: r, i: 0, label: nameOf(r), block: (h ? h.textContent : '').split(' · ')[0], from: blk }; }
    }
    return null;
  }

  function mount() {
    if (dock) return true;
    const root = document.getElementById('cx'); if (!root) return false;
    dock = document.createElement('div'); dock.className = 'rs-dock';
    bar = document.createElement('div'); bar.className = 'rs-bar'; bar.hidden = true; bar.setAttribute('role', 'timer'); bar.setAttribute('aria-live', 'polite');
    dock.append(bar); root.append(dock);
    return true;
  }
  const btn = (t, lab, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'rs-btn'; b.textContent = t; b.setAttribute('aria-label', lab); b.addEventListener('click', fn); return b; };
  const span = (c, t) => { const s = document.createElement(c === 'b' ? 'b' : 'span'); if (c && c !== 'b') s.className = c; s.textContent = t; return s; };
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const onLifts = () => { const l = document.getElementById('lifts'); return !!(l && l.offsetParent !== null && !l.hidden) && (!window.CX.state || !window.CX.state.page || window.CX.state.page === 'lifts' || document.documentElement.dataset.tabs === '3'); };

  function stop() { st = null; clearInterval(tick); tick = null; if (bar) { bar.hidden = true; bar.replaceChildren(); bar.dataset.mode = ''; } ready(); }
  const hide = () => { hidden = true; stop(); };
  // ready: a slim bar while the Lifts page has a set still to type and no rest is running
  const anyEmpty = () => [...document.querySelectorAll('#l-ex .lx-row')].filter(live).some((r) => [...r.querySelectorAll('input[data-f="reps"]')].some((b) => b.value === ''));
  function ready() {
    if (st || !bar) return;
    const on = !hidden && alpha('rest_timer') && onLifts() && anyEmpty();
    if (!on) { if (bar.dataset.mode === 'ready') { bar.hidden = true; bar.replaceChildren(); bar.dataset.mode = ''; } return; }
    if (bar.dataset.mode === 'ready' && !bar.hidden) return;
    const tx = span('rs-tx'); tx.append(span('b', 'Rest timer'), document.createElement('br'), 'Starts when you log a set');
    bar.dataset.mode = 'ready'; bar.hidden = false; bar.style.minHeight = '64px';
    bar.replaceChildren(tx, btn('Hide', 'Hide the rest timer', hide)); bar.setAttribute('aria-label', 'Rest timer: starts when you log a set');
  }
  function beep() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + 0.25);
    } catch (e) { /* no sound here: the bar still turns green */ }
  }
  function paint() {
    if (!st || !bar) return;
    if (!onLifts() || !document.body.contains(st.row)) { bar.hidden = true; return; }
    const what = `${st.block ? st.block + ': ' : ''}${st.label}, set ${st.i + 1}`;
    let mode = st.mode, left = 0;
    if (mode === 'rest') { left = Math.ceil((st.end - Date.now()) / 1000); mode = left <= 0 ? 'up' : left <= SOON_S ? 'soon' : 'rest'; }
    if (mode === 'up' && !st.beeped) { st.beeped = true; beep(); }
    const key = mode + '|' + left + '|' + what;
    if (key === st.key) return; st.key = key;
    bar.dataset.mode = mode; bar.hidden = false; bar.style.minHeight = mode === 'wait' ? '64px' : '';
    const kids = [];
    if (mode === 'go' || mode === 'up') kids.push(span('rs-go', 'GO'), span('rs-tx'), btn('Hide', 'Hide the rest timer', hide));
    else if (mode === 'wait') kids.push(span('rs-tx'), btn('Hide', 'Hide the rest timer', hide));
    else kids.push(span('rs-n', mmss(left)), span('rs-tx'), btn('+15 s', 'Add 15 seconds of rest', () => { st.end += 15000; st.key = ''; paint(); }), btn('Skip', 'Skip the rest', stop));
    const tx = kids.find((k) => k.classList.contains('rs-tx'));
    if (mode === 'go') tx.append(span('b', 'Straight into'), document.createElement('br'), `${st.label}, set ${st.i + 1}`);
    else if (mode === 'wait') tx.append(span('b', 'Tap Done when the block is finished'), document.createElement('br'), `Then rest${st.block ? ' · ' + st.block + ' next' : ''}`);
    else if (mode === 'up') tx.append(span('b', what), document.createElement('br'), -left > 0 ? `Rest ran ${mmss(-left)} over` : 'Rest is up');
    else tx.append(span('b', mode === 'soon' ? 'Get ready' : st.block ? `Rest · ${st.block} next` : 'Rest'), document.createElement('br'), 'Next: ' + (st.block ? st.label : what));
    bar.replaceChildren(...kids);
    bar.setAttribute('aria-label', mode === 'wait' ? `Tap Done when the block is finished, then rest. Next: ${what}` : mode === 'go' ? `Straight into ${st.label}` : mode === 'up' ? `Rest is up. Next: ${what}` : `Rest ${mmss(left)}. Next: ${what}`);
  }
  function run(nx) {
    hidden = false; st = { ...nx, end: Date.now() + nx.sec * 1000, key: '', beeped: false };
    clearInterval(tick); tick = setInterval(paint, TICK_MS); paint();
  }
  function start(row, i) {
    if (!alpha('rest_timer') || !mount()) return;
    const nx = nextAfter(row, i); if (!nx) { hidden = true; stop(); return; }
    run(nx);
  }
  // the block's Done (or the last lift's Done) starts the rest before the next block, once lifts.js has folded the block
  function blockRest(blk) {
    if (!alpha('rest_timer') || !mount() || !blk || !blk.classList.contains('alldone')) return;
    if (st && st.mode !== 'wait') return; // a rest already running keeps going
    for (let nb = blk.nextElementSibling; nb; nb = nb.nextElementSibling) {
      if (!nb.classList.contains('lx-block')) continue;
      const r = [...nb.querySelectorAll('.lx-row')].filter(live).find((x) => { const b = repsBox(x, 0); return b && b.value === ''; });
      if (r) { const h = nb.querySelector('.ck-eyebrow'); run({ mode: 'rest', sec: REST_BLOCK_S, row: r, i: 0, label: nameOf(r), block: (h ? h.textContent : '').split(' · ')[0] }); return; }
    }
    hidden = true; stop(); // the last block: the session is over
  }

  document.addEventListener('change', (ev) => {
    const t = ev.target; if (!t || !t.matches || !t.matches('#l-ex input[data-f="reps"]') || t.value === '') return;
    const row = t.closest('.lx-row'); if (row) start(row, Number(t.dataset.i) || 0);
  }, true);
  document.addEventListener('input', (ev) => { // typing the set it waits for ends the wait (the change on leaving starts the next one)
    const t = ev.target; if (st && t && t.matches && t.matches('#l-ex input[data-f="reps"]') && t.value !== '' && t === repsBox(st.row, st.i)) { clearInterval(tick); tick = null; if (bar) bar.hidden = true; st = null; }
  }, true);
  document.addEventListener('click', (ev) => {
    const b = ev.target && ev.target.closest ? ev.target.closest('#l-ex .lx-bdone, #l-ex .lx-done') : null; if (!b) return;
    const blk = b.closest('.lx-block'); setTimeout(() => blockRest(blk), 0); // after lifts.js marks the block done
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') paint(); });
  setInterval(() => { if (!st && mount()) ready(); }, 500); // ready follows the page: Lifts open, sets left, switch on
  window.CX = window.CX || {}; window.CX.restTimer = { parseRest, nextAfter, stop, REST_BLOCK_S };
})();
