// Shared by generate-sample-audio.ts and generate-pilot-audio.ts: synthesize
// native Kokoro audio for a list of sentences and profile it with wav2vec2
// (word timestamps, stress), writing NN.wav + manifest.json into public/<dir>.
// The app loads these with data/prepare.ts so nobody downloads the TTS model.
import fs from 'node:fs';
import path from 'node:path';
import { KokoroTTS } from 'kokoro-js';
import { profileLocal } from '../src/engine/w2v';

export const VOICE = 'af_heart';

function resampleLinear(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const n = Math.floor((x.length * to) / from);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const a = Math.floor(p);
    const b = Math.min(a + 1, x.length - 1);
    y[i] = x[a] + (x[b] - x[a]) * (p - a);
  }
  return y;
}

function encodeWavBuffer(samples: Float32Array, sampleRate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2);
  }
  return buf;
}

export async function generatePack(dir: string, sentences: string[]) {
  const outDir = path.resolve(process.cwd(), 'public', dir);
  fs.mkdirSync(outDir, { recursive: true });

  console.log('Loading Kokoro TTS (q8)...');
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });

  const items = [];
  let totalBytes = 0;
  for (let i = 0; i < sentences.length; i++) {
    const order = i + 1;
    const text = sentences[i];
    const file = `${String(order).padStart(2, '0')}.wav`;

    const out = await tts.generate(text, { voice: VOICE as any });
    const raw = out.audio as Float32Array;
    const sr = out.sampling_rate;
    const wav = encodeWavBuffer(raw, sr);
    fs.writeFileSync(path.join(outDir, file), wav);
    totalBytes += wav.length;

    const reference = await profileLocal(resampleLinear(raw, sr, 16000), text);
    const durationSec = Math.round((raw.length / sr) * 1000) / 1000;
    items.push({ order, text, file, durationSec, reference });
    console.log(`[${order}/${sentences.length}] ${file} (${Math.round(wav.length / 1024)} KB, ${durationSec}s, ${reference.words.length} words)`);
  }

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ version: 1, provider: 'kokoro', voice: VOICE, items }, null, 2));
  console.log(`Done! ${dir}: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
}
