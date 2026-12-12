// Chart crash guard (6.234.1; the athlete, Dec 10, 2026: "The app is crashing whenever i select weight under health"; his screen
// recording showed Body fat % and BMI open, then Weight turned the screen black and Safari said "A problem repeatedly
// occurred"). The phone's browser killed the page while the Weight chart drew, so no error was ever recorded. charts.js now
// notes each chart before it draws and clears the note after two painted frames; a note left at the next open is a strike.
// Opens Health > Body > Weight at 390 px four ways and checks:
//   1. a normal open draws the full chart (plan band, dashed target box, deficit strip) and leaves no note behind (no false strike)
//   2. one strike for "weight" (a note left by a page that died): the chart draws plain (no band, box or strip) with a sentence
//   3. two strikes: the chart is paused with a sentence and no svg
//   4. the open record carries the strike and the tap before the crash (openlog.js prev_crash, crash)
//   5. 24 Health metric taps do not build up live nodes (6.237.0: old panels let go)
// node crashguard.js [index.html]; exit 1 on a failure. A safe_push.py page check.
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = [];
  const open = async (seed) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });
    const p = await ctx.newPage(); p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    // a page that died: the note charts.js leaves while a chart draws, and the last tap openlog.js keeps
    if (seed) await p.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, seed);
    await p.goto(file); await p.waitForTimeout(1500);
    await p.evaluate(() => window.CX.show('goals', true)); await p.waitForTimeout(600);
    await p.evaluate(() => { const b = document.getElementById('hp-seg-body'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); });
    await p.waitForTimeout(400);
    await p.click('#hp-m-weight'); await p.waitForTimeout(800);
    const r = await p.evaluate(() => { const box = document.getElementById('c-weight'); const svg = box && box.querySelector('svg');
      return { box: !!box, svg: !!svg, dashBox: svg ? [...svg.querySelectorAll('rect')].some((e) => e.getAttribute('stroke-dasharray') === '3 3') : false,
        paths: svg ? svg.querySelectorAll('path').length : 0, strip: svg ? [...svg.querySelectorAll('rect')].some((e) => e.getAttribute('rx') === '2') : false,
        note: box ? [...box.querySelectorAll('.ck-note')].map((n) => n.textContent).join(' | ') : '',
        left: localStorage.getItem('cx-chart-drawing'), crash: window.CKC.crash }; });
    return { p, ctx, r };
  };
  const crumb = (n) => ({ 'cx-chart-crash': n > 1 ? { weight: { n: n - 1, t: Date.now(), step: 'paint' } } : {}, 'cx-chart-drawing': { keys: ['weight'], step: 'paint', at: new Date().toISOString() },
    'cx-ol-lasttap': { at: new Date().toISOString(), ms: 9000, tap: 'hp-m-weight' } });
  // 1. normal open
  let o = await open(null);
  if (!o.r.svg || !o.r.dashBox) bad.push('normal open: the full Weight chart did not draw (svg ' + o.r.svg + ', target box ' + o.r.dashBox + ')');
  if (/Simple view|paused/.test(o.r.note)) bad.push('normal open: a crash sentence showed with no strike: ' + o.r.note);
  await o.p.waitForTimeout(400);
  const left = await o.p.evaluate(() => localStorage.getItem('cx-chart-drawing'));
  if (left) bad.push('normal open: the drawing note was not cleared after paint (a false strike at the next open): ' + left);
  // 6. Weight's calcs answered in the page (6.238.1): dash.data gives weight_trend and the scorecard weight row itself
  const loc = await o.p.evaluate(() => { const w = dash.data('weight_trend'), s = dash.data('scorecard');
    return { local: !!dash.data.cgLocal, wt: w.status === 'ok' && Array.isArray(w.data) && w.data.length > 5 && w.data.every((r) => r.date && typeof r.avg7 === 'number'),
      sc: s.status === 'ok' && Array.isArray(s.data) && s.data.some((r) => r.goal === 'weight' && typeof r.value === 'number' && r.status_text) }; });
  if (!loc.local || !loc.wt || !loc.sc) bad.push('page calcs: weight_trend/scorecard not answered in the page: ' + JSON.stringify(loc));
  await o.ctx.close();
  // 5. no build up (6.237.0; the athlete, Dec 11, 2026: the page died after a few Health taps, on other tabs and on first load): 24
  // metric taps keep the page's live node count flat once old panels are let go (before, about 400 nodes stayed per tap)
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' }); const p = await ctx.newPage(); const c = await ctx.newCDPSession(p);
    await p.goto(file); await p.waitForTimeout(1500); await p.evaluate(() => window.CX.show('goals', true)); await p.waitForTimeout(600);
    await p.evaluate(() => { const x = document.getElementById('hp-seg-body'); if (x && x.getAttribute('aria-expanded') !== 'true') x.click(); }); await p.waitForTimeout(400);
    const nodes = async () => { await c.send('HeapProfiler.collectGarbage'); await c.send('Performance.enable'); return (await c.send('Performance.getMetrics')).metrics.find((m) => m.name === 'Nodes').value; };
    const n0 = await nodes(); const ids = ['hp-m-weight', 'hp-m-lean', 'hp-m-bmi', 'hp-m-bf'];
    // a finger scroll (touchmove) ends each tap's 0.6 s hold, as on the phone
    for (let i = 0; i < 24; i++) { await p.evaluate((id) => { const e = document.getElementById(id); if (e) e.click(); window.dispatchEvent(new Event('touchmove')); }, ids[i % 4]); await p.waitForTimeout(250); }
    await p.waitForTimeout(800); const n1 = await nodes();
    if (n1 - n0 > 1500) bad.push('build up: 24 Health taps kept ' + (n1 - n0) + ' more live nodes (old panels not let go)');
    await ctx.close(); }
  // 2. one strike
  o = await open(crumb(1));
  if (!(o.r.crash.map.weight && o.r.crash.map.weight.n === 1)) bad.push('one strike: CKC.crash has no weight strike: ' + JSON.stringify(o.r.crash));
  if (!o.r.svg) bad.push('one strike: no plain chart drawn');
  if (o.r.dashBox || o.r.strip) bad.push('one strike: the plain chart still has the target box or deficit strip');
  if (!/Simple view/.test(o.r.note)) bad.push('one strike: no sentence says the view is simple: ' + o.r.note);
  // 4. the open record names the crash (openlog saves at 10 s)
  await o.p.waitForTimeout(10500);
  const rec = await o.p.evaluate(async () => { const db = await window.claude.use('db'); const d = await db.doc('open_log/' + new Date().toISOString().slice(0, 10)).get(); const v = d && d.exists ? d.data() : null;
    const opens = v ? (typeof v.opens === 'string' ? JSON.parse(v.opens) : v.opens) : []; return opens[opens.length - 1] || null; });
  if (!rec || !rec.prev_crash || rec.prev_crash.tap !== 'hp-m-weight') bad.push('open record: no prev_crash with the Weight tap: ' + JSON.stringify(rec && rec.prev_crash));
  if (!rec || !rec.crash || !rec.crash.strikes || !rec.crash.strikes.weight) bad.push('open record: no chart strike for weight: ' + JSON.stringify(rec && rec.crash));
  await o.ctx.close();
  // 3. two strikes
  o = await open(crumb(2));
  if (o.r.svg) bad.push('two strikes: the chart still drew');
  if (!/paused/.test(o.r.note)) bad.push('two strikes: no sentence says the chart is paused: ' + o.r.note);
  await o.ctx.close();
  await b.close();
  if (bad.length) { console.log('crashguard: ' + bad.length + ' failure(s)\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('crashguard: ok (full chart on a normal open with no note left; plain after one strike; paused after two; open record names the tap and chart)');
})();
