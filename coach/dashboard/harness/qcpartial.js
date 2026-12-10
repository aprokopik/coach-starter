// qcpartial.js (Dec 7, 2026): a part answered morning check-in is never hidden (the athlete, Dec 7, 2026: "I started to fill in my
// morning check in and After selecting the first response, it disappeared. This happened to me yesterday too.").
// Root cause: one saved answer counted the morning check-in as done, so the due count fell to zero and the three tab
// page's Check-ins group shut (the Dec 5 rule for "the last one due was just answered"); after a reload the card skipped
// the morning questions because something was saved. On the three tab page, with the morning check-in the only one due:
//   1. the first answer keeps the group open, the card on the next question, and the morning check-in in the due count;
//   2. a reopen with only Sleep saved asks again, from Energy, and still counts the morning check-in as due;
//   3. all five answered: the morning check-in leaves the due count and the group shuts (the Dec 5 rule still holds).
// Runs with window.__liveData. Exit 1 on a failure. A safe_push.py page check.  node qcpartial.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const bad = [];
  const open = async (seed) => {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    p.on('pageerror', (e) => bad.push('page error: ' + e.message));
    // the morning after a planned lift the card asks "Lifted yesterday?" first (the harness store has no lift_log): answered
    // here, so the card opens on the morning questions this check is about whatever yesterday held (Dec 10, 2026)
    await p.addInitScript((s) => { window.__liveData = true; const t = new Date(), d = (x) => x.toISOString().slice(0, 10), y = new Date(t - 864e5);
      window.__seed = { ['lift_tap/' + d(t)]: { for_date: d(y), answer: 'yes', saved_at: t.toISOString() }, ...(s || {}) }; }, seed || null);
    await p.goto(file + '?tabs=3'); await p.waitForTimeout(2500);
    return p;
  };
  // everything else on Today's Check-ins done, so the morning check-in is the only one due (the athlete's Dec 6 and 7 mornings)
  const onlyMorning = (p) => p.evaluate(async () => {
    for (const o of [...document.getElementById('fs-act').options]) if (o.value && o.value !== '__manual' && !/· rated$/.test(o.textContent)) o.textContent += ' · rated';
    if (window.CX.survey) { await window.CX.survey.ready; for (const c of document.querySelectorAll('#ci-surveys > article.ci-card')) window.CX.survey.finish(c.id.replace(/^ci-/, '')); }
  });
  const st = (p) => p.evaluate(() => { const $ = (i) => document.getElementById(i); const ci = $('t-ci');
    return { open: !$('t3-ci-b').hidden, card: !$('t-qc').hidden, q: ($('t-qc-q') || {}).textContent || null, due: ci.hidden ? 0 : Number(ci.dataset.n) || 0, today: window.CX.app.TODAY }; });
  const tile = async (p, i) => { await p.locator('#t-qc-body .qc-tile').nth(i).click(); await p.waitForTimeout(1500); };

  const p1 = await open();
  if (!(await p1.evaluate(() => document.documentElement.classList.contains('t3')))) { console.log('three_tabs is not on in this data: nothing to check'); await b.close(); return; }
  await onlyMorning(p1); await p1.waitForTimeout(800);
  await p1.click('#t3-ci-h'); await p1.waitForTimeout(400);
  const hd = p1.locator('#t-qc .ck-tile-head'); if (!(await p1.evaluate(() => document.getElementById('t-qc').classList.contains('qc-open')))) { await hd.click(); await p1.waitForTimeout(300); }
  const s0 = await st(p1);
  if (s0.q !== 'Sleep' || s0.due !== 1) bad.push(`setup: expected the card on Sleep with 1 due, got ${JSON.stringify(s0)}`);
  await tile(p1, 3); // Sleep: Good
  const s1 = await st(p1);
  if (!s1.open) bad.push('1. the Check-ins group shut after the first answer');
  if (!s1.card || s1.q !== 'Energy') bad.push(`1. the card is not on Energy after the first answer: ${JSON.stringify(s1)}`);
  if (s1.due !== 1) bad.push(`1. the morning check-in left the due count after one answer (due ${s1.due})`);
  const doc = await p1.evaluate((t) => window.__harness.store.get('feel_daily/' + t), s0.today);
  if (!doc || Number(doc.sleep_q) !== 4) bad.push('1. the first answer did not save: ' + JSON.stringify(doc));
  await p1.close();

  // 2. reopen with only Sleep saved
  const p2 = await open({ ['feel_daily/' + s0.today]: doc });
  await onlyMorning(p2); await p2.waitForTimeout(800);
  const s2 = await st(p2);
  if (!s2.card || s2.q !== 'Energy') bad.push(`2. a reopen with only Sleep saved does not ask from Energy: ${JSON.stringify(s2)}`);
  if (s2.due !== 1) bad.push(`2. a reopen with only Sleep saved does not count the morning check-in as due (due ${s2.due})`);
  // 3. answer the other four: the group shuts and nothing is due
  if (!(await p2.locator('#t3-ci-h').isVisible())) { bad.push('2. the Check-ins line is gone from Today with four answers left'); console.log(bad.join('\n')); process.exitCode = 1; await b.close(); return; }
  await p2.click('#t3-ci-h'); await p2.waitForTimeout(400);
  if (!(await p2.evaluate(() => document.getElementById('t-qc').classList.contains('qc-open')))) { await p2.locator('#t-qc .ck-tile-head').click(); await p2.waitForTimeout(300); }
  for (let i = 0; i < 3; i++) await tile(p2, 2); // Energy, Legs, Stress: OK / Some
  const nonePain = p2.locator('#t-qc-body .qc-tile').last(); await nonePain.click(); await p2.waitForTimeout(1500); // Pain: None
  const s3 = await st(p2);
  const full = await p2.evaluate((t) => window.__harness.store.get('feel_daily/' + t), s0.today);
  if (!full || ['sleep_q', 'energy', 'legs', 'stress', 'pain'].some((k) => full[k] === null || full[k] === undefined)) bad.push('3. not all five saved: ' + JSON.stringify(full));
  if (s3.due !== 0) bad.push(`3. the morning check-in is still due after all five (due ${s3.due})`);
  if (s3.open) bad.push('3. the Check-ins group did not shut after the last answer (Dec 5 rule)');
  await p2.close();

  console.log(JSON.stringify({ s0, s1, s2, s3 }));
  if (bad.length) { console.log(bad.join('\n')); process.exitCode = 1; } else console.log('part answered check-in stays open: ok');
  await b.close();
})();
