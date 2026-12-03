// Finish line on the Season tab (alpha finish_line, 6.191.0; the athlete picked it Dec 2, 2026, "A and B", from three proposals
// rendered on the real page): the next A race triathlon if raced today, every cutoff's margin, and what moves the
// time most. It lives as one line inside the Next race card (the athlete, Dec 2, 2026, picked "B. Inside Next race" from four
// placements); a tap opens the full card under it. The line and the card show the change since the block began.
// coach/tools/finish_line.py writes the rows (finish_est, finish_cut, finish_lever) from coach/engine/finish_line.json;
// the page only draws them. season.js renderRaces calls CX.renderFinish.
(function () {
  const A = () => window.CX.app;
  let open = false;
  // "+10" gained reads "−10 min" (faster), a loss "+3 min"
  const delta = (m) => (m > 0 ? '−' : m < 0 ? '+' : '') + Math.abs(m) + ' min';
  function renderFinish() {
    const { $, el, kind, mark, ruleSpan, alpha, icon, fDay, P } = A();
    const card = $('r-fl'); if (!card) return;
    const est = kind('finish_est')[0];
    const on = !!(alpha('finish_line') && est), race = $('r-race');
    let line = $('r-fl-line');
    if (!on) { card.hidden = true; if (line) line.remove(); return; }
    const sw = 'kind=finish_est', gain = est.since_min != null ? (est.since_min >= 0 ? 'fl-ok' : 'fl-tight') : '';
    if (!line && race) {
      line = el('button', 'fl-line'); line.id = 'r-fl-line'; line.type = 'button'; line.setAttribute('aria-controls', 'r-fl');
      line.addEventListener('click', () => { open = !open; renderFinish(); });
      race.append(line);
    }
    if (line) {
      const tx = el('span', 'fl-line-t');
      tx.append(mark(el('span', null, String(est.race).replace('IRONMAN 70.3 ', '')), 'coach', null, sw, 'formatted'), ' finish ', mark(el('b', null, est.calm), 'coach', 'calm', sw));
      if (est.since_min != null) {
        const g = el('span', gain); g.append(mark(el('b', null, delta(est.since_min)), 'coach', null, sw, 'formatted'));
        tx.append(' · ', g, ' since ', mark(el('span', null, fDay(P(est.since_date))), 'coach', null, sw, 'formatted'));
      }
      line.replaceChildren(tx, icon('chevron', 'ck-chev')); line.setAttribute('aria-expanded', String(open));
    }
    card.hidden = !open;
    if (card.hidden) return;
    const w = 'kind=finish_est', fig = (txt, f, wh) => mark(el('b', null, txt), 'coach', f, wh || w);
    card.replaceChildren();
    const head = el('div', 'ck-tile-head'), h = el('h2', 'ck-eyebrow'); h.id = 'r-fl-h'; h.append(icon('flag'), 'Finish line');
    const sub = mark(el('span', 'ck-sub', fDay(P(est.date))), 'coach', null, w, 'formatted'); head.append(h, sub);
    const body = el('div', 'fl-body');
    const lead = el('p', 'fl-lead'); lead.append('If you raced ', mark(el('span', null, est.race), 'coach', 'race', w), ' today');
    const top = el('div', 'fl-top');
    top.append(mark(el('span', 'fl-big', est.calm), 'coach', 'calm', w));
    const side = el('span', 'fl-side'); side.append('calm day', el('br'), mark(el('span', null, est.wind), 'coach', 'wind', w), ' with wind'); top.append(side);
    body.append(lead, top);
    if (est.since_min != null) {
      const s = el('div', 'fl-since'), l = el('span'), d = el('small');
      l.append('Since this block began ', mark(el('span', 'fl-k', fDay(P(est.since_date))), 'coach', null, w, 'formatted'));
      d.append('Was ', mark(el('span', null, est.since_calm), 'coach', 'since_calm', w), ' · FTP ', mark(el('span', null, String(est.since_ftp_w)), 'coach', 'since_ftp_w', w), ' to ', mark(el('span', null, est.ftp_w + ' W'), 'coach', 'ftp_w', w), ' · 5K ', mark(el('span', null, est.since_fivek), 'coach', 'since_fivek', w), ' to ', mark(el('span', null, est.fivek), 'coach', 'fivek', w));
      const g = el('span', gain); g.append(mark(el('b', null, delta(est.since_min)), 'coach', null, w, 'formatted'));
      s.append(l, g, d); body.append(s);
    }
    const row = (k, v, cls) => { const r = el('div', 'fl-row' + (cls ? ' ' + cls : '')); r.append(k, v); return r; };
    // the windy day drawn against every cutoff (the athlete, Dec 2, 2026, picked "B. Race day timeline" from four looks): one bar
    // from the start to the last cutoff, a dashed line at each cutoff, and the room to spare under it (RULES 10)
    const cuts = kind('finish_cut').slice().sort((x, y) => x.order - y.order), end = Math.max(0, ...cuts.map((c) => c.cut_min || 0));
    if (cuts.length && end && est.w_bike_end != null) {
      body.append(el('p', 'ck-eyebrow fl-eb', 'Your windy day against the cutoffs'));
      const pc = (m) => `${Math.min(100, m / end * 100).toFixed(2)}%`, tl = el('div', 'fl-tl');
      tl.setAttribute('role', 'img'); tl.setAttribute('aria-label', `Windy day: swim ${est.swim}, bike ${est.bike_wind}, run ${est.run}, finish ${est.wind}. ` + cuts.map((c) => `${c.leg === 'run' ? 'finish' : c.leg} cutoff ${c.cut}, ${c.spare} to spare`).join('; '));
      tl.append(el('div', 'fl-trk'));
      const seg = (cls, from, to, f) => { const s = el('i', 'fl-seg ' + cls); s.style.left = pc(from); s.style.width = pc(to - from);
        s.setAttribute('data-source', 'coach'); s.setAttribute('data-field', f); s.setAttribute('data-where', w); s.setAttribute('data-derived', 'position'); s.setAttribute('data-rule', 'finishline.js: left and width = minutes / the last cutoff'); tl.append(s); };
      seg('fl-swim', 0, est.w_swim_end, 'w_swim_end'); seg('fl-bike', est.w_bike_start, est.w_bike_end, 'w_bike_end'); seg('fl-run', est.w_run_start, est.wind_min, 'wind_min');
      cuts.forEach((c, n) => { const cw = `kind=finish_cut&leg=${c.leg}`, x = el('div', 'fl-cut' + (n === cuts.length - 1 ? ' fl-cut-last' : '')), s = el('span');
        x.style.left = n === cuts.length - 1 ? 'calc(100% - 2px)' : pc(c.cut_min);
        s.append(({ swim: 'Swim', bike: 'Bike', run: 'Finish' }[c.leg] || c.leg) + ' ', mark(el('span', null, c.cut), 'coach', 'cut', cw)); x.append(s); tl.append(x); });
      const lbl = (name, f, at) => { const l = el('span', 'fl-lbl'); l.style.left = pc(at); l.append(name + ' ', mark(el('span', null, est[f]), 'coach', f, w)); tl.append(l); };
      lbl('Swim', 'swim', 0); lbl('Bike', 'bike_wind', (est.w_bike_start + est.w_bike_end) / 2 - end * 0.09); lbl('Run', 'run', (est.w_run_start + est.wind_min) / 2 - end * 0.08);
      body.append(tl);
      const g = el('div', 'fl-cells');
      for (const c of cuts) {
        const cw = `kind=finish_cut&leg=${c.leg}`, leg = { swim: 'Swim', bike: 'Bike', run: 'Finish' }[c.leg] || c.leg;
        const x = el('div', 'fl-cell'); x.append(el('span', 'fl-cell-k', leg), mark(el('b', c.tightest ? 'fl-tight' : 'fl-ok', c.spare), 'coach', 'spare', cw), el('small', null, 'to spare')); g.append(x);
      }
      body.append(g);
    }
    const levers = kind('finish_lever').slice().sort((a, b) => a.order - b.order);
    if (levers.length) {
      body.append(el('p', 'ck-eyebrow fl-eb', 'What moves it most'));
      const most = Math.max(...levers.map((l) => l.save_min || 0)) || 1;
      for (const l of levers) {
        const lw = `kind=finish_lever&key=${l.key}`, k = el('span');
        k.append(mark(el('span', null, l.label), 'coach', 'label', lw), ' ', mark(el('span', 'fl-k', l.change), 'coach', 'change', lw));
        const save = l.save_min >= 1 ? String(Math.round(l.save_min)) : window.CX.fixed(l.save_min, 1);
        const v = el('span'); v.append('−', mark(el('b', null, save), 'coach', 'save_min', lw), ' min');
        const r = row(k, v, 'fl-lever'), tr = el('div', 'fl-track'), fill = el('i');
        fill.style.width = `${Math.max(2, (l.save_min || 0) / most * 100)}%`;
        fill.setAttribute('data-source', 'coach'); fill.setAttribute('data-field', 'save_min'); fill.setAttribute('data-where', lw); fill.setAttribute('data-derived', 'width'); fill.setAttribute('data-rule', 'finishline.js: width = minutes saved / the largest');
        tr.append(fill); r.append(tr); body.append(r);
      }
    }
    const src = el('p', 'fl-src'); src.append('Estimated from FTP ', mark(el('span', null, est.ftp_w + ' W'), 'coach', 'ftp_w', w), ' (', fDay(P(est.ftp_date)), '), 5K ', mark(el('span', null, est.fivek), 'coach', 'fivek', w), ' (', fDay(P(est.fivek_date)), '), swim ', mark(el('span', null, est.swim100), 'coach', 'swim100', w), ' /100 yd, ', mark(el('span', null, String(est.weight_lb)), 'coach', 'weight_lb', w), ' lb, with ', mark(el('span', null, String(est.t_min)), 'coach', 't_min', w), ' min of transitions. A model, not a goal.');
    body.append(src);
    card.append(head, body);
  }
  window.CX.renderFinish = renderFinish;
})();
