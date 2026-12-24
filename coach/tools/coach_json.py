"""Writes and reads coach/dashboard/coach.json: compact, one row per line, repeated words stored once.

Compact (6.180.1, loop finding 20261130-size-coach-json): json.dump(indent=0) put every key on its own line with ': '
and ', ' padding, about 6% of the file. One row per line keeps a data commit's diff readable (a changed row is one
changed line); no padding inside a row.

Shared words (6.192.0; the athlete, Dec 4, 2026: "No limit raise", then picked A and B of the trims measured that morning):
coach.json stood at 96% of its cap, and about 185 KB of it was the same words written again and again: the source and
note behind each comparison norm (197 norm rows, 31 distinct sources), chart point notes, and the sentence under each
level band ("95th to 99th percentile of men 30 to 39, general population (modelled), Estimated tail" on every band of
every scale). The writer keeps each repeated text once in one `words` row and writes `§<n>` in its place; the page
(words.js, which wraps dash.data before any page code reads a row) and every tool that reads the file (load() here)
put the words back, so a reader sees every field as built (scales, a JSON text, comes back compact: the same once parsed). Only the kinds in SHARED are touched, and
never a field coach/ops/contract.json promises to a connected project, nor kind, key or date.

    import coach_json; coach_json.dump(rows, fh)      # write
    rows = coach_json.load(path)["rows"]               # read, words put back
"""
import collections
import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
MARK = "§"  # §: never in a built row (dump() checks, and writes plain if one ever is)
TOKEN = re.compile(MARK + r"(\d+)")
SHARED = ("norm", "mpt", "lab_marker", "marker", "marker_scales")  # read by the page and the tools only
KEEP = {"kind", "key", "date"}
WHOLE_MIN = 24   # a whole field this long or longer, written 2+ times, is kept once
PHRASE_MIN = 8   # a phrase of a level band sentence this long or longer, written 2+ times, is kept once
PHRASE = re.compile(r"(?<=[:,.)]) ")  # a band sentence splits into phrases at ': ', ', ', '. ', ') ' and joins back with ' '


def _contract(root=ROOT):
    try:
        rows = json.load(open(os.path.join(root, "coach", "ops", "contract.json"))).get("rows", {})
        return {k: set(v.get("fields", [])) for k, v in rows.items()}
    except (OSError, ValueError):
        return {}


def _fields(row, promised):
    """The string fields of row that may carry shared words."""
    if row.get("kind") not in SHARED:
        return []
    keep = KEEP | promised.get(row.get("kind"), set())
    return [k for k, v in row.items() if k not in keep and isinstance(v, str)]


def _band_notes(text):
    """[(start, end)] of the words part of each band in a tiers string 'label|lo|hi|words|basis;...'."""
    out, pos = [], 0
    for band in text.split(";"):
        p = band.split("|")
        if len(p) > 3:
            s = pos + len(p[0]) + len(p[1]) + len(p[2]) + 3
            out.append((s, s + len(p[3])))
        pos += len(band) + 1
    return out


def _tiers_texts(row):
    """Every tiers string of a marker row: its own, and each scale's inside the scales JSON."""
    out = [row["tiers"]] if isinstance(row.get("tiers"), str) else []
    if isinstance(row.get("scales"), str) and row["scales"]:
        try:
            out += [s["tiers"] for s in json.loads(row["scales"]) if isinstance(s.get("tiers"), str)]
        except (ValueError, TypeError, KeyError):
            pass
    return out


def _phrases(note):
    return PHRASE.split(note)


def encode(rows, root=ROOT):
    """(rows with shared words as §n, words list). Rows are not changed in place; no words means rows as given."""
    promised = _contract(root)
    for r in rows:
        for k in _fields(r, promised):
            if MARK in r[k]:
                return rows, []  # a § in the data itself: write plain rather than guess
    whole, phrase = collections.Counter(), collections.Counter()
    for r in rows:
        fs = _fields(r, promised)
        for k in fs:
            if len(r[k]) >= WHOLE_MIN:
                whole[r[k]] += 1
        if "tiers" in fs or "scales" in fs:
            for t in _tiers_texts(r):
                for a, b in _band_notes(t):
                    for ph in _phrases(t[a:b]):
                        if len(ph) >= PHRASE_MIN and '"' not in ph and "\\" not in ph:
                            phrase[ph] += 1
    keep = {w: n for w, n in whole.items() if n > 1}
    for ph, n in phrase.items():
        if n > 1:
            keep[ph] = keep.get(ph, 0) + n
    # the most saved first, so the most used words get the shortest marks; ties by text, so a rebuild is stable
    words = sorted(keep, key=lambda w: (-(len(w) * keep[w]), w))
    if not words:
        return rows, []
    ix = {w: i for i, w in enumerate(words)}

    def enc_tiers(t):
        out, last = [], 0
        for a, b in _band_notes(t):
            out.append(t[last:a])
            out.append(" ".join(MARK + str(ix[ph]) if ph in ix and len(ph) >= PHRASE_MIN else ph for ph in _phrases(t[a:b])))
            last = b
        out.append(t[last:])
        return "".join(out)

    def enc_scales(s):
        try:
            sc = json.loads(s)
        except ValueError:
            return s
        if not isinstance(sc, list):
            return s
        for x in sc:
            if isinstance(x, dict) and isinstance(x.get("tiers"), str):
                x["tiers"] = enc_tiers(x["tiers"])
        return json.dumps(sc, separators=(",", ":"), ensure_ascii=False)

    out = []
    for r in rows:
        fs = _fields(r, promised)
        if not fs:
            out.append(r)
            continue
        r = dict(r)
        for k in fs:
            v = r[k]
            if v in ix and len(v) >= WHOLE_MIN and whole.get(v, 0) > 1:
                r[k] = MARK + str(ix[v])
            elif k == "tiers":
                r[k] = enc_tiers(v)
            elif k == "scales":
                r[k] = enc_scales(v)
        out.append(r)
    return out, words


def decode(rows):
    """Rows with every §n put back from the words row (which is dropped). Rows without one come back as given."""
    words = next((r.get("list") for r in rows if isinstance(r, dict) and r.get("kind") == "words"), None)
    if not words:
        return [r for r in rows if not (isinstance(r, dict) and r.get("kind") == "words")]
    put = lambda v: TOKEN.sub(lambda m: words[int(m.group(1))], v) if MARK in v else v  # noqa: E731
    out = []
    for r in rows:
        if not isinstance(r, dict) or r.get("kind") == "words":
            continue
        if r.get("kind") in SHARED:
            r = {k: put(v) if isinstance(v, str) else v for k, v in r.items()}
        out.append(r)
    return out


def load(path=None, default=None):
    """coach.json as {"rows": [...]} with the shared words put back; default when the file is missing or unreadable."""
    path = path or os.path.join(ROOT, "coach", "dashboard", "coach.json")
    try:
        d = json.load(open(path))
    except (OSError, ValueError):
        return default if default is not None else {"rows": []}
    if isinstance(d, dict) and isinstance(d.get("rows"), list):
        d = dict(d)
        d["rows"] = decode(d["rows"])
    return d


def dump(rows, fh, shared=True, root=ROOT):
    """Write {"rows": rows} to the open text file fh, one compact row per line, with a trailing newline.
    shared: keep repeated words once (a first `words` row; see the module note)."""
    words = []
    if shared:
        rows, words = encode(rows, root)
    if words:
        rows = [{"kind": "words", "list": words}] + list(rows)
    fh.write('{"rows":[\n')
    last = len(rows) - 1
    for i, row in enumerate(rows):
        fh.write(json.dumps(row, separators=(",", ":"), ensure_ascii=False))
        fh.write(",\n" if i < last else "\n")
    fh.write("]}\n")


# ---------- the page's two files (6.249.0) ----------
# Dashboard crash on open (the athlete's iPhone, Dec 16 to 17, 2026; thread "Fix dashboard crashing on open"): the phone's page
# process died while it read the whole 1.1 MB file and every tab drew from it at once. On a test page, the same page with
# only the rows Today shows opened every time. So the page gets two files: `coach` (core) with every row Today shows, the
# calcs read and a connected project reads (contract.json), and `coach_more` with the rows only Plan and Progress show,
# which the page reads (and so loads) only when the athlete leaves Today (words.js). coach/dashboard/coach.json stays the one
# whole file every tool reads; the two are built from it. A new kind goes to core unless it is named here: the safe side
# (it shows at open; the size check in size_budget.py says when core grows). A kind moves here only when Today never
# shows it: the page check harness/splittoday.js draws Today with core alone and again with every row and needs the same text.
MORE = frozenset((
    "benchmark", "brief", "brief_kpi", "brief_point", "cat_cat", "cat_input", "cat_metric", "cat_step", "checkin_task",
    "finish_cut", "finish_est", "finish_lever", "fit_group", "habits", "hrz", "kudos", "lab_gate", "lab_marker", "lab_sum",
    "lift_block", "lift_ex", "lift_hist", "lift_lib", "lift_pace", "lift_phase", "lift_proposal", "lift_routine",
    "lift_rule", "lift_station", "lift_xlib", "norm", "pbar", "pfocus", "pillar", "plan_check", "pmetric", "progress", "pstreak", "psum",
    "pwin", "race_kit", "race_note", "result", "streak", "tree_meta", "tree_node", "vo2max", "weight_reported", "zone",
))
SPLIT_DIR = os.path.join(ROOT, "coach", "dashboard", "split")  # git ignored: built from coach.json, uploaded, never committed


# Lighter open file (6.253.0; the athlete, Dec 22, 2026, picked the trims after the nightly fixer's warning that `coach at open`
# was at 91% of its cap and growing about 4 KB a day). Two more things wait for coach_more, by part rather than by kind:
# - the reading notes inside each marker's `scales` (SCALE_NOTES: the source sentence, the anchor note and the
#   population line of every comparison scale): core keeps the scales with their ladders, which Today's Skills reads to
#   find level ups, and coach_more carries one {kind: marker_scales, key, notes} row per marker, which words.js puts
#   back into the scales once coach_more lands (moving the whole scales changed Today's level ups: splittoday.js);
# - `mpt` chart points older than MPT_DAYS before the newest point: Today reads the recent ones only.
# Plan `day` rows stay whole in core: the runtime's calc "Week plan vs done" reads them and never sees coach_more, so an
# older day there would leave past weeks without their plan (the third trim measured, 23 KB, was dropped for that).
MPT_DAYS = 365
SCALE_NOTES = ("rank_src", "anchor", "population")


def _mpt_cut(rows):
    """The first date kept in core for mpt points: MPT_DAYS before the newest point ('' keeps them all)."""
    import datetime
    ds = [r.get("date") for r in rows if r.get("kind") == "mpt" and isinstance(r.get("date"), str) and len(r["date"]) >= 10]
    if not ds:
        return ""
    newest = datetime.date.fromisoformat(max(ds)[:10])
    return (newest - datetime.timedelta(days=MPT_DAYS)).isoformat()


def split(rows):
    """(core rows, more rows) from decoded rows. Core ends with one `split` row naming the second dataset, which tells the
    page to read it off Today; a core file without that row (a whole coach.json) is read as it always was."""
    cut = _mpt_cut(rows)
    core, more = [], []
    for r in rows:
        k = r.get("kind")
        if k == "split":
            continue
        if k in MORE:
            more.append(r)
        elif k == "mpt" and cut and str(r.get("date", ""))[:10] < cut:
            more.append(r)
        elif k == "marker" and r.get("scales"):
            kept, notes = _scale_parts(r["scales"])
            if notes:
                core.append(dict(r, scales=kept))
                more.append({"kind": "marker_scales", "key": r.get("key"), "notes": notes})
            else:
                core.append(r)
        else:
            core.append(r)
    return core + [{"kind": "split", "more": "coach_more", "kinds": len({r["kind"] for r in more})}], more


def _scale_parts(scales):
    """(scales without the reading notes, the notes as JSON text {scale id: {field: text}}); notes '' when none moved."""
    try:
        sc = json.loads(scales)
    except (TypeError, ValueError):
        return scales, ""
    if not isinstance(sc, list):
        return scales, ""
    notes = {}
    for x in sc:
        if isinstance(x, dict) and x.get("id"):
            n = {f: x.pop(f) for f in SCALE_NOTES if f in x}
            if n:
                notes[str(x["id"])] = n
    if not notes:
        return scales, ""
    return (json.dumps(sc, separators=(",", ":"), ensure_ascii=False),
            json.dumps(notes, separators=(",", ":"), ensure_ascii=False))


def _scale_join(scales, notes):
    try:
        sc, n = json.loads(scales), json.loads(notes)
    except (TypeError, ValueError):
        return scales
    for x in sc:
        if isinstance(x, dict) and str(x.get("id")) in n:
            x.update(n[str(x["id"])])
    return json.dumps(sc, separators=(",", ":"), ensure_ascii=False)


def join(core, more):
    """The whole rows back from the two parts, as the page sees them once coach_more lands (words.js does the same).
    Scales come back compact, like a decoded file: the same once parsed."""
    notes = {r.get("key"): r.get("notes") for r in more if r.get("kind") == "marker_scales"}
    out = [dict(r, scales=_scale_join(r["scales"], notes[r.get("key")]))
           if r.get("kind") == "marker" and r.get("key") in notes and r.get("scales") else r
           for r in core if r.get("kind") != "split"]
    return out + [r for r in more if r.get("kind") != "marker_scales"]


def write_split(src=None, out_dir=None, root=ROOT):
    """Write out_dir/coach.json (core) and out_dir/coach_more.json from the whole coach.json. Each file keeps its own
    words row, so either one decodes alone, whatever day the other was built. Returns {name: bytes}."""
    out_dir = out_dir or SPLIT_DIR
    rows = load(src or os.path.join(root, "coach", "dashboard", "coach.json"))["rows"]
    core, more = split(rows)
    os.makedirs(out_dir, exist_ok=True)
    sizes = {}
    for name, part in (("coach.json", core), ("coach_more.json", more)):
        path = os.path.join(out_dir, name)
        with open(path, "w") as fh:
            dump(part, fh, root=root)
        sizes[name] = os.path.getsize(path)
    return sizes


if __name__ == "__main__":
    import sys
    if sys.argv[1:2] == ["split"]:
        # python3 coach/tools/coach_json.py split: the two files the dashboard uploads (RUNBOOK Publish 2)
        for k, v in write_split().items():
            print(f"coach/dashboard/split/{k} {v // 1000} KB")
    else:
        print(__doc__)
