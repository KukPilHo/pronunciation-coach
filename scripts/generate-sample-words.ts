// Pre-generate standalone Kokoro native word audio for every unique word in the
// 12 seeded sample sentences so clicking "모범" plays a crisp, studio-quality
// pronunciation in the exact same voice (af_heart) with zero sentence-slicing artifacts.
import fs from 'node:fs';
import path from 'node:path';
import { KokoroTTS } from 'kokoro-js';

const VOICE = 'af_heart';

const SENTENCES = [
  'A hare was very proud of how fast he could run.',
  'He laughed at the tortoise for being so slow.',
  '"Let us have a race," said the tortoise with a quiet smile.',
  'The hare thought this was a very funny idea.',
  'The race began, and the hare ran far ahead through the valley.',
  'Feeling sure that he would win, he lay down under a tree to rest.',
  'Soon he fell fast asleep in the warm afternoon sun.',
  'The tortoise walked on, one careful step after another.',
  'He never stopped, and he never looked back.',
  'When the hare woke up, the tortoise was already near the finish line.',
  'The hare ran as fast as he could, but it was too late.',
  'Slow and steady wins the race.',
];

function trimSilence(samples: Float32Array, sampleRate: number, threshold = 0.008): Float32Array {
  let start = 0;
  let end = samples.length - 1;
  while (start < end && Math.abs(samples[start]) < threshold) start++;
  while (end > start && Math.abs(samples[end]) < threshold) end--;
  const padStart = Math.max(0, start - Math.floor(sampleRate * 0.04));
  const padEnd = Math.min(samples.length, end + Math.floor(sampleRate * 0.08));
  return samples.slice(padStart, padEnd);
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

const wordSet = new Set<string>();
for (const s of SENTENCES) {
  for (const m of s.toLowerCase().match(/[a-z]+(?:['’][a-z]+)*/g) ?? []) {
    wordSet.add(m.replace(/’/g, "'"));
  }
}
const words = [...wordSet].sort();

const outDir = path.resolve(process.cwd(), 'public/sample-audio/words');
fs.mkdirSync(outDir, { recursive: true });

console.log(`Loading Kokoro TTS (q8) for ${words.length} unique words...`);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });

let totalBytes = 0;
const index: Record<string, string> = {};

for (let i = 0; i < words.length; i++) {
  const w = words[i];
  const file = `${w.replace(/[^a-z0-9]/g, '_')}.wav`;
  // Trailing period encourages clear, steady single-word declarative intonation.
  const out = await tts.generate(`${w}.`, { voice: VOICE as any });
  const trimmed = trimSilence(out.audio as Float32Array, out.sampling_rate);
  const wav = encodeWavBuffer(trimmed, out.sampling_rate);
  fs.writeFileSync(path.join(outDir, file), wav);
  totalBytes += wav.length;
  index[w] = file;
  if ((i + 1) % 10 === 0 || i === words.length - 1) {
    console.log(`[${i + 1}/${words.length}] ${w} -> ${file} (${Math.round(wav.length / 1024)} KB)`);
  }
}

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ voice: VOICE, words: index }, null, 2));
console.log(`Done! ${words.length} words, total ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
