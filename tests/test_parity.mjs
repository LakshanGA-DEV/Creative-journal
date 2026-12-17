// Checks that the browser analyzer (app/model.js) gives the same probabilities as Python (ml/evaluate.py).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Analyzer } = require('../app/model.js');
const model = JSON.parse(readFileSync(new URL('../app/model/journal-model.json', import.meta.url)));
const buf = Buffer.from(readFileSync(new URL('../app/model/vectors.b64.txt', import.meta.url), 'utf8'), 'base64');
const a = Analyzer(model, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const fx = JSON.parse(readFileSync(new URL('./fixtures/parity.json', import.meta.url)));
let worst = 0, n = 0;
for (const { text, probs } of fx) {
  const js = a.sentence(text);
  for (const head of Object.keys(probs)) for (const [l, p] of Object.entries(probs[head])) { worst = Math.max(worst, Math.abs(p - js[head][l])); n++; }
}
const t0 = performance.now(); for (const { text } of fx) a.analyze(text); const ms = (performance.now() - t0) / fx.length;
console.log(`compared ${n} probabilities over ${fx.length} sentences, max difference ${worst.toExponential(2)}, ${ms.toFixed(1)} ms per note`);
if (worst > 1e-6) { console.error('PARITY FAILED'); process.exit(1); }
console.log('parity OK');
