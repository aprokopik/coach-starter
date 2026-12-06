// A retried save keeps its own card (6.208.2). Dec 6, 2026: a refused Morning answer was retried by ask.js about 1 to 5 s
// later, while the sweep tapped "Rate how hard it felt" on the workout card; the store took the retry for that tap and
// pinned its Not saved chip there. savesweep only caught it on a day whose Today showed a workout card at that moment.
// This check does not depend on the day's cards: with writes refused, it taps card A, saves key k (refused), taps card B,
// saves k again (the retry), then saves another key from card B (a real tap there). Pass when: the retry is logged as
// "retry", not "tap"; card A shows the chip; card B's chip comes only from its own key; and a save of k that lands clears
// it. Uses the first two cards with an id on Today. Exit 1 on a failure. A safe_push.py page check.
// node retrycard.js [index.html]
const { chromium } = require('./pw'); const path = require('path');
(async () => {
  const file = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, 'index.html'));
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); const bad = [];
  p.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await p.goto(file); await p.waitForTimeout(1500);
  const r = await p.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const cards = [...document.querySelectorAll('#today .ck-tile[id]')].filter((c) => !c.closest('[hidden]') && c.getBoundingClientRect().height);
    if (cards.length < 2) return { skip: 'fewer than two cards on Today' };
    const [A, B] = cards, db = await window.CX.store(), L = window.CX.saveLog, n0 = L.length;
    const tapOn = (c) => c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const chipOn = (c) => { const e = document.getElementById(c.id); return !!(e && e.querySelector('.cx-unsaved')); };
    window.__failWrites = true;
    tapOn(A); await db.doc('probe/retrycard').set({ n: 1 }).catch(() => {}); await wait(200);
    tapOn(B); await db.doc('probe/retrycard').set({ n: 2 }).catch(() => {}); await wait(200);
    const log1 = L.slice(n0), chipA = chipOn(A), chipB1 = chipOn(B);
    await db.doc('probe/retrycard-b').set({ n: 1 }).catch(() => {}); await wait(200);
    const chipB2 = chipOn(B);
    window.__failWrites = false;
    await db.doc('probe/retrycard').set({ n: 3 }); await wait(200);
    return { a: A.id, b: B.id, log1, chipA, chipB1, chipB2, cleared: !document.querySelector('.cx-unsaved') };
  });
  if (r.skip) { console.log(r.skip + ': nothing to check'); await b.close(); process.exit(bad.length ? 1 : 0); }
  const [first, second] = r.log1;
  if (!/^tap probe\/retrycard /.test(first || '')) bad.push(`the first refused save is not logged as ${r.a}'s tap: ${first}`);
  if (!/^retry probe\/retrycard /.test(second || '')) bad.push(`the retry during a tap on ${r.b} is not logged as a retry: ${second}`);
  if (!r.chipA) bad.push(`no Not saved chip on ${r.a}, the card the save came from`);
  if (r.chipB1) bad.push(`the retry put a Not saved chip on ${r.b}, a card that saved nothing`);
  if (!r.chipB2) bad.push(`${r.b}'s own refused save shows no chip`);
  if (!r.cleared) bad.push('a save that landed left a Not saved chip on screen');
  console.log(bad.length ? bad.join('\n') : `retry kept its card (${r.a}; tapped ${r.b}): ok`);
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
