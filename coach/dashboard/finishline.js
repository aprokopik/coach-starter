// Finish line on the Season tab (alpha finish_line, 6.191.0; the athlete picked it Dec 2, 2026, "A and B", from three proposals
// rendered on the real page): the next A race triathlon if raced today, every cutoff's margin, and what moves the
// time most. It lives as one line inside the Next race card (the athlete, Dec 2, 2026, picked "B. Inside Next race" from four
// placements); a tap opens the full card under it. The line and the card show the change since the block began.
// coach/tools/finish_line.py writes the rows (finish_est, finish_cut, finish_lever) from coach/engine/finish_line.json;
// the page only draws them. season.js renderRaces calls CX.renderFinish.
// All A races (6.193.0; the athlete, Dec 3, 2026: "Id like finishline to be a utility used for all A series races", and he picked
// "B. List of A races"): the opened card lists every A race with a model, each bar its slower day against its finish cutoff
// (a triathlon's bar split by sport: the athlete, Dec 4, 2026, "I still like thag sport break down though for the tri s"); a tap on
// a race opens its full card, and "All A races" goes back.
// Its own card (6.195.0; the athlete, Dec 4, 2026, on the live page: the line inside Next race "feels too much the same but different
// from next race on today and could be confusing to users to actually select eagleman", then "If in its own card il like to
// see the defult state smaller"): the card sits under the Season summary buttons and the Next race card carries no Finish
// line, so it matches Today. Default is one short line per A race (name, date, time today, margin to the cutoff); the bars
// and the full day show after a tap on a race.
// A summary button (6.197.0; the athlete, Dec 4, 2026: "finishline should replace this blocks goals tab as this is the same information
// as on the fitness tab but does nto looks as good anymore"): the card of its own is gone; Finish line is the first of the
// Season summary buttons, in the place of Current block (block.js still draws that card on Fitness), folded until tapped like
// the others. With the switch off the Current block button stays.
// B races (6.205.0; the athlete, Dec 4, 2026: "Include B races in finish line", and he picked "One list by date" and, for the century,
// "From my FTP, flat course"): the list holds every A and B race with a model in date order, each row a tile filled across in its tier colour
// (A Diamond, B Gold, the race tier colours; the athlete, Dec 5, 2026: "Lets drop the A/B and just color code the strip", then "Fill color horizontally, look like apple"); a ride with a time limit opens as riding time against the cutoff, with the
// time left for stops and the speed the cutoff needs beside his own. "All races" goes back.
// Registered C races (6.206.0; the athlete, Dec 6, 2026: "throw in any C-tier races that we're signed up for and put them in silver"):
// a C race he is registered for joins the list as a Silver tile; a road run opens as his 5K carried to the distance.
(function () {
  const A = () => window.CX.app;
  let pick = null;  // module state: the redraw wipes anything kept on the page
  const short = (n) => String(n).replace('IRONMAN 70.3 ', '').replace(/\s*\(.*\)$/, '');
  const setMark = (n, f, w, how, rule) => { n.setAttribute('data-source', 'coach'); n.setAttribute('data-field', f); n.setAttribute('data-where', w); n.setAttribute('data-derived', how); n.setAttribute('data-rule', rule); return n; };
  // "+10" gained reads "−10 min" (faster), a loss "+3 min"
  const delta = (m) => (m > 0 ? '−' : m < 0 ? '+' : '') + Math.abs(m) + ' min';
  function renderFinish() {
    const { $, el, kind, mark, ruleSpan, alpha, icon, fDay, P } = A();
    const card = $('r-fl'); if (!card) return;
    const ests = kind('finish_est').slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let est = ests[0];
    const on = !!(alpha('finish_line') && est);
    // the Finish line button takes the Current block button's place (its goals card is also on Fitness)
    const bFl = $('r-st-fl'), bBk = $('r-st-bk'), pBk = $('r-p-block');
    if (bFl && bBk) { bFl.hidden = !on; bBk.hidden = on; if (on && pBk) pBk.hidden = true; }
    card.hidden = !on;
    if (!on) return;
    const gain = est.since_min != null ? (est.since_min >= 0 ? 'fl-ok' : 'fl-tight') : '';
    card.replaceChildren();
    const head = el('div', 'fl-cap'), h = el('h2', 'ck-vh', 'Finish line'); h.id = 'r-fl-h';  // the button above already says Finish line
    const body = el('div', 'fl-body');
    const many = ests.length > 1, chosen = many ? ests.find((e) => e.race_id === pick) : est;
    if (!chosen) {
      // caption: the athlete, Dec 4, 2026, "Just 'if raced today'"
      // the list: every A and B race if raced today, its slower day against its finish cutoff
      head.append(h, el('span', 'ck-sub', 'If raced today'));
      for (const e of ests) {
        const ew = `kind=finish_est&race_id=${e.race_id}`, b = el('button', 'fl-ar'); b.type = 'button';
        b.addEventListener('click', () => { pick = e.race_id; if (window.CX.holdSpot) window.CX.holdSpot(() => $('r-st-fl'), renderFinish); else renderFinish(); });
        const nm = el('span', 'fl-ar-n'), sub = el('small'); if (e.tier) { b.classList.add('fl-tier'); b.setAttribute('data-tier', e.tier); setMark(b, 'tier', ew, 'colour', 'finishline.js: the tile fills with the race tier colour, A Diamond, B Gold'); }
        nm.append(mark(el('b', null, short(e.race)), 'coach', null, ew, 'formatted'), sub);
        const tm = el('span', 'fl-ar-t'); tm.append(mark(el('b', null, e.calm), 'coach', 'calm', ew), icon('chevron', 'ck-chev'));
        const sp = el('span', e.over ? 'fl-tight' : 'fl-ok'); sp.append(mark(el('span', null, e.spare), 'coach', 'spare', ew), e.over ? ' over' : ' inside');
        sub.append(mark(el('span', null, fDay(P(e.date))), 'coach', null, ew, 'formatted'), ' · ', sp, ' ', mark(el('span', null, e.cut), 'coach', 'cut', ew), ' cutoff');
        b.setAttribute('aria-label', `${e.tier ? e.tier + ' race, ' : ''}${short(e.race)}: ${e.calm} today, ${e.spare} ${e.over ? 'over' : 'inside'} the ${e.cut} cutoff on the slower day. Open the full day`);
        b.append(nm, tm); body.append(b);
      }
      card.append(head, body); return;
    }
    est = chosen;
    const w = `kind=finish_est&race_id=${est.race_id}`, cw0 = `kind=finish_cut&race_id=${est.race_id}`;
    const sub = mark(el('span', 'ck-sub', fDay(P(est.date))), 'coach', null, w, 'formatted'); head.append(h, sub);
    if (many) {
      const back = el('button', 'fl-back'); back.type = 'button'; back.append(icon('chevron', 'ck-chev'), 'All races');
      back.addEventListener('click', () => { pick = null; if (window.CX.holdSpot) window.CX.holdSpot(() => $('r-st-fl'), renderFinish); else renderFinish(); }); body.append(back);
    }
    const lead = el('p', 'fl-lead'); lead.append(est.sport === 'ride' ? 'If you rode ' : est.sport === 'run' ? 'If you ran ' : 'If you raced ', mark(el('span', null, String(est.race).replace(/\s*\(.*\)$/, '')), 'coach', null, w, 'formatted'), ' today');
    const top = el('div', 'fl-top');
    top.append(mark(el('span', 'fl-big', est.calm), 'coach', 'calm', w));
    const side = el('span', 'fl-side'); if (est.sport === 'run') side.append(est.lo_label || 'from your 5K'); else side.append(est.lo_label || 'calm day', el('br'), mark(el('span', null, est.wind), 'coach', 'wind', w), ' ' + (est.hi_label || 'with wind')); top.append(side);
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
    const mine = (r) => !r.race_id || r.race_id === est.race_id;
    if (est.sport === 'trail') {
      // a trail race has one cutoff and no legs: the hard fade day against it, then the pace the cutoff needs beside his own
      const span = Math.max(est.cut_min, est.wind_min), pc = (m) => `${(m / span * 100).toFixed(2)}%`, tl = el('div', 'fl-tl');
      body.append(el('p', 'ck-eyebrow fl-eb', 'A hard fade against the cutoff'));
      tl.setAttribute('role', 'img'); tl.setAttribute('aria-label', `Hard fade day ${est.wind}; finish cutoff ${est.cut}, ${est.spare} ${est.over ? 'over' : 'to spare'}`);
      const s = el('i', 'fl-seg fl-one fl-trail'); s.style.left = '0'; s.style.width = pc(est.wind_min);
      if (est.over) s.style.background = `linear-gradient(90deg, var(--o-trail) ${pc(est.cut_min)}, var(--ck-watch) ${pc(est.cut_min)})`;
      const x = el('div', 'fl-cut fl-cut-last'), xs = el('span'); x.style.left = est.over ? pc(est.cut_min) : 'calc(100% - 2px)';
      xs.append('Finish ', mark(el('span', null, est.cut), 'coach', 'cut', w)); x.append(xs);
      const l = el('span', 'fl-lbl'); l.style.left = '0'; l.append('Hard fade ', mark(el('span', null, est.wind), 'coach', 'wind', w), ' · ');
      const sp = el('span', est.over ? 'fl-tight' : 'fl-ok'); sp.append(mark(el('b', null, est.spare), 'coach', 'spare', w), est.over ? ' over' : ' to spare'); l.append(sp);
      tl.append(el('div', 'fl-trk'), setMark(s, 'wind_min', w, 'position', 'finishline.js: width = minutes / the longer of the cutoff and the slower day'), x, l); body.append(tl);
      body.append(el('p', 'ck-eyebrow fl-eb', 'Pace per effort km, whole day'));
      const g = el('div', 'fl-cells');
      const cell = (k, f, cls, note) => { const c = el('div', 'fl-cell'); c.append(el('span', 'fl-cell-k', k), mark(el('b', cls, est[f]), 'coach', f, w), el('small', null, note)); g.append(c); };
      cell('Cutoff needs', 'need_pace', '', 'or faster'); cell('Steady day', 'pace', est.calm_min <= est.cut_min ? 'fl-ok' : 'fl-tight', 'yours'); cell('Hard fade', 'pace_fade', est.over ? 'fl-tight' : 'fl-ok', 'yours');
      body.append(g);
      const src = el('p', 'fl-src'); src.append('Estimated from ', mark(el('span', null, est.ref), 'coach', 'ref', w), ' (', fDay(P(est.ref_date)), '): ', mark(el('span', null, est.ref_finish), 'coach', 'ref_finish', w), ' over ', mark(el('span', null, String(est.ref_effort_km)), 'coach', 'ref_effort_km', w), ' effort km, carried to ', mark(el('span', null, String(est.effort_km)), 'coach', 'effort_km', w), ' effort km (', mark(el('span', null, est.course_src), 'coach', 'course_src', w), '). An effort km is a km plus 1 for every 100 m climbed. Aid stops and night are in the pace. A model, not a goal.');
      body.append(src); card.append(head, body); return;
    }
    if (est.sport === 'run') {
      // a road run with a time limit (6.206.0, registered C races): one estimate from his 5K against the cutoff
      const pc = (m) => `${(m / Math.max(est.cut_min, est.wind_min) * 100).toFixed(2)}%`, tl = el('div', 'fl-tl');
      body.append(el('p', 'ck-eyebrow fl-eb', 'Your run against the cutoff'));
      tl.setAttribute('role', 'img'); tl.setAttribute('aria-label', `Run ${est.calm}; finish cutoff ${est.cut}, ${est.spare} ${est.over ? 'over' : 'to spare'}`);
      const s = el('i', 'fl-seg fl-one fl-run'); s.style.left = '0'; s.style.width = pc(est.wind_min);
      if (est.over) s.style.background = `linear-gradient(90deg, var(--ck-run) ${pc(est.cut_min)}, var(--ck-watch) ${pc(est.cut_min)})`;
      const x = el('div', 'fl-cut fl-cut-last'), xs = el('span'); x.style.left = est.over ? pc(est.cut_min) : 'calc(100% - 2px)';
      xs.append('Finish ', mark(el('span', null, est.cut), 'coach', 'cut', w)); x.append(xs);
      const l = el('span', 'fl-lbl'); l.style.left = '0'; l.append('Run ', mark(el('span', null, est.calm), 'coach', 'calm', w), ' · ');
      const sp = el('span', est.over ? 'fl-tight' : 'fl-ok'); sp.append(mark(el('b', null, est.spare), 'coach', 'spare', w), est.over ? ' over' : ' to spare'); l.append(sp);
      tl.append(el('div', 'fl-trk'), setMark(s, 'wind_min', w, 'position', 'finishline.js: width = minutes / the longer of the cutoff and the slower day'), x, l); body.append(tl);
      body.append(el('p', 'ck-eyebrow fl-eb', 'Pace per mile'));
      const g = el('div', 'fl-cells');
      const cell = (k, f, cls, note) => { const c = el('div', 'fl-cell'); c.append(el('span', 'fl-cell-k', k), mark(el('b', cls, est[f]), 'coach', f, w), el('small', null, note)); g.append(c); };
      cell('Cutoff needs', 'need_pace', '', 'or faster'); cell('Your pace', 'pace', est.over ? 'fl-tight' : 'fl-ok', 'if raced'); cell('Your 5K', 'fivek', '', fDay(P(est.fivek_date)));
      body.append(g);
      const src = el('p', 'fl-src'); src.append('Estimated from your 5K ', mark(el('span', null, est.fivek), 'coach', 'fivek', w), ' (', fDay(P(est.fivek_date)), '), carried to ', mark(el('span', null, window.CX.fixed(est.miles, 1) + ' mi'), 'coach', 'miles', w), ' by the standard distance rule, raced fresh. A model, not a goal.');
      body.append(src); card.append(head, body); return;
    }
    if (est.sport === 'ride') {
      // a ride with a time limit: windy day riding time against the cutoff; what is left is the time for stops
      const pc = (m) => `${(m / Math.max(est.cut_min, est.wind_min) * 100).toFixed(2)}%`, tl = el('div', 'fl-tl');
      body.append(el('p', 'ck-eyebrow fl-eb', 'A windy day against the cutoff'));
      tl.setAttribute('role', 'img'); tl.setAttribute('aria-label', `Windy day ${est.wind} riding; finish cutoff ${est.cut}, ${est.spare} ${est.over ? 'over' : 'left for stops'}`);
      const s = el('i', 'fl-seg fl-one fl-bike'); s.style.left = '0'; s.style.width = pc(est.wind_min);
      if (est.over) s.style.background = `linear-gradient(90deg, var(--ck-bike) ${pc(est.cut_min)}, var(--ck-watch) ${pc(est.cut_min)})`;
      const x = el('div', 'fl-cut fl-cut-last'), xs = el('span'); x.style.left = est.over ? pc(est.cut_min) : 'calc(100% - 2px)';
      xs.append('Finish ', mark(el('span', null, est.cut), 'coach', 'cut', w)); x.append(xs);
      const l = el('span', 'fl-lbl'); l.style.left = '0'; l.append('Windy ', mark(el('span', null, est.wind), 'coach', 'wind', w), ' riding · ');
      const sp = el('span', est.over ? 'fl-tight' : 'fl-ok'); sp.append(mark(el('b', null, est.spare), 'coach', 'spare', w), est.over ? ' over' : ' left for stops'); l.append(sp);
      tl.append(el('div', 'fl-trk'), setMark(s, 'wind_min', w, 'position', 'finishline.js: width = minutes / the longer of the cutoff and the slower day'), x, l); body.append(tl);
      body.append(el('p', 'ck-eyebrow fl-eb', 'Speed, riding time only'));
      const g = el('div', 'fl-cells');
      const cell = (k, f, cls, note) => { const c = el('div', 'fl-cell'); c.append(el('span', 'fl-cell-k', k), mark(el('b', cls, window.CX.fixed(est[f], 1)), 'coach', f, w), el('small', null, note)); g.append(c); };
      cell('Cutoff needs', 'need_mph', '', 'mph or more'); cell('Calm day', 'mph', est.calm_min <= est.cut_min ? 'fl-ok' : 'fl-tight', 'mph, yours'); cell('Windy day', 'mph_wind', est.over ? 'fl-tight' : 'fl-ok', 'mph, yours');
      body.append(g);
      const src = el('p', 'fl-src'); src.append('Estimated from FTP ', mark(el('span', null, est.ftp_w + ' W'), 'coach', 'ftp_w', w), ' (', fDay(P(est.ftp_date)), ') ridden at ', mark(el('span', null, est.share_pct + '%'), 'coach', 'share_pct', w), ' on a flat course, the same bike model as the triathlons. Riding time only, stops are not in it.');
      if (est.ref) src.append(' Check: your ', mark(el('span', null, short(est.ref)), 'coach', null, w, 'formatted'), ' (', fDay(P(est.ref_date)), ') was ', mark(el('span', null, window.CX.fixed(est.ref_mph, 1) + ' mph'), 'coach', 'ref_mph', w), est.ref_ft ? ' over ' : '', est.ref_ft ? mark(el('span', null, est.ref_ft + ' ft'), 'coach', 'ref_ft', w) : '', est.ref_ft ? ' of climb' : '', '; this course is flat.');
      src.append(' A model, not a goal.');
      body.append(src); card.append(head, body); return;
    }
    const cuts = kind('finish_cut').filter(mine).sort((x, y) => x.order - y.order), end = Math.max(0, ...cuts.map((c) => c.cut_min || 0));
    if (cuts.length && end && est.w_bike_end != null) {
      body.append(el('p', 'ck-eyebrow fl-eb', 'Your windy day against the cutoffs'));
      const pc = (m) => `${Math.min(100, m / end * 100).toFixed(2)}%`, tl = el('div', 'fl-tl');
      tl.setAttribute('role', 'img'); tl.setAttribute('aria-label', `Windy day: swim ${est.swim}, bike ${est.bike_wind}, run ${est.run}, finish ${est.wind}. ` + cuts.map((c) => `${c.leg === 'run' ? 'finish' : c.leg} cutoff ${c.cut}, ${c.spare} to spare`).join('; '));
      tl.append(el('div', 'fl-trk'));
      const seg = (cls, from, to, f) => { const s = el('i', 'fl-seg ' + cls); s.style.left = pc(from); s.style.width = pc(to - from);
        s.setAttribute('data-source', 'coach'); s.setAttribute('data-field', f); s.setAttribute('data-where', w); s.setAttribute('data-derived', 'position'); s.setAttribute('data-rule', 'finishline.js: left and width = minutes / the last cutoff'); tl.append(s); };
      seg('fl-swim', 0, est.w_swim_end, 'w_swim_end'); seg('fl-bike', est.w_bike_start, est.w_bike_end, 'w_bike_end'); seg('fl-run', est.w_run_start, est.wind_min, 'wind_min');
      cuts.forEach((c, n) => { const cw = `${cw0}&leg=${c.leg}`, x = el('div', 'fl-cut' + (n === cuts.length - 1 ? ' fl-cut-last' : '')), s = el('span');
        x.style.left = n === cuts.length - 1 ? 'calc(100% - 2px)' : pc(c.cut_min);
        s.append(({ swim: 'Swim', bike: 'Bike', run: 'Finish' }[c.leg] || c.leg) + ' ', mark(el('span', null, c.cut), 'coach', 'cut', cw)); x.append(s); tl.append(x); });
      const lbl = (name, f, at) => { const l = el('span', 'fl-lbl'); l.style.left = pc(at); l.append(name + ' ', mark(el('span', null, est[f]), 'coach', f, w)); tl.append(l); };
      lbl('Swim', 'swim', 0); lbl('Bike', 'bike_wind', (est.w_bike_start + est.w_bike_end) / 2 - end * 0.09); lbl('Run', 'run', (est.w_run_start + est.wind_min) / 2 - end * 0.08);
      body.append(tl);
      const g = el('div', 'fl-cells');
      for (const c of cuts) {
        const cw = `${cw0}&leg=${c.leg}`, leg = { swim: 'Swim', bike: 'Bike', run: 'Finish' }[c.leg] || c.leg;
        const x = el('div', 'fl-cell'); x.append(el('span', 'fl-cell-k', leg), mark(el('b', c.tightest ? 'fl-tight' : 'fl-ok', c.spare), 'coach', 'spare', cw), el('small', null, 'to spare')); g.append(x);
      }
      body.append(g);
    }
    const levers = kind('finish_lever').filter(mine).sort((a, b) => a.order - b.order);
    if (levers.length) {
      body.append(el('p', 'ck-eyebrow fl-eb', 'What moves it most'));
      const most = Math.max(...levers.map((l) => l.save_min || 0)) || 1;
      for (const l of levers) {
        const lw = `kind=finish_lever&race_id=${est.race_id}&key=${l.key}`, k = el('span');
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
