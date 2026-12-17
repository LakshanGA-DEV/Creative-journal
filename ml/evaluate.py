"""Score the exported model (app/model/journal-model.json) on the SEALED test set.

Uses the int8 weights exactly as the browser sees them. Also measures:
  - robustness to typos (each longer word has a 25% chance of one swap/drop/double),
  - multi-topic notes (two sealed sentences from different categories joined into one note),
  - simple baselines (majority class, exact keyword counting).
Usage: python3 ml/evaluate.py   -> reports/eval_report.json
"""
import base64
import hashlib
import json
import os
import random
import sys
from collections import Counter

import numpy as np
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score

sys.path.insert(0, os.path.dirname(__file__))
from features import H, STOP, Vectors, dense_features, sparse_features, tokens  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Model:
    def __init__(self):
        self.m = json.load(open(os.path.join(ROOT, "app", "model", "journal-model.json")))
        self.vec = Vectors(os.path.join(ROOT, "app", "model", "vectors.bin"))
        self.lex = []
        for name, words in self.m["lexicon"]:
            vs = [self.vec.get(w) for w in words]
            vs = [v / np.linalg.norm(v) for v in vs if v is not None and np.linalg.norm(v) > 0]
            self.lex.append((set(words), np.array(vs)))
        self.F = H + self.m["dims"] + 2 * len(self.lex)
        self.heads = {}
        for k, h in self.m["heads"].items():
            q = np.frombuffer(base64.b64decode(h["w"]), np.int8).reshape(len(h["labels"]), self.F)
            self.heads[k] = (h["labels"], q.astype(np.float64) * np.array(h["scale"])[:, None], np.array(h["bias"]))

    def x(self, text):
        x = np.zeros(self.F)
        idx, val = sparse_features(text)
        x[idx] = val
        x[H:H + self.m["dims"]] = dense_features(text, self.vec) * self.m["alpha"]
        toks = [w for w in tokens(text) if w not in STOP]
        tv = [v / np.linalg.norm(v) for v in (self.vec.get(w) for w in toks) if v is not None and np.linalg.norm(v) > 0]
        o = H + self.m["dims"]
        for i, (exact, vs) in enumerate(self.lex):
            x[o + 2 * i] = min(sum(w in exact for w in toks), 3) / 3.0 * self.m["beta"]
            if tv and len(vs):
                x[o + 2 * i + 1] = float((np.array(tv) @ vs.T).max()) * self.m["beta"]
        return x

    def probs(self, text):
        x = self.x(text)
        out = {}
        for k, (labels, W, b) in self.heads.items():
            z = W @ x + b
            e = np.exp(z - z.max())
            out[k] = dict(zip(labels, e / e.sum()))
        return out


def load(path):
    rows = []
    for line in open(path, encoding="utf8"):
        if line.startswith("#") or not line.strip():
            continue
        c, m, t, text = line.rstrip("\n").split("\t")
        rows.append({"text": text, "category": c, "mood": m, "type": t})
    return rows


def typo(text, rng):
    out = []
    for w in text.split():
        if len(w) > 3 and rng.random() < 0.25:
            i = rng.randrange(1, len(w) - 1)
            op = rng.choice(["swap", "drop", "double"])
            w = w[:i] + w[i + 1] + w[i] + w[i + 2:] if op == "swap" else w[:i] + w[i + 1:] if op == "drop" else w[:i] + w[i] + w[i:]
        out.append(w)
    return " ".join(out)


def score(model, rows, head):
    y = [r[head] for r in rows]
    p = [max(model.probs(r["text"])[head].items(), key=lambda kv: kv[1])[0] for r in rows]
    return y, p


def main():
    model = Model()
    sealed_path = os.path.join(ROOT, "ml", "data", "sealed_test.tsv")
    digest = hashlib.sha256(open(sealed_path, "rb").read()).hexdigest()
    expected = open(os.path.join(ROOT, "ml", "data", "sealed_test.sha256")).read().split()[0]
    assert digest == expected, "sealed test file changed"
    rows = load(sealed_path)
    train = load(os.path.join(ROOT, "ml", "data", "train.tsv"))
    rng = random.Random(11)
    report = {"model_version": model.m["version"], "sealed_sha256": digest, "sealed_sentences": len(rows), "heads": {}}
    for head in ["category", "mood", "type"]:
        y, p = score(model, rows, head)
        noisy = [dict(r, text=typo(r["text"], rng)) for r in rows]
        yn, pn = score(model, noisy, head)
        maj = Counter(r[head] for r in train).most_common(1)[0][0]
        labels = model.heads[head][0]
        report["heads"][head] = {
            "accuracy": round(accuracy_score(y, p), 3), "macro_f1": round(f1_score(y, p, average="macro"), 3),
            "accuracy_with_typos": round(accuracy_score(yn, pn), 3),
            "majority_baseline_accuracy": round(accuracy_score(y, [maj] * len(y)), 3),
            "labels": labels, "confusion": confusion_matrix(y, p, labels=labels).tolist(),
            "per_class_f1": dict(zip(labels, [round(v, 3) for v in f1_score(y, p, labels=labels, average=None)])),
            "errors": [{"text": r["text"], "true": t, "pred": q} for r, t, q in zip(rows, y, p) if t != q],
        }
    # keyword-counting baseline for categories
    lexmap = {name: words for name, words in model.m["lexicon"] if not name.startswith("_")}
    kp = []
    for r in rows:
        toks = tokens(r["text"])
        hits = {c: sum(w in set(ws) for w in toks) for c, ws in lexmap.items()}
        kp.append(max(hits, key=hits.get))
    report["heads"]["category"]["keyword_baseline_accuracy"] = round(accuracy_score([r["category"] for r in rows], kp), 3)

    # multi-topic notes: does the note-level aggregation find both categories?
    pairs, found_both, found_one = 0, 0, 0
    by = {}
    for r in rows:
        by.setdefault(r["category"], []).append(r)
    cats = sorted(by)
    for i, a in enumerate(cats):
        for b in cats[i + 1:]:
            for k in range(2):
                ra, rb = by[a][k], by[b][k + 2]
                ps = [model.probs(ra["text"])["category"], model.probs(rb["text"])["category"]]
                agg = {c: max(p[c] for p in ps) for c in ps[0]}
                ranked = sorted(agg.items(), key=lambda kv: -kv[1])
                chosen = [c for j, (c, v) in enumerate(ranked) if j == 0 or (v >= 0.45 and v >= 0.6 * ranked[0][1])][:3]
                pairs += 1
                found_both += a in chosen and b in chosen
                found_one += (a in chosen) or (b in chosen)
    report["multi_topic_notes"] = {"notes": pairs, "both_topics_found": round(found_both / pairs, 3), "at_least_one_found": round(found_one / pairs, 3)}
    json.dump(report, open(os.path.join(ROOT, "reports", "eval_report.json"), "w"), indent=1)
    for h, r in report["heads"].items():
        print(h, {k: v for k, v in r.items() if k not in ("confusion", "errors", "labels", "per_class_f1")})
    print("multi-topic", report["multi_topic_notes"])


if __name__ == "__main__":
    main()
