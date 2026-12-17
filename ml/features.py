"""Feature extraction shared by training and evaluation.

The browser copy of this logic lives in app/model.js. Both must stay identical:
tests/test_parity.mjs checks that they give the same probabilities.
"""
import re
import struct

import numpy as np

HASH_BITS = 14
H = 1 << HASH_BITS
DIMS = 64

STOP = set("""a an the and or but so to of in on at for with from by as is are was were be been it this that these those
i we you he she they me my our your their them us also then just very really can could should would will shall may might
must need needs have has had do does did dont im its there here about into over after before up down out off
again once all any each few more most other some such only own same than too im""".split())

TOKEN = re.compile(r"[a-z0-9']+")


def fnv1a(s):
    h = 0x811C9DC5
    for b in s.encode("utf8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def tokens(text):
    t = text.lower().replace("\u2019", "'")
    return [w.replace("'", "") for w in TOKEN.findall(t) if w.replace("'", "")]


def sparse_features(text):
    """Binary hashed features: words, word pairs and character 3- and 4-grams, L2-normalised."""
    toks = tokens(text)
    feats = set()
    for w in toks:
        feats.add("w:" + w)
        g = "<" + w + ">"
        for n in (3, 4):
            for i in range(len(g) - n + 1):
                feats.add("c:" + g[i:i + n])
    for a, b in zip(toks, toks[1:]):
        feats.add("b:" + a + " " + b)
    idx = sorted({fnv1a(f) & (H - 1) for f in feats})
    if not idx:
        return np.array([], np.int64), np.array([], np.float64)
    val = np.full(len(idx), 1.0 / np.sqrt(len(idx)))
    return np.array(idx, np.int64), val


class Vectors:
    """Reads the word-vector file (format MSE1, made for Mindscape Studio from spaCy en_core_web_md)."""

    def __init__(self, path):
        b = open(path, "rb").read()
        assert b[:4] == b"MSE1"
        entries, rows, dims = struct.unpack("<III", b[4:16])
        assert dims == DIMS
        o = 16
        self.scale = np.frombuffer(b, np.float32, dims, o).astype(np.float64); o += 4 * dims
        self.keys = np.frombuffer(b, np.uint32, entries, o); o += 4 * entries
        self.rows = np.frombuffer(b, np.uint16, entries, o); o += 2 * entries
        o += (4 - o % 4) % 4
        self.q = np.frombuffer(b, np.int8, rows * dims, o).reshape(rows, dims)

    def get(self, w):
        h = fnv1a(w)
        i = np.searchsorted(self.keys, h)
        if i < len(self.keys) and self.keys[i] == h:
            return self.q[self.rows[i]].astype(np.float64) * self.scale
        return None


def dense_features(text, vec):
    vs = [v for v in (vec.get(w) for w in tokens(text) if w not in STOP) if v is not None]
    if not vs:
        return np.zeros(DIMS)
    m = np.mean(vs, axis=0)
    n = np.linalg.norm(m)
    return m / n if n > 0 else m


class Lexicon:
    """Semantic keyword features: for each category, how close the note's words come to that
    category's seed words (cosine of word vectors), plus a count of exact seed hits."""

    def __init__(self, path, vec, cats):
        import json
        seeds = json.load(open(path))
        cats = list(cats) + sorted(k for k in seeds if k.startswith("_"))
        self.cats = cats
        self.exact = {c: set(seeds[c]) for c in cats}
        self.vecs = {}
        for c in cats:
            vs = [vec.get(w) for w in seeds[c]]
            vs = [v / np.linalg.norm(v) for v in vs if v is not None and np.linalg.norm(v) > 0]
            self.vecs[c] = np.array(vs)

    def features(self, text, vec):
        toks = [w for w in tokens(text) if w not in STOP]
        out = np.zeros(2 * len(self.cats))
        tv = []
        for w in toks:
            v = vec.get(w)
            if v is not None and np.linalg.norm(v) > 0:
                tv.append(v / np.linalg.norm(v))
        for i, c in enumerate(self.cats):
            hits = sum(1 for w in toks if w in self.exact[c])
            out[2 * i] = min(hits, 3) / 3.0
            if tv and len(self.vecs[c]):
                sims = np.array(tv) @ self.vecs[c].T
                out[2 * i + 1] = float(sims.max())
        return out
