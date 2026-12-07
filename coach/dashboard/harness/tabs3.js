// Three tabs (tabs3.js, alpha three_tabs, 6.198.0). Opens the page with ?tabs=3 (build.py holds every other check on the
// seven tab page) and walks the three homes: the bar shows Today, Plan, Progress; Check-ins due opens the Morning check-in,
// the surveys and Rate a session on Today and a survey's Start asks its first question there; the This week so far circles
// open and close their panel; Lift, Fitness, Health and Finish line open one tap in with a back button; Plan pages weeks;
// Records opens its three panels; an old link to the Check-in page lands on Today; the Lift button and the Strength circle
// read the same target; no id is on the page twice. Then the same page without ?tabs=3 must still be the seven tab page.
// Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check.  node tabs3.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.addInitScript(() => { window.__liveData = true; });
  await p.goto(file + '?tabs=3'); await p.waitForTimeout(2000);
  const vis = (sel) => p.evaluate((s) => { const n = document.querySelector(s); return !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden'; }, sel);
  const need = async (sel, why) => { if (!(await vis(sel))) bad.push(`${why}: ${sel} does not show`); };
  const gone = async (sel, why) => { if (await vis(sel)) bad.push(`${why}: ${sel} still shows`); };
  const tap = async (sel) => { await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await p.click(sel); await p.waitForTimeout(600); };
  const page = () => p.evaluate(() => window.CX.app.state.page);
  const home = () => p.evaluate(() => (document.querySelector('.t3-tab[aria-selected=true]') || {}).id);
  if (!(await p.evaluate(() => document.documentElement.classList.contains('t3')))) { console.log('three_tabs is not on in this data: nothing to check'); await b.close(); return; }

  // the bar
  for (const t of ['today', 'plan', 'progress']) await need('#t3-' + t, 'bar');
  for (const t of ['today', 'checkins', 'week', 'lifts', 'trends', 'goals', 'races']) await gone('#tab-' + t, 'bar');
  // Today
  for (const s of ['#t-hero', '#t3-ci', '#t-workout', '#t3-lift', '#w-totals']) await need(s, 'Today');
  for (const s of ['#w-load', '#t-nw', '#t-race', '#t-adh', '#t-ci']) await gone(s, 'Today');
  await tap('#t3-ci-h');
  for (const s of ['#t3-sv', '#t3-rate']) await need(s, 'Check-ins open');
  await tap('#t3-sv > summary');
  if (await vis('#t3-sv .ci-open')) { await tap('#t3-sv .ci-open'); await need('#t3-sv .ci-body', 'a survey Start on Today'); if ((await page()) !== 'today') bad.push('a survey Start left Today'); }
  await tap('#t3-rate > summary'); await need('#t3-rate #fs-act', 'Rate a session on Today');
  await tap('#t3-ci-h'); await gone('#t3-sv', 'Check-ins closed');
  // nothing due: the card leaves Today
  await p.evaluate(() => { const c = document.getElementById('t3-ci'); c.dataset.was = c.className; c.classList.remove('is-due'); }); await gone('#t3-ci', 'nothing due');
  await p.evaluate(() => { const c = document.getElementById('t3-ci'); c.className = c.dataset.was; }); await need('#t3-ci', 'something due');
  await tap('#w-tab-hours'); await need('#w-load', 'a circle tap'); await tap('#w-tab-hours'); await gone('#w-load', 'a second tap on the circle');
  await tap('#w-tab-key'); await need('#w-load', 'another circle'); await tap('#w-tab-key');
  const same = await p.evaluate(() => { const a = /of (\d+)/.exec(document.getElementById('t3-lift').getAttribute('aria-label')), t = document.getElementById('w-tab-strength'), c = t && /of\s*(\d+)/.exec(t.textContent); return [a && a[1], c && c[1]]; });
  if (!same[0] || same[0] !== same[1]) bad.push(`lifts target: the Lift button says of ${same[0]}, the Strength circle says of ${same[1]}`);
  // Lift: a button in the top line, on the first screen, on Today only
  if (!(await p.evaluate(() => { window.scrollTo(0, 0); const r = document.getElementById('t3-lift').getBoundingClientRect(); return r.top >= 0 && r.bottom < 200 && r.right <= innerWidth && !!document.querySelector('#cx-top #t3-lift'); }))) bad.push('Lift: the button is not in the top line of the first screen');
  // Lift, one tap in
  await tap('#t3-lift'); await need('#lifts', 'Lift'); await need('#t3-back', 'Lift'); if ((await home()) !== 't3-today') bad.push('Lift: the Today tab is not the picked one');
  await tap('#t3-back'); if ((await page()) !== 'today') bad.push('back from Lift did not reach Today');
  // Plan
  await tap('#t3-plan'); await gone('#t3-lift', 'Plan'); for (const s of ['#w-nav', '#r-tl', '#r-season']) await need(s, 'Plan'); await gone('#w-keys', 'Plan');
  const t1 = await p.textContent('#w-title'); await tap('#w-prev'); const t2 = await p.textContent('#w-title');
  if (t1 === t2) bad.push('Plan: the back arrow did not change the week'); await need('#w-list', 'Plan, this week');
  await need('#r-road', 'Plan'); if (await p.evaluate(() => document.getElementById('r-tl-more').getBoundingClientRect().width > 1)) bad.push('Plan: the second blocks and races list still shows');
  if (!(await p.evaluate(() => document.getElementById('r-road').getBoundingClientRect().top < document.getElementById('r-season').getBoundingClientRect().top))) bad.push('Plan: the Roadmap is not above the race list');
  // Progress
  await tap('#t3-progress'); for (const s of ['#r-race', '#t3-fit', '#t3-hl', '#t-adh', '#t3-rec']) await need(s, 'Progress');
  for (const s of ['#r-st', '#r-tl', '#b-card']) await gone(s, 'Progress');
  if (!(await p.$$eval('#t3-pil .hp-rbtn', (a) => a.length))) bad.push('Progress: the Health card shows no pillar');
  for (const w of [360, 390]) {
    await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(300);
    const spill = await p.$$eval('#t3-goals .t3-goal', (a) => a.filter((g) => { const r = g.getBoundingClientRect(); return [...g.querySelectorAll('*')].some((n) => n.getBoundingClientRect().right > r.right + 0.5) || g.scrollWidth > g.clientWidth; }).length);
    if (spill) bad.push(`Progress at ${w}: ${spill} goal tile(s) spill out of their tile`);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  // pinned back (alpha pinned_back, 6.217.0): on Fitness and Health the one back button sits in the pinned range row, so
  // after scrolling well down it is still on screen and a tap where it shows goes back to Progress
  const pinned = await p.evaluate(() => window.CX.app.alpha('pinned_back'));
  const backPinned = async (pg, why) => {
    if (!pinned) return;
    if (!(await p.evaluate((g) => !!document.querySelector(`#${g} > .ft-span > #t3-back`), pg))) bad.push(`${why}: the back button is not in the range row`);
    if (await p.evaluate(() => document.querySelectorAll('.t3-back').length) !== 1) bad.push(`${why}: more than one back button`);
    await p.evaluate(() => window.scrollTo(0, 1500)); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const q = document.getElementById('t3-back').getBoundingClientRect(); return { top: q.top, bottom: q.bottom, h: q.height, sy: scrollY }; });
    if (r.sy < 1000) bad.push(`${why}: the page is too short to test the pin (scrolled ${r.sy})`);
    if (!(r.top >= 0 && r.bottom <= 844 && r.h >= 44)) bad.push(`${why}: the back button is off screen after scrolling (top ${Math.round(r.top)})`);
    await p.click('#t3-back'); await p.waitForTimeout(600); if ((await page()) !== 'races') bad.push(`${why}: the pinned back did not reach Progress`);
  };
  await tap('#t3-fit .t3-card-h'); await need('#trends', 'Fitness'); await need('#t3-back', 'Fitness'); if ((await home()) !== 't3-progress') bad.push('Fitness: the Progress tab is not the picked one');
  if (pinned) { await backPinned('trends', 'Fitness'); await tap('#t3-hl .t3-card-h'); } else { await tap('#t3-back'); await tap('#t3-hl .t3-card-h'); }
  await need('#goals', 'Health');
  if (!(await p.evaluate(() => !!document.querySelector('#goals #ci-sv')))) bad.push('Health: no Surveys section');
  if (pinned) await backPinned('goals', 'Health'); else await tap('#t3-back');
  if ((await page()) !== 'races') bad.push('back from Health did not reach Progress');
  if (await vis('#t3-fl')) {
    await tap('#t3-fl'); await need('#r-p-finish', 'Finish line'); await need('#t3-back', 'Finish line'); await gone('#t3-fit', 'Finish line');
    // one back button: a race page goes back to the race list, the list to Progress
    if (await vis('#r-fl .fl-ar')) {
      // A and B races in one list by date, each a tile filled in its tier colour, no letter (6.205.0); a ride opens as riding time against the cutoff
      const list = await p.$$eval('#r-fl .fl-ar', (a) => a.map((b) => ({ t: (b.getAttribute('data-tier') && /gradient/.test(getComputedStyle(b).backgroundImage) && !b.querySelector('.fl-tag')) ? b.getAttribute('data-tier') : '', w: b.querySelector('[data-where]').getAttribute('data-where') })));
      const ests = await p.evaluate(() => window.CX.app.kind('finish_est').slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((e) => ({ id: e.race_id, t: e.tier || '', s: e.sport })));
      if (list.length !== ests.length || list.some((r, i) => r.t !== ests[i].t || !r.w.includes(ests[i].id))) bad.push('Finish line: the list is not every race by date as a tile filled in its tier colour');
      const ride = ests.findIndex((e) => e.s === 'ride');
      if (ride >= 0) {
        await p.evaluate((i) => document.querySelectorAll('#r-fl .fl-ar')[i].click(), ride); await p.waitForTimeout(250);
        const txt = await p.textContent('#r-fl');
        if (!/If you rode/.test(txt) || !/left for stops|over/.test(txt) || !/mph or more/.test(txt) || (await p.$$('#r-fl .fl-cell')).length !== 3) bad.push('Finish line: a ride page lacks riding time, time left for stops or the three speeds');
        const out = await p.$$eval('#r-fl .fl-lbl, #r-fl .fl-cut > span, #r-fl .fl-cell', (a) => a.filter((n) => { const r = n.getBoundingClientRect(), c = document.getElementById('r-fl').getBoundingClientRect(); return r.right > c.right + 0.5 || r.left < c.left - 0.5; }).length);
        if (out) bad.push('Finish line: ' + out + ' part(s) of the ride page run past the card');
        await tap('#t3-back'); await need('#r-fl .fl-ar', 'back from a ride page');
      }
      const run = ests.findIndex((e) => e.s === 'run');
      if (run >= 0) {  // a signed up C race road run (6.206.0): his 5K against the cutoff
        await p.evaluate((i) => document.querySelectorAll('#r-fl .fl-ar')[i].click(), run); await p.waitForTimeout(250);
        const txt = await p.textContent('#r-fl');
        if (!/If you ran/.test(txt) || !/to spare|over/.test(txt) || !/Your 5K/.test(txt) || (await p.$$('#r-fl .fl-cell')).length !== 3) bad.push('Finish line: a run page lacks the time, the room to spare or the three pace cells');
        await tap('#t3-back'); await need('#r-fl .fl-ar', 'back from a run page');
      }
      await tap('#r-fl .fl-ar'); await gone('#r-fl .fl-back', 'a race page, second back button');
      if (!/Finish line/.test(await p.textContent('#t3-back'))) bad.push('a race page: the back button does not say Finish line');
      await tap('#t3-back'); await need('#r-fl .fl-ar', 'back from a race page'); await need('#r-p-finish', 'back from a race page');
      if (!/Progress/.test(await p.textContent('#t3-back'))) bad.push('the race list: the back button does not say Progress');
    }
    await tap('#t3-back'); await need('#t3-fit', 'back from Finish line'); await gone('#r-p-finish', 'back from Finish line');
  }
  for (const k of ['records', 'badges', 'sofar']) {
    await tap(`.t3-recbtn[data-k=${k}]`); await need('#r-p-' + k, 'Records ' + k);
    await tap(`.t3-recbtn[data-k=${k}]`); await gone('#r-p-' + k, 'Records ' + k + ' tapped again');
  }
  // an old link to the Check-in page
  await p.evaluate(() => window.CX.show('checkins', true)); await p.waitForTimeout(600);
  if ((await page()) !== 'today') bad.push('show("checkins") did not land on Today'); await need('#t3-sv', 'show("checkins")');
  if (!(await p.evaluate(() => !!document.querySelector('#t3-sv #ci-sv')))) bad.push('back on Today the surveys are not in the Check-ins group');
  // the last one due is answered while the group is open: the card leaves Today at once. Answered means no question shows
  // any more (the card on its summary, the survey closed); while one shows the group stays open (qcpartial.js, Dec 7, 2026)
  await p.evaluate(() => { for (const q of document.querySelectorAll('#t-qc-q, [id^="ci-"][id$="-qh"]')) q.remove(); const c = document.getElementById('t-ci'); c.dataset.n = '0'; for (const o of document.getElementById('fs-act').options) if (o.value && o.value !== '__manual' && !/· rated$/.test(o.textContent)) o.textContent += ' · rated'; });
  await p.waitForTimeout(400); await gone('#t3-ci', 'the last check-in answered');
  const dup = await p.evaluate(() => { const seen = new Set(), d = new Set(); for (const n of document.querySelectorAll('#dash-root [id]')) { if (seen.has(n.id)) d.add(n.id); seen.add(n.id); } return [...d]; });
  if (dup.length) bad.push('ids on the page twice: ' + dup.slice(0, 8).join(', '));

  // the same page without ?tabs=3 is the seven tab page
  await p.goto(file); await p.waitForTimeout(1500);
  if (await p.evaluate(() => document.documentElement.classList.contains('t3'))) bad.push('seven tab page: .t3 is set');
  for (const t of ['today', 'checkins', 'week', 'lifts', 'trends', 'goals', 'races']) await need('#tab-' + t, 'seven tab page');
  await gone('#t3-today', 'seven tab page');

  await b.close();
  if (bad.length) { console.error('tabs3: ' + bad.length + ' failure(s)\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log('tabs3 ok: three homes, check-ins on Today, one tap in pages with back, seven tab page intact');
})();
