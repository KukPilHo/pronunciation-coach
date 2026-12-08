// Debug: what phonemes the model hears (greedy CTC) for a synthesized sentence.
import { KokoroTTS } from 'kokoro-js';
import { loadModel } from '../src/engine/w2v';
import { AutoProcessor } from '@huggingface/transformers';

const texts = process.argv.slice(2);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const m: any = await loadModel();
const id2 = Object.fromEntries(Object.entries(m.vocab).map(([k, v]) => [v, k]));
for (const t of texts) {
  const a = await tts.generate(t, { voice: 'af_heart' });
  const x = a.audio as Float32Array;
  const n = Math.floor((x.length * 16000) / a.sampling_rate);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[Math.floor((i * a.sampling_rate) / 16000)];
  const { logits } = await m.model(await m.processor(y));
  const [, T, V] = logits.dims;
  const d = logits.data as Float32Array;
  const out: string[] = [];
  let prev = -1;
  for (let f = 0; f < T; f++) {
    let b = 0, bv = -1e9;
    for (let v = 0; v < V; v++) if (d[f * V + v] > bv) { bv = d[f * V + v]; b = v; }
    if (b !== prev && b !== m.blankId) out.push(id2[b]);
    prev = b;
  }
  console.log(JSON.stringify(t), '=>', out.join(' '));
}
void AutoProcessor;
