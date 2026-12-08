// Sanity check for the pilot set: the native model audio itself should get no
// confident issues. Anything flagged here would be a false alarm for students too.
// Run after generate-pilot-audio.ts: npx tsx scripts/pilot-native-check.ts
import fs from 'node:fs';
import path from 'node:path';
import { assessLocal } from '../src/engine/w2v';

const dir = path.resolve(process.cwd(), 'public/pilot-audio');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

function readWav(file: string): { samples: Float32Array; sr: number } {
  const b = fs.readFileSync(file);
  const sr = b.readUInt32LE(24);
  const n = (b.length - 44) / 2;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = b.readInt16LE(44 + i * 2) / 0x8000;
  return { samples, sr };
}
function resample(x: Float32Array, from: number, to: number) {
  const n = Math.floor((x.length * to) / from);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const a = Math.floor(p);
    const b2 = Math.min(a + 1, x.length - 1);
    y[i] = x[a] + (x[b2] - x[a]) * (p - a);
  }
  return y;
}

let flagged = 0;
for (const item of manifest.items) {
  const { samples, sr } = readWav(path.join(dir, item.file));
  const r = await assessLocal(resample(samples, sr, 16000), item.text, item.reference);
  const sure = (r.issues ?? []).filter((i) => !i.uncertain);
  const unsure = (r.issues ?? []).filter((i) => i.uncertain);
  if (sure.length) flagged++;
  console.log(
    `${String(item.order).padStart(2)} ${r.scores.overall} ${item.text}` +
      (sure.length ? `\n   확실: ${sure.map((i) => `P${i.priority} ${i.title} [${i.words.map((w) => r.words[w]?.text).join(',')}]`).join(' / ')}` : '') +
      (unsure.length ? `\n   불확실: ${unsure.map((i) => `${i.title} [${i.words.map((w) => r.words[w]?.text).join(',')}]`).join(' / ')}` : ''),
  );
}
console.log(`\n원어민 음원에서 확실한 지적이 나온 문장: ${flagged} / ${manifest.items.length}`);
