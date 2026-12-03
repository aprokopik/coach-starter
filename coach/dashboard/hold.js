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
  CX.holdSpot = (find, redraw, ms) => {
    const o = find(), top = o ? o.getBoundingClientRect().top : null;
    redraw();
    if (top == null) return;
    const put = () => { const n = find(); if (!n || !n.getClientRects().length) return n; const d = n.getBoundingClientRect().top - top; if (Math.abs(d) > 1) box(n).scrollTop += d; return n; };
    put();
    // the next touch, wheel or key ends the hold, so it never fights the person scrolling or tapping on
    let live = true; const EV = ['touchstart', 'pointerdown', 'wheel', 'keydown'], stop = () => { live = false; EV.forEach((e) => window.removeEventListener(e, stop, true)); };
    setTimeout(() => { if (live) EV.forEach((e) => window.addEventListener(e, stop, true)); }, 0);
    const end = performance.now() + (ms || 600), again = () => { if (!live) return; put(); if (performance.now() < end) requestAnimationFrame(again); else stop(); };
    requestAnimationFrame(again);
  };
})();
