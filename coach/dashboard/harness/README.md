# Dashboard render harness

Renders the Coach dashboard locally, with Playwright, from this checkout. It is a mock: since 6.80.2 it acts like the live runtime by default (calcs rerun and read-only copies on every `dash.data` call; `window.__liveData = false` turns that off). `dash.js` stands in for the Dashboard runtime (`dash.data`, `dash.calc`, `dash.onData`) and for the store (`window.claude.use('db')`, in memory), and `host.css` / `host-live.css` stand in for the host page. A page that passes here can still differ live, so after a publish always open the live page in light and dark at phone width and check the console (MAINTAIN.md, Publishing).

Nothing here is a page file: `pack_dashboard.py` reads only `coach/dashboard` itself, never this folder.

## Install (once)

From this folder:

    npm install --no-save d3@7

Playwright comes from the machine (a cloud session has it with its Chromium); installing another copy here pins a browser that is not there (Nov 23, 2026). If Chromium is missing: `npx playwright install chromium`. When a Chromium is already installed for a given Playwright version, install that version instead (`playwright@1.63.0` for example). `build.py` and every script say this line when what they need is missing.

## Build a page

    python3 build.py [--host live] [--variant <name>] [--no-done] [--lvx] [--out <file.html>]

Reads the checkout two levels up (`--repo` to read another), assembles the page with `coach/tools/pack_dashboard.py --assemble`, and inlines the datasets (`data/summary.csv`, `data/activities.csv`, `coach/dashboard/coach.json`), the host colours, d3 and `dash.js`. Default output: `index.html` here. `--packed` builds from the smaller packed text the phone gets. `--host live` adds the live host colours. Every build seeds a finished monthly check-in; `--no-done` leaves the store empty. The level up screen (6.48.0) covers Today, so builds turn it off (`<html data-lvx="off">`) and the checks read the page under it; `--lvx` shows it. Add `?datamode=dark` (or `light`) to the file URL to force the host's toggle.

Variants change a copy of the data, never the checkout: `pain`, `allstatus`, `error`, `empty`, `nocheckins`, `liftphase`, `fresh`, `planmissing`, `keydone`, `lvdown` (also `nopillars`, `vo2fit`, `noseason`, `rotation`, `nolifts`). What each does is in `build.py`'s header.

## Render

- `node shoot.js <page.html> <dir>` and `node shoot-dark.js <page.html> <dir>`: one full-page PNG per tab at 360 px, light and dark.
- `node render.js [--page p.html] --tab <id> --width 360 --mode light|dark [--out x.png] [--json r.json]`, or `--all` for every tab at 360, 390, 430, 640, 900 and 1200 in both modes (PNGs in `shots/`). Prints overflow, taps under 44 px, text under 11 px, text contrast and redraw time.

Tab ids: `today`, `checkins`, `week`, `lifts`, `trends` (Fitness), `goals` (Health), `races` (Season).

## Check

- Marks: `node marks.js --page <page.html> --width 360 [--json out.json]`. Every data mark against the data; aim for 0 mismatched and 0 unresolved.
- Keyboard: `node kbwalk.js [page.html] [width]` walks the Today tab.
- Check-ins layouts: `node cilayouts.js [index.html]` renders the five Check-ins layouts at 360 px (each survey once, Surveys first in 3 and 4, the folded line opens from the keyboard, focus after Start and Go, 44 px targets); exit 1 on a failure.
- Cut text: `node cliptext.js [index.html]` lists any text clamped or cut with an ellipsis on any tab at 360 and 390 px; exit 1 when anything is cut.
- Saves land: `node savesweep.js <page.html>` (build with `--lvx`): taps every button on every tab; every kind in `savesweep-expect.json` must save, with no page error, and with every write refused the tapped card shows the red Not saved chip (6.105.0, taps-not-saving RCA; chip since 6.111.0). `--learn` prints the kinds written. The stand-in store is frozen like the live one; `window.__throwStore = true` makes it throw.
- Level up dismiss: `node lvdismiss.js <page.html>` (build with `--lvx`): "Thanks, coach" closes the screen and Week takes a tap, with a working store and with one that throws; exit 1 on a failure.
- Level up seen: `node lvseen.js <page.html>` (build with `--lvx`): a win already in the store's seen list never opens the screen, with store reads held 1.5 s; exit 1 when it opens.
- Status word: `node readyword.js <page.html> [--shots <dir>]`: forces each level (Primed, Ready, Ease off, Stressed) on the Today card in light and dark at 390 px; the word must be in the card's level colour and read at least 3:1; exit 1 on a failure (6.193.1).
- Live data: `node livedata.js <page.html>`: open, Week and Fitness taps with `window.__liveData` (fresh read-only copies and calcs run on every `dash.data` call, like the live runtime); exit 1 when the open is over 1 s.
- Panel standard: `node panelstd.js [index.html]` opens every Fitness reading and fails a panel that places you on a level without the level chart (6.196.0).
- Three tabs: `node tabs3.js [index.html]` opens the page with `?tabs=3` and walks Today, Plan and Progress, the check-ins on Today, the one tap in pages and their back button, then checks the seven tab page is intact. `build.py` sets `data-tabs="7"` unless the URL has `?tabs=3`, so every other check runs on the seven tab page (6.198.0).
- Race tree and badge taps hold still: `node rttap.js [index.html]` taps every sun, ring and badge on Season, Badges, mid screen, with the window scrolling and in an app style box thrown to its end after the tap; the tapped one must end within 3 px (6.214.3).
- Switch flash: `node swflash.js [index.html]` holds the coach data 1.5 s (`window.__holdData = { coach: 1500 }`, any dataset id works) like the phone, and fails when a seven tab button shows while three_tabs is on, or when a part that shows before the switches are known is taken away by a switch; mark such a part `data-sw` or `data-sw="out"` in index.html (6.214.3).
- Done needs typed sets: `node doneempty.js [index.html]` puts a grey number in every empty Lifts box, taps every block Done with nothing typed (no box may fill, no lift fold, no set save), then types one set and checks only that lift folds and saves (6.207.0).
- Goals in the boxes: `node goalbox.js [index.html]` seeds two real-shaped sessions, opens Lifts on Dec 9, 2026 and checks every empty box of a lift with a number aim shows that aim on every set (the + set row too), at least one goal differs from last time, and a block Done with nothing typed saves no set (6.231.0, alpha lift_goal_boxes).
- Rest timer: `node resttimer.js <index.html> [--shots <dir>]` types sets on the Lifts tab at 390 px in light and dark and checks the bar: Straight into between paired lifts, the block's rest after a round with the next set named, +15 s, amber in the last 10 s, green when time is up, Rest then the next block, gone after Skip and off Lifts (6.214.0).
- Lift pace: `node pacefit.js <index.html>` steps the Lifts tab minutes down and up and checks each session fits at the learned pace in the coach.json row kind lift_pace (2 min plus the minutes a set), not the old 1.25 (6.226.0).
- Closest to a new level: `node nexttap.js <index.html>`: taps the Fitness Scorecard's "Closest to a new level" card and checks the tile it opens is on screen with focus; exit 1 when it is not.
- Range taps hold: `node spanhold.js <index.html>`: with the 5K tile open on Fitness, and on Health, taps 1M, 3M, 1Y and All and checks the open tile (or the block under the range row) stays put, once with the window scrolling and once in an app style box thrown to its top after the tap (the athlete, Nov 19, 2026); exit 1 when anything moves.
- Morning card Done: `node qcdone.js <index.html>`: taps Done on the finished Morning check-in card with browser storage throwing, then opens again from that store; exit 1 when the card shows again.
- Part answered check-in: `node qcpartial.js <index.html>`: on the three tab page with only the morning check-in due, the first answer must keep Check-ins open, the card on Energy and the morning check-in in the due count; a reopen with only Sleep saved asks from Energy; all five answered empties the count and shuts the group (the athlete, Dec 7, 2026); exit 1 on a failure.
- Skills bars across a level: `node skdelta.js <page.html> [--shots <prefix>]` (build with `--variant lvdown`): every Skills row on Today draws its 7 day change on the step bar, green for a gain and the outlined amber for a loss, a level up or down included; exit 1 when a row has none or the page has no level down row (6.244.2).
- Health skills open their chart: `node skilltap.js <page.html>` (build with `--variant lvdown`): taps every Health Skills row on Today (resting HR, sleep regularity) on the seven and three tab page; each must open its pillar metric on Health with the detail and chart on screen; exit 1 otherwise (6.246.0).
- `node contrast.js <page.html>`: a spot probe of a few Today and Week texts on the live host colours (build with `--host live`).

## Speed

`node speed.js --page <page.html> [--runs 5] [--rate 4] [--width 390] [--json out.json]` times each tab tap, the Fitness and Health range taps and a Quick check answer (saves held 400 ms) on a CPU slowed four times, against `speed-budget.json`, and exits 1 when a figure is over. Build the page with `--packed` to time the smaller copy the phone gets.

## Sweep

`sweep.js` runs one page through every tab, width and theme: console errors, marks, overflow, taps, text size, text and non-text contrast, reduced motion and a keyboard walk per tab, with PNGs at 360.

    node sweep.js --page <page.html> --variant <name> --out <data dir> [--renders <dir>] [--tabs week,lifts] [--widths 360,900] [--themes light,dark] [--nokb]
    node aggregate.js <data dir> <sweep.json>

For every variant: build `index-<variant>.html` for `default` (no `--variant`) and each of `pain allstatus error empty nocheckins liftphase fresh planmissing keydone` into one folder with `--out`, then `sh run-all.sh <pages dir> <data dir> <renders dir>` and `aggregate.js`.

Generated pages, PNGs and reports stay out of git (`.gitignore`); put them outside the repo.
- Race track tap: `node racetap.js <page.html>`: taps every stop on the Next race track (touch), redraws Today, and checks the name shows, survives the redraw, clears on a second tap and ends after 5 s; exit 1 on a failure. Run by safe_push.py (6.186.1).
- Time for more kinds: `node xkind.js <page.html>`: on a lift day with kinds, taps each kind on the Time for more switch mid page and at the foot of the page; each kind must list its own lifts and the switch must not move; exit 1 on a failure. Run by safe_push.py (6.187.2).
- Measure switches: `node togtap.js <page.html>`: on Fitness, every tile switch shows its own reading with visible text (a row with nothing logged says so), and with the tile's panel open the panel moves with the switch; exit 1 on a failure. Run by safe_push.py (6.189.1).
- Switches hold still: `node switchhold.js <page.html>`: on every tab, taps each measure switch, Time for more kind and (in an opened Fitness panel) zoom button, as it is and with the tile's panel open; the tapped control must stay within 3 px for 700 ms. Exit 1 on a failure. Run by safe_push.py (6.190.1).
- Band steps: `node bandsteps.js <page.html> [--shot prefix]`: opens the Scale list of up to 12 Fitness tiles and checks that only your own band (li.is-here) lists step 1, 2, 3; exit 1 on a failure. Run by safe_push.py (6.194.0).
- Retry keeps its card: `node retrycard.js <page.html>`: with writes refused, saves a probe key from one Today card, retries it during a tap on another, and checks the retry is logged as "retry" with its chip on its own card only; exit 1 on a failure. Does not depend on the day's cards. Run by safe_push.py (6.208.2).
- Rate opens the form: `node ratetap.js <page.html>`: on both layouts taps every Rate button on Today (or calls CX.openRate on a day with none) and checks the Rate a session form is shown, on screen below the date line, focused and on the tapped session; on a two-session day each Done line sits under its own session. Exit 1 on a failure. Run by safe_push.py (6.211.1).
- Readiness page: `node readypage.js <page.html>`: on the three tab page at 360 and 390 px with a survey saved, the folded Readiness card shows only its bigger word, ticks and arrow (no score, inputs or Why this call, at most 140 px, every level word clear of the arrow); a tap opens the page with only that card, one back button and filled plain Why lines (no coach notation); a redraw keeps it open; Back and a tab tap close it. Skips when alpha ready_page is off. Run by safe_push.py (6.245.0).
