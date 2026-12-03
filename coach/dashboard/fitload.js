// Training load on the Week tab (alpha fitness_load, 6.191.0): a second view of the Hours done chart in the Week totals card
// (the athlete, Dec 3, 2026, picked "A. Hours / Load switch"; he asked for it there, beside hours by sport, in place of a card of
// its own). One scale for every sport, since Garmin's load counted runs 2 to 3 times rides. Load is how much was trained,
// not how fit he is, and never a permission (RULES 3). coach/tools/fitness_load.py writes the rows (load_pt every few
// days, done and planned to the next A race; load_sum once); this file owns the switch (#w-fz-seg), the view (#w-fz) and
// which of the two shows (class fz-on on the card body, which app.js drawLoad never touches, so a redraw keeps it).
// season.js renderRaceWeek (called by app.js renderWeek) calls CX.renderFitLoad; a ring tap calls it again from here.
(function () {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const A = () => window.CX.app;
  const sv = (tag, at) => { const e = document.createElementNS(SVGNS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  let view = 'hours';
  function renderFitLoad() {
    const { $, el, kind, mark, alpha, fDay, fMon, P } = A();
    const seg = $('w-fz-seg'), host = $('w-fz'); if (!seg || !host) return;
    const sum = kind('load_sum')[0], pts = kind('load_pt').slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const tab = $('w-tab-hours'), on = !!(alpha('fitness_load') && sum && pts.length > 2 && tab && tab.getAttribute('aria-selected') === 'true');
    const show = on && view === 'load';
    seg.hidden = !on; host.hidden = !show; host.parentElement.classList.toggle('fz-on', show);
    if (!on) return;
    if (!seg.querySelector('input')) {
      for (const [k, name] of [['hours', 'Hours'], ['load', 'Load']]) {
        const o = el('label', 'ck-seg-opt'), inp = el('input', 'ck-vh-input'); inp.type = 'radio'; inp.name = 'w-fz-view'; inp.value = k;
        inp.addEventListener('change', () => { view = k; renderFitLoad(); }); o.append(inp, el('span', null, name)); seg.append(o);
      }
    }
    for (const inp of seg.querySelectorAll('input')) inp.checked = inp.value === view;
    if (!show) return;
    const w = 'kind=load_sum';
    const key = el('p', 'fz-key'); key.append(el('i', 'fz-sw fz-sw-all'), 'All sports ', el('i', 'fz-sw fz-sw-plan'), 'Plan');
    // the chart: load on one scale, done and planned, over the dates the rows cover
    const W = 340, H = 160, t0 = P(pts[0].date).getTime(), t1 = P(pts[pts.length - 1].date).getTime();
    const vmax = Math.max(...pts.map((p) => p.fit || 0)) * 1.12 || 1;
    const X = (d) => 8 + (P(d).getTime() - t0) / ((t1 - t0) || 1) * (W - 16), Y = (v) => H - 20 - (v / vmax) * (H - 34);
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', class: 'fz-chart', role: 'img', 'aria-label': `Training load, all sports: ${sum.fit} now, peak ${sum.peak} on ${fDay(P(sum.peak_date))}${sum.race ? '; the plan reaches ' + sum.plan_peak + ' by ' + fDay(P(sum.plan_peak_date)) : ''}` });
    svg.setAttribute('data-source', 'coach'); svg.setAttribute('data-where', 'kind=load_pt'); svg.setAttribute('data-derived', 'chart'); svg.setAttribute('data-rule', 'fitload.js: x by date, y by fit');
    const path = (rows) => rows.map((p, i) => (i ? 'L' : 'M') + X(p.date).toFixed(1) + ' ' + Y(p.fit).toFixed(1)).join('');
    const done = pts.filter((p) => !p.plan), plan = pts.filter((p) => p.plan), last = done[done.length - 1];
    if (sum.race_date) { const rx = X(sum.race_date); svg.append(sv('rect', { x: rx - 2, y: 8, width: 3, height: H - 28, class: 'fz-race' })); }
    svg.append(sv('line', { x1: X(sum.today), x2: X(sum.today), y1: 8, y2: H - 20, class: 'fz-now' }));
    svg.append(sv('path', { d: path(done), class: 'fz-all' }));
    if (plan.length) svg.append(sv('path', { d: path([last, ...plan]), class: 'fz-plan' }));
    // month ticks, every second month
    const m0 = P(pts[0].date); for (let k = 1; k < 14; k += 2) { const d = new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() + k, 1)); if (d.getTime() > t1) break;
      const t = sv('text', { x: X(d.toISOString().slice(0, 10)), y: H - 4, class: 'fz-tick', 'text-anchor': 'middle' }); t.textContent = fMon(d); svg.append(t); }
    const dot = (d, v) => svg.append(sv('circle', { cx: X(d), cy: Y(v), r: 4, class: 'fz-dot' }));
    if (last) dot(last.date, last.fit);
    if (sum.plan_peak_date) { const pp = pts.find((p) => p.date === sum.plan_peak_date); if (pp) dot(pp.date, pp.fit); }
    const row = (k, v) => { const r = el('div', 'fz-row'); r.append(k, v); return r; };
    const fig = (v, f) => mark(el('b', null, String(v)), 'coach', f, w), sub = (txt) => el('span', 'fz-k', txt);
    const rows = [];
    { const v = el('span'); v.append(fig(sum.fit, 'fit'), sub(' · peak '), mark(el('span', 'fz-k', String(sum.peak)), 'coach', 'peak', w), sub(', ' + fDay(P(sum.peak_date)))); rows.push(row('Load now', v)); }
    if (sum.race) {
      { const v = el('span'); const f = sum.race_form; v.append(mark(el('b', null, (f > 0 ? '+' : '') + f), 'coach', null, w, 'formatted'), sub(f > 0 ? ' · rested' : ' · carrying fatigue')); rows.push(row('Freshness on race day', v)); }
      { const v = el('span'); v.append(mark(el('b', null, '+' + sum.plan_jump), 'coach', null, w, 'formatted'), sub(' · your biggest '), mark(el('span', 'fz-k', '+' + sum.jump), 'coach', null, w, 'formatted')); if (sum.jump_date) v.append(sub(', ' + fDay(P(sum.jump_date)))); rows.push(row('Steepest planned week', v)); }
    }
    const src = el('p', 'fz-src', 'Load is how much you trained, not how fit you are. An hour at your threshold scores 100, in any sport. Estimated.');
    host.replaceChildren(key, svg, ...rows, src);
  }
  // a ring tap redraws the chart without the week (app.js pickTab), so the switch follows the tab from here
  const again = (e) => { if (e.target && e.target.closest && e.target.closest('#w-tiles .wk-tab')) setTimeout(renderFitLoad, 0); };
  document.addEventListener('click', again); document.addEventListener('keydown', again);
  // renderWeek calls in before it builds the rings, so the switch is drawn once now and once after that draw
  window.CX.renderFitLoad = () => { renderFitLoad(); setTimeout(renderFitLoad, 0); };
})();
