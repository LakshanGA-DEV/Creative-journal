"""Train the Creative Journal analyzer and export it for the browser.

Three linear heads share one feature vector:
  category (8 life areas), mood (pos/neu/neg), sentence type (win/goal/struggle/reflection/gratitude).
Features: hashed words, word pairs and character n-grams (typo-tolerant) + a 64-d mean word vector
(the compressed spaCy vectors from Mindscape Studio). Model choice uses 5-fold cross-validation on the
training sentences only. The sealed test set is scored by ml/evaluate.py, never here.

Usage: python3 ml/train.py
"""
import base64
import csv
import hashlib
import json
import os
import random
import sys

import numpy as np
from scipy import sparse
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import StratifiedKFold

sys.path.insert(0, os.path.dirname(__file__))
from features import DIMS, H, STOP, HASH_BITS, Lexicon, Vectors, dense_features, sparse_features  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = 7
BETA = 1.0
LEX = None
CATS = ["study", "projects", "career", "health", "hobbies", "people", "mind", "habits"]
MOODS = ["neg", "neu", "pos"]
TYPES = ["win", "goal", "struggle", "reflection", "gratitude"]

# GoEmotions (Google Research, Apache-2.0) -> mood, following the paper's sentiment grouping;
# ambiguous emotions and "neutral" become neu.
POS = "admiration amusement approval caring desire excitement gratitude joy love optimism pride relief".split()
NEG = "anger annoyance disappointment disapproval disgust embarrassment fear grief nervousness remorse sadness".split()
EMO = "admiration amusement anger annoyance approval caring confusion curiosity desire disappointment disapproval disgust embarrassment excitement fear gratitude grief joy love nervousness optimism pride realization relief remorse sadness surprise neutral".split()


def load_tsv(path):
    rows = []
    for line in open(path, encoding="utf8"):
        if line.startswith("#") or not line.strip():
            continue
        c, m, t, text = line.rstrip("\n").split("\t")
        rows.append((text, c, m, t))
    return rows


def load_goemotions(path, n, rng):
    out = []
    for r in csv.reader(open(path, encoding="utf8"), delimiter="\t"):
        labs = {EMO[int(i)] for i in r[1].split(",")}
        p, q = bool(labs & set(POS)), bool(labs & set(NEG))
        if p and q:
            continue
        text = r[0]
        if "[NAME]" in text or len(text.split()) < 4:
            continue
        out.append((text, "pos" if p else "neg" if q else "neu"))
    rng.shuffle(out)
    by = {m: [x for x in out if x[1] == m] for m in MOODS}
    k = n // 3
    return by["neg"][:k] + by["neu"][:k] + by["pos"][:k]


def matrix(texts, vec, alpha):
    rows, cols, vals = [], [], []
    for i, t in enumerate(texts):
        idx, val = sparse_features(t)
        rows += [i] * len(idx); cols += list(idx); vals += list(val)
    S = sparse.csr_matrix((vals, (rows, cols)), shape=(len(texts), H))
    D = np.array([dense_features(t, vec) for t in texts]) * alpha
    L = np.array([LEX.features(t, vec) for t in texts]) * BETA
    return sparse.hstack([S, sparse.csr_matrix(D), sparse.csr_matrix(L)]).tocsr()


def fit(X, y, C, w=None):
    m = LogisticRegression(C=C, max_iter=4000, class_weight="balanced")
    m.fit(X, y, sample_weight=w)
    return m


def cv_score(texts, y, vec, alpha, C, extra=None, extra_w=1.0):
    """5-fold CV on journal sentences; optional extra data is added to every training fold."""
    skf = StratifiedKFold(5, shuffle=True, random_state=SEED)
    X = matrix(texts, vec, alpha)
    XE = matrix([e[0] for e in extra], vec, alpha) if extra else None
    yE = np.array([e[1] for e in extra]) if extra else None
    preds = np.empty(len(y), dtype=object)
    for tr, te in skf.split(texts, y):
        Xtr, ytr, w = X[tr], y[tr], np.ones(len(tr))
        if extra:
            Xtr = sparse.vstack([Xtr, XE]); ytr = np.concatenate([ytr, yE])
            w = np.concatenate([w * extra_w, np.ones(len(yE))])
        preds[te] = fit(Xtr, ytr, C, w).predict(X[te])
    return accuracy_score(y, preds), f1_score(y, preds, average="macro")


def quantize(coef):
    scale = np.maximum(np.abs(coef).max(axis=1), 1e-9) / 127.0
    q = np.round(coef / scale[:, None]).astype(np.int8)
    return q, scale


def export_head(model, labels):
    order = [list(model.classes_).index(l) for l in labels]
    coef, bias = model.coef_[order], model.intercept_[order]
    q, scale = quantize(coef)
    return {"labels": labels, "scale": [float(s) for s in scale], "bias": [float(b) for b in bias],
            "w": base64.b64encode(q.tobytes()).decode()}, q.astype(np.float64) * scale[:, None], bias


def main():
    rng = random.Random(SEED)
    global LEX
    vec = Vectors(os.path.join(ROOT, "app", "model", "vectors.bin"))
    LEX = Lexicon(os.path.join(ROOT, "ml", "lexicon.json"), vec, CATS)
    train = load_tsv(os.path.join(ROOT, "ml", "data", "train.tsv"))
    texts = [r[0] for r in train]
    y = {"category": np.array([r[1] for r in train]), "mood": np.array([r[2] for r in train]), "type": np.array([r[3] for r in train])}
    ge_path = os.environ.get("GOEMOTIONS", "/tmp/ge_train.tsv")
    ge = load_goemotions(ge_path, 6000, rng) if os.path.exists(ge_path) else []

    report = {"train_sentences": len(texts), "goemotions_used_for_mood": len(ge), "cv": {}}
    best, allopts = {}, {}
    for head in ["category", "type", "mood"]:
        options = []
        for alpha in [0.5, 1.0]:
            for C in [2.0, 8.0]:
                extras = [None] if head != "mood" or not ge else [None, ge]
                for ex in extras:
                    acc, f1 = cv_score(texts, y[head], vec, alpha, C, ex, extra_w=6.0)
                    key = f"alpha={alpha} C={C} goemotions={'yes' if ex else 'no'}"
                    options.append((f1, acc, alpha, C, ex is not None, key))
                    print(head, key, round(acc, 3), round(f1, 3))
        options.sort(key=lambda o: (-o[0], -o[1]))
        report["cv"][head] = [{"config": o[5], "accuracy": round(o[1], 3), "macro_f1": round(o[0], 3)} for o in options]
        best[head] = options[0]
        allopts[head] = options

    # one shared alpha keeps the browser simple: use the category head's choice for all heads
    alpha = best["category"][2]
    X = matrix(texts, vec, alpha)
    heads, deq = {}, {}
    for head, labels in [("category", CATS), ("mood", MOODS), ("type", TYPES)]:
        pick = sorted([o for o in allopts[head] if o[2] == alpha], key=lambda o: (-o[0], -o[1]))[0]
        C, use_ge = pick[3], pick[4]
        Xh, yh, w = X, y[head], np.ones(len(texts))
        if use_ge:
            XE = matrix([e[0] for e in ge], vec, alpha)
            Xh = sparse.vstack([X, XE]); yh = np.concatenate([yh, [e[1] for e in ge]])
            w = np.concatenate([w * 6.0, np.ones(len(ge))])
        m = fit(Xh, yh, C, w)
        heads[head], W, bias = export_head(m, labels)
        deq[head] = (W, bias)
        report.setdefault("chosen", {})[head] = {"C": C, "alpha": alpha, "goemotions": use_ge}

    model = {
        "name": "creative-journal-analyzer", "version": "1.1.0",
        "hash_bits": HASH_BITS, "dims": DIMS, "alpha": alpha, "beta": BETA,
        "lexicon": [[c, sorted(LEX.exact[c])] for c in LEX.cats],
        "stopwords": sorted(STOP), "heads": heads,
        "categories": {"study": "Study & learning", "projects": "Projects & coding", "career": "Career & goals",
                        "health": "Health & fitness", "hobbies": "Hobbies & chess", "people": "People & family",
                        "mind": "Mind & feelings", "habits": "Habits & discipline"},
        "train_sha256": hashlib.sha256(open(os.path.join(ROOT, "ml", "data", "train.tsv"), "rb").read()).hexdigest(),
    }
    out = os.path.join(ROOT, "app", "model", "journal-model.json")
    json.dump(model, open(out, "w"), separators=(",", ":"))
    json.dump(report, open(os.path.join(ROOT, "reports", "training_report.json"), "w"), indent=1)
    print("chosen", report["chosen"], "model bytes", os.path.getsize(out))


if __name__ == "__main__":
    main()
