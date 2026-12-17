/* Creative Journal analyzer: the browser copy of ml/features.py + the exported linear heads.
   Runs fully on-device. No network, no API key. tests/test_parity.mjs checks it matches Python. */
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  function fnv1a(s) {
    let h = 0x811c9dc5;
    for (const b of enc.encode(s)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  const TOKEN = /[a-z0-9']+/g;
  function tokens(text) {
    const t = String(text).toLowerCase().replace(/\u2019/g, "'");
    return (t.match(TOKEN) || []).map(w => w.replace(/'/g, '')).filter(Boolean);
  }
  function b64(s) {
    if (typeof atob === 'function') { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
    return new Uint8Array(Buffer.from(s, 'base64'));
  }

  function Vectors(buf) {
    const dv = new DataView(buf);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'MSE1') throw new Error('bad vector file');
    const entries = dv.getUint32(4, true), rows = dv.getUint32(8, true), dims = dv.getUint32(12, true);
    let o = 16;
    const scale = new Float32Array(buf.slice(o, o + 4 * dims)); o += 4 * dims;
    const keys = new Uint32Array(buf.slice(o, o + 4 * entries)); o += 4 * entries;
    const rowIx = new Uint16Array(buf.slice(o, o + 2 * entries)); o += 2 * entries;
    o += (4 - (o % 4)) % 4;
    const q = new Int8Array(buf, o, rows * dims);
    this.dims = dims;
    this.get = function (w) {
      const h = fnv1a(w);
      let lo = 0, hi = keys.length;
      while (lo < hi) { const m = (lo + hi) >>> 1; if (keys[m] < h) lo = m + 1; else hi = m; }
      if (lo >= keys.length || keys[lo] !== h) return null;
      const r = rowIx[lo] * dims, v = new Float64Array(dims);
      for (let d = 0; d < dims; d++) v[d] = q[r + d] * scale[d];
      return v;
    };
  }
  const norm = v => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; return Math.sqrt(s); };

  function Analyzer(model, vecBuf) {
    const H = 1 << model.hash_bits, D = model.dims, stop = new Set(model.stopwords);
    const vec = new Vectors(vecBuf);
    const lex = model.lexicon.map(([name, words]) => {
      const vs = [];
      for (const w of words) { const v = vec.get(w); if (v) { const n = norm(v); if (n > 0) vs.push(v.map(x => x / n)); } }
      return { name, exact: new Set(words), vs };
    });
    const F = H + D + 2 * lex.length;
    const heads = {};
    for (const [k, h] of Object.entries(model.heads)) {
      const q = new Int8Array(b64(h.w).buffer);
      if (q.length !== h.labels.length * F) throw new Error('weight size mismatch in head ' + k);
      heads[k] = { labels: h.labels, q, scale: h.scale, bias: h.bias };
    }

    function sparse(text) {
      const toks = tokens(text), feats = new Set();
      for (const w of toks) {
        feats.add('w:' + w);
        const g = '<' + w + '>';
        for (const n of [3, 4]) for (let i = 0; i + n <= g.length; i++) feats.add('c:' + g.slice(i, i + n));
      }
      for (let i = 0; i + 1 < toks.length; i++) feats.add('b:' + toks[i] + ' ' + toks[i + 1]);
      const idx = [...new Set([...feats].map(f => fnv1a(f) & (H - 1)))].sort((a, b) => a - b);
      return { idx, val: idx.length ? 1 / Math.sqrt(idx.length) : 0 };
    }
    function dense(text) {
      const vs = [];
      for (const w of tokens(text)) { if (stop.has(w)) continue; const v = vec.get(w); if (v) vs.push(v); }
      const m = new Float64Array(D);
      if (!vs.length) return m;
      for (const v of vs) for (let d = 0; d < D; d++) m[d] += v[d] / vs.length;
      const n = norm(m);
      if (n > 0) for (let d = 0; d < D; d++) m[d] /= n;
      return m;
    }
    function lexical(text) {
      const toks = tokens(text).filter(w => !stop.has(w));
      const tv = [];
      for (const w of toks) { const v = vec.get(w); if (v) { const n = norm(v); if (n > 0) tv.push(v.map(x => x / n)); } }
      const out = new Float64Array(2 * lex.length);
      lex.forEach((L, i) => {
        let hits = 0; for (const w of toks) if (L.exact.has(w)) hits++;
        out[2 * i] = Math.min(hits, 3) / 3;
        if (tv.length && L.vs.length) {
          let best = -Infinity;
          for (const t of tv) for (const s of L.vs) { let dot = 0; for (let d = 0; d < D; d++) dot += t[d] * s[d]; if (dot > best) best = dot; }
          out[2 * i + 1] = best;
        }
      });
      return out;
    }
    function softmax(z) { const m = Math.max(...z); const e = z.map(x => Math.exp(x - m)); const s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s); }

    function sentence(text) {
      const sp = sparse(text), de = dense(text), lx = lexical(text), out = {};
      for (const [k, h] of Object.entries(heads)) {
        const z = h.labels.map((_, c) => {
          const base = c * F; let s = 0;
          for (const i of sp.idx) s += h.q[base + i] * sp.val;
          for (let d = 0; d < D; d++) s += h.q[base + H + d] * de[d] * model.alpha;
          for (let l = 0; l < lx.length; l++) s += h.q[base + H + D + l] * lx[l] * model.beta;
          return s * h.scale[c] + h.bias[c];
        });
        const p = softmax(z);
        out[k] = Object.fromEntries(h.labels.map((l, i) => [l, p[i]]));
      }
      return out;
    }

    function splitSentences(text) {
      return String(text).split(/(?<=[.!?])\s+|\n+|;\s*|\s+(?:but|and then|also)\s+(?=\w)/i)
        .map(s => s.trim()).filter(s => tokens(s).length >= 2);
    }
    const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0];

    function analyze(text) {
      let parts = splitSentences(text);
      if (!parts.length && tokens(text).length) parts = [String(text).trim()];
      const sents = parts.map(s => {
        const p = sentence(s); const [cat, cp] = top(p.category); const [type, tp] = top(p.type); const [mood, mp] = top(p.mood);
        return { text: s, p, cat, cp, type, tp, mood, mp, w: Math.max(1, tokens(s).length) };
      });
      // topics can change inside one long sentence ("finished the assignment and hit a deadlift PR"),
      // so categories also look at clauses of 3+ words
      const clauses = [];
      for (const s of sents) {
        const parts = s.text.split(/,\s*|\s+and\s+/i).filter(c => tokens(c).length >= 3);
        if (parts.length > 1) for (const c of parts) clauses.push(sentence(c).category);
      }
      const pool = sents.map(s => s.p.category).concat(clauses);
      const cats = {};
      for (const c of model.heads.category.labels) cats[c] = pool.length ? Math.max(...pool.map(p => p[c])) : 0;
      const ranked = Object.entries(cats).sort((a, b) => b[1] - a[1]);
      const chosen = ranked.filter(([, v], i) => i === 0 || (v >= 0.45 && v >= 0.6 * ranked[0][1])).slice(0, 3);
      const W = sents.reduce((a, s) => a + s.w, 0) || 1;
      const moodScore = sents.reduce((a, s) => a + s.w * (s.p.mood.pos - s.p.mood.neg), 0) / W;
      const pick = t => sents.filter(s => s.type === t && s.tp >= 0.5).map(s => s.text);
      const kw = {};
      for (const w of tokens(text)) if (!stop.has(w) && w.length > 2 && !/^\d+$/.test(w)) kw[w] = (kw[w] || 0) + 1;
      return {
        cats: ranked[0] && ranked[0][1] >= 0.35 ? chosen.map(([id, score]) => ({ id, label: model.categories[id], score })) : [{ id: 'general', label: 'General', score: ranked[0] ? ranked[0][1] : 0 }],
        catScores: cats,
        mood: moodScore > 0.2 ? 'pos' : moodScore < -0.2 ? 'neg' : 'neu',
        moodScore,
        wins: pick('win'), goals: pick('goal'), struggles: pick('struggle'), gratitude: pick('gratitude'), reflections: pick('reflection'),
        sentences: sents.map(s => ({ text: s.text, cat: s.cat, type: s.type, mood: s.mood })),
        keywords: Object.entries(kw).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w),
        source: 'local'
      };
    }
    return { sentence, analyze, splitSentences, tokens, categories: model.categories, version: model.version };
  }

  const api = { Analyzer, fnv1a, tokens };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.JournalModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
