// store.js 6.111.0: the one door to the store; a failed save is kept, resent and shown
(function () {
  const CX = (window.CX = window.CX || {}), K = 'cx-unsent', log = (CX.saveLog = []), now = Date.now;
  let raw = null, p = null, tile = null, at = 0;
  const keep = (f) => { try { const m = JSON.parse(localStorage.getItem(K) || '{}'); f(m); localStorage.setItem(K, JSON.stringify(m)); } catch (e) {} };
  // 6.174.0: the chip finds its card again after a redraw by id, so a card with no id hands the tap to the nearest card that has one
  const near = (e) => { const C = '.ck-tile,article,section', t = e.target.closest && e.target.closest(C); if (t) { tile = t.id ? t : (t.parentElement && t.parentElement.closest(C.replace(/,/g, '[id],') + '[id]')) || t; at = now(); } };
  addEventListener('pointerdown', near, true); addEventListener('keydown', near, true);
  // 6.149.1: a card with a refused tap keeps its chip through redraws until a save lands
  const pend = new Set(); let mo, mt;
  const put = (t) => { // the athlete, Nov 16: a chip by the card title, a tap retries
    if (!t || !t.isConnected || t.closest('[hidden]') || t.querySelector('.cx-unsaved')) return;
    const c = document.createElement('button'); c.type = 'button'; c.className = 'cx-unsaved'; c.textContent = '↻ Not saved'; c.setAttribute('aria-label', 'Not saved. Kept on this phone. Tap to try again'); c.onclick = (e) => { e.stopPropagation(); resend(); };
    const h = t.querySelector('.ck-tile-head'); h ? h.insertBefore(c, h.children[1] || null) : t.prepend(c);
  };
  const again = () => { clearTimeout(mt); mt = setTimeout(() => { for (const id of pend) put(document.getElementById(id)); }, 60); };
  const chip = (t) => setTimeout(() => {
    if (t && t.id) { pend.add(t.id); if (!mo && window.MutationObserver) { mo = new MutationObserver(again); mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); } t = document.getElementById(t.id) || t; }
    put(t);
  }, 60);
  // 6.208.2: a key that failed keeps the card it failed on until it saves. A page's own retry of that key (ask.js tries 3 times
  // over about 5 s) lands while the athlete may be tapping another card; it used to take that card's tap and put its chip there
  // (Dec 6, 2026: a Morning answer retried during "Rate how hard it felt" on the workout card, savesweep red)
  const home = new Map(), same = (a, b) => a === b || !!(a && b && a.id && a.id === b.id); // a redraw makes a new element with the same id
  const ok = (k) => { home.delete(k); keep((m) => { delete m[k]; }); pend.clear(); document.querySelectorAll('.cx-unsaved').forEach((l) => l.remove()); };
  const bad = (k, e, t, how) => { log.push((how || (t ? 'tap' : 'auto')) + ' ' + k + ' ' + String((e && (e.code || e.message)) || e).slice(0, 80)); chip(t); };
  async function write(k, body) {
    let t = now() - at < 3e3 ? tile : null, how = null; const v = JSON.parse(JSON.stringify(body));
    if (home.has(k) && !same(home.get(k), t)) { t = home.get(k); how = 'retry'; } // not this tap's save: the chip stays on its own card
    try { await raw.doc(k).set(v); ok(k); } catch (e) { if (!home.has(k)) home.set(k, t); keep((m) => { m[k] = { v, t: now() }; }); bad(k, e, t, how); throw e; }
  }
  async function resend() {
    let m = {}; keep((x) => { m = x; });
    for (const k in m) { if (!(now() - m[k].t < 1728e5)) { keep((x) => { delete x[k]; }); continue; } try { await raw.doc(k).set(m[k].v); ok(k); } catch (e) { bad(k, e, null); return; } }
  }
  const api = { doc: (k) => { const r = raw.doc(k); return { get: (...a) => r.get(...a), set: (v) => write(k, v) }; }, collection: (k) => raw.collection(k) };
  CX.store = () => p || (p = (async () => {
    try { raw = window.claude && window.claude.use ? await window.claude.use('db') : null; } catch (e) { raw = null; }
    if (!raw) return null;
    setTimeout(async () => {
      try { const d = raw.doc('probe/page'), a = new Date().toISOString(); await d.set({ at: a }); const s = await d.get(); if (!s.exists || s.data().at !== a) throw new Error('read back'); } catch (e) { return bad('probe/page', e, null); }
      resend();
    }, 2500);
    return api;
  })());
})();
