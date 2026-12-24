// Regroup a cut-down lift day (alpha regroup_cut; the athlete, Dec 23, 2026: "when you cut down a workout such as today ... ways to
// superset or reconfigure the workout based off of what it's cut down to". The day had pull-ups and cable crunch, and the
// page showed "Warm-up: pull-ups", then "Block 3: cable crunch", each lift alone in the block it had in the full routine).
// CX.liftRegroup(blocks, ex, shown, stations) -> [{...block, ex: [lifts shown], regrouped?}] in the order to draw.
//   blocks    the routine's lift_block rows in order (plus Extra time X and Other O, which pass through as they are)
//   ex        the model's lifts; shown(e) says whether a lift is on the page today
//   stations  {exercise id: station} (profile.json lift_stations through coach.json lift_station rows)
// A full day draws exactly as the routine says. When any block lost lifts (busy version, less time, the Day A / Day B list,
// a pause), the blocks left with one lift pair up, in order, into supersets of up to three, never two lifts from one
// station (RULES: one station per superset, lifts.py stations); the warm-up keeps its name only while nothing was cut from
// it; the blocks number 1, 2, 3 again; the finisher stays last under its own name. A merged block's note names its lifts and
// keeps the longest "between rounds" rest of the blocks it came from, or REST_S (the rest timer's block rest) when none had one.
// Guard: coach/tests/test_regroup.py.
(function () {
  const CX = (window.CX = window.CX || {});
  const REST_S = 90;
  const fin = (b) => /^finisher/i.test(b.label || ''), warm = (b) => /^warm/i.test(b.label || '');
  const plain = (b) => !b.typed && b.block !== 'X' && b.block !== 'O';
  const rest = (n) => { const x = /(\d+(?:\.\d+)?)\s*(s|sec|min)\w*\b[^,{]*between rounds/i.exec(String(n || '')); return x ? Math.round(+x[1] * (/^min/i.test(x[2]) ? 60 : 1)) : 0; };
  const short = (e) => String(e.name || e.ex).replace(/ \(.+\)$|, .+$/, '');
  const suffix = (n) => (n >= 3 ? ' · tri-set' : n === 2 ? ' · superset' : '');
  CX.liftRegroup = (blocks, ex, shown, stations) => {
    const st = stations || {};
    const rows = blocks.map((b) => ({ b, all: ex.filter((e) => e.block === b.block && !e.extra_time && !e.typed), show: ex.filter((e) => e.block === b.block && shown(e)) }));
    if (!rows.some((r) => plain(r.b) && r.all.length && r.show.length < r.all.length)) return rows.map((r) => ({ ...r.b, ex: r.show }));
    // a lone lift: a plain block (not the finisher) down to one lift; an uncut one-lift warm-up stays the warm-up
    const lone = (r) => plain(r.b) && !fin(r.b) && r.show.length === 1 && !(warm(r.b) && r.all.length === 1);
    const clash = (g, e) => { const s = st[e.id || e.ex]; return !!s && g.ex.some((x) => st[x.id || x.ex] === s); };
    const out = [];
    for (const r of rows) {
      if (!r.show.length) continue;
      if (!lone(r)) { out.push({ ...r.b, ex: r.show, cut: r.show.length < r.all.length }); continue; }
      const e = r.show[0], g = out.find((x) => x.pool && x.ex.length < 3 && !clash(x, e));
      if (g) { g.ex.push(e); g.src.push(r.b); } else out.push({ ...r.b, ex: [e], pool: true, src: [r.b] });
    }
    // the finisher (and Extra time, Other) after every numbered block
    const tail = (b) => fin(b) || !plain(b), main = out.filter((b) => !tail(b)), end = out.filter(tail);
    let n = 0;
    return [...main, ...end].map((b) => {
      const { pool, src, cut, ...g } = b;
      if (!plain(b) || fin(b)) return g;
      if (warm(b) && !pool && !cut) return g; // an uncut warm-up keeps its name
      n += 1;
      if (pool && src.length > 1) { // lifts from different blocks, now one superset
        const s = Math.max(0, ...src.map((x) => rest(x.note))) || REST_S, names = b.ex.map(short);
        return { ...g, label: `Block ${n}${suffix(b.ex.length)}`, note: `${names[0]}, then ${names.slice(1).map((t) => t.charAt(0).toLowerCase() + t.slice(1)).join(', then ')} · ~${s} s between rounds`, regrouped: true };
      }
      const kind = /( · (?:tri-set|superset|circuit))$/.exec(b.label || ''), note = warm(b) ? '' : b.note; // a cut warm-up's note is about the order it set
      return { ...g, label: `Block ${n}${pool ? '' : kind ? kind[1] : ''}`, note, regrouped: true }; // lifts.js labelTxt matches the word to the lifts shown
    });
  };
})();
