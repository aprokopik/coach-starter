// Hold a tapped control still through a redraw (6.190.1). One shared fix for the screen jump on switches: Time for more kinds
// (lifts.js, 6.187.2) and the measure switch on Fitness tiles (theme.js; the athlete, Dec 2, 2026: "a small jump in screen when
// toggling between"). A redraw rebuilds the panel or list under the switch; the page grows or shrinks and the switch moves.
// CX.holdSpot(find, redraw): find() returns the element to hold (looked up again after the redraw, since it is rebuilt),
// redraw() changes the page. The element's distance from the top of the screen is put back on the scrolling box at once
// and on every frame for 600 ms, so a part drawn a moment later (a chart, a switch added after the draw) cannot move it.
// Guard: harness/switchhold.js taps every switch with and without an open panel.
(function () {
  const CX = (window.CX = window.CX || {});
  const box = (n) => { for (let e = n.parentElement; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return document.scrollingElement || document.documentElement; };
  // a scroll the page asks for on purpose after the tap (scrollIntoView) wins over the hold
  let intent = 0; const siv = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (...a) { intent = performance.now(); return siv.apply(this, a); };
  CX.holdSpot = (find, redraw, ms) => {
    const t0 = performance.now(), o = find(), top = o ? o.getBoundingClientRect().top : null;
    redraw();
    if (top == null) return;
    const put = () => { if (intent > t0) return null; const n = find(); if (!n || !n.getClientRects().length) return n; const d = n.getBoundingClientRect().top - top; if (Math.abs(d) > 1) box(n).scrollTop += d; return n; };
    put();
    // the next touch, wheel or key ends the hold, so it never fights the person scrolling or tapping on
    let live = true; const EV = ['touchstart', 'pointerdown', 'wheel', 'keydown'], stop = () => { live = false; EV.forEach((e) => window.removeEventListener(e, stop, true)); };
    setTimeout(() => { if (live) EV.forEach((e) => window.addEventListener(e, stop, true)); }, 0);
    const end = performance.now() + (ms || 600), again = () => { if (!live) return; put(); if (performance.now() < end) requestAnimationFrame(again); else stop(); };
    requestAnimationFrame(again);
  };
  // Every switch on the page holds still (6.190.2; the athlete, Dec 3, 2026: "Changing levels her makes the page jump", the Close up /
  // Nearby levels / All levels switch): a tap on any switch-like control (a radio or its label, a pressed-state button, a tab, a
  // dropdown) holds that control where it was while the page redraws, with no code at the control itself. The control is found
  // again after the redraw by its nearest ancestor with an id and its place among the same controls inside it. The tile switch and
  // Time for more call CX.holdSpot themselves and are left to it, except a tap on the one already picked (6.193.6): their own code
  // ignores that tap, so it was held by nobody and the app's box threw the page (harness/switchhold.js, Dec 4, 2026).
  const SW = 'input[type=radio], input[type=checkbox], label.ck-seg-opt, [aria-pressed], [role=tab], select';
  const where = (c) => { const a = c.parentElement && c.parentElement.closest('[id]'); if (!a) return null; const tag = c.matches('label') ? 'label.ck-seg-opt' : c.matches('select') ? 'select' : c.matches('input') ? 'input[type=' + c.type + ']' : '[aria-pressed], [role=tab]';
    const i = [...a.querySelectorAll(tag)].indexOf(c); return i < 0 ? null : () => { const b = document.getElementById(a.id); return b ? b.querySelectorAll(tag)[i] : null; }; };
  const hold = (e) => { const c = e.target && e.target.closest && e.target.closest(SW); if (!c || (c.closest('.ft-tog, .lx-xsw') && c.getAttribute('aria-pressed') !== 'true') || (e.type === 'click') === c.matches('select')) return;
    const f = where(c); if (f) CX.holdSpot(f, () => {}); };
  window.addEventListener('click', hold, true); window.addEventListener('change', hold, true);
})();
