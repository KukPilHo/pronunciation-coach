// Recording quality check. Automatic scoring is much less reliable on quiet,
// noisy or clipped audio (Azure also asks for clean, close-mic recordings),
// so poor audio makes every flag "uncertain" and asks for a retake.
import type { AudioQuality } from './types';

const FRAME = 320; // 20 ms at 16 kHz

export function assessQuality(audio: Float32Array): AudioQuality {
  const n = Math.floor(audio.length / FRAME);
  if (n < 5) return { level: 'poor', peakDb: -100, noiseDb: -100, snrDb: 0, clipped: 0, warnings: ['녹음이 너무 짧아요.'] };
  const db = new Float32Array(n);
  let clipped = 0;
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) {
      const x = audio[i];
      sum += x * x;
      if (Math.abs(x) >= 0.99) clipped++;
    }
    db[f] = 10 * Math.log10(sum / FRAME + 1e-10);
  }
  const sorted = Float32Array.from(db).sort();
  const peakDb = sorted[Math.floor(0.95 * (n - 1))];
  const noiseDb = sorted[Math.floor(0.1 * (n - 1))];
  const snrDb = peakDb - noiseDb;
  const clippedShare = clipped / audio.length;

  const warnings: string[] = [];
  let level: AudioQuality['level'] = 'good';
  const worse = (l: AudioQuality['level']) => {
    if (l === 'poor' || (l === 'fair' && level === 'good')) level = l;
  };
  if (peakDb < -45) {
    warnings.push('목소리가 너무 작게 녹음됐어요. 마이크에 조금 더 가까이 대고 읽어 주세요.');
    worse('poor');
  } else if (peakDb < -35) {
    warnings.push('목소리가 조금 작아요. 마이크 가까이에서 또렷하게 읽어 주세요.');
    worse('fair');
  }
  if (snrDb < 12) {
    warnings.push('주변 소리가 커서 목소리와 잘 구별되지 않아요. 조용한 곳에서 녹음해 주세요.');
    worse('poor');
  } else if (snrDb < 20) {
    warnings.push('주변 소음이 조금 들려요.');
    worse('fair');
  }
  if (clippedShare > 0.01) {
    warnings.push('소리가 너무 커서 찢어졌어요. 마이크에서 조금 떨어져 읽어 주세요.');
    worse('poor');
  } else if (clippedShare > 0.001) {
    warnings.push('소리가 조금 커요.');
    worse('fair');
  }
  const r = (x: number) => Math.round(x * 10) / 10;
  return { level, peakDb: r(peakDb), noiseDb: r(noiseDb), snrDb: r(snrDb), clipped: Math.round(clippedShare * 10000) / 10000, warnings };
}
