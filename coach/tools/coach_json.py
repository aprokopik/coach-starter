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
SHARED = ("norm", "mpt", "lab_marker", "marker")  # read by the page and the tools only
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
