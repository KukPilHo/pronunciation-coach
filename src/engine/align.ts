// CTC forced alignment (Viterbi): place the expected phoneme sequence onto
// the model's frame-by-frame probabilities.

export interface AlignedPhoneme {
  /** First and last frame assigned to this phoneme. */
  start: number;
  end: number;
}

/**
 * @param probs  T×V row-major probabilities (already softmaxed)
 * @param sets   for each expected phoneme, the vocab ids accepted for it
 */
export function forcedAlign(
  probs: Float32Array,
  T: number,
  V: number,
  sets: number[][],
  blankId: number,
): AlignedPhoneme[] | null {
  const N = sets.length;
  if (N === 0 || T === 0) return null;
  const S = 2 * N + 1;
  if (T < N) return null; // not enough audio to place every phoneme

  const NEG = -1e30;
  const emit = (t: number, s: number): number => {
    if (s % 2 === 0) return Math.log(probs[t * V + blankId] + 1e-10);
    const set = sets[(s - 1) >> 1];
    let p = 0;
    for (let k = 0; k < set.length; k++) p += probs[t * V + set[k]];
    return Math.log(Math.min(p, 1) + 1e-10);
  };
  // Adjacent identical phonemes need a blank between them.
  const canSkip = (s: number): boolean => {
    if (s % 2 === 0 || s < 3) return false;
    return sets[(s - 1) >> 1][0] !== sets[(s - 3) >> 1][0];
  };

  let prev = new Float64Array(S).fill(NEG);
  let cur = new Float64Array(S).fill(NEG);
  const back = new Int8Array(T * S); // 0 stay, 1 from s-1, 2 from s-2

  prev[0] = emit(0, 0);
  prev[1] = emit(0, 1);
  for (let t = 1; t < T; t++) {
    cur.fill(NEG);
    const lo = Math.max(0, S - 2 * (T - t));
    const hi = Math.min(S - 1, 2 * t + 1);
    for (let s = lo; s <= hi; s++) {
      let best = prev[s];
      let from = 0;
      if (s >= 1 && prev[s - 1] > best) {
        best = prev[s - 1];
        from = 1;
      }
      if (canSkip(s) && prev[s - 2] > best) {
        best = prev[s - 2];
        from = 2;
      }
      if (best <= NEG / 2) continue;
      cur[s] = best + emit(t, s);
      back[t * S + s] = from;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }

  let s = prev[S - 1] >= prev[S - 2] ? S - 1 : S - 2;
  if (prev[s] <= NEG / 2) return null;

  const out: AlignedPhoneme[] = Array.from({ length: N }, () => ({ start: -1, end: -1 }));
  for (let t = T - 1; t >= 0; t--) {
    if (s % 2 === 1) {
      const p = (s - 1) >> 1;
      if (out[p].end < 0) out[p].end = t;
      out[p].start = t;
    }
    s -= back[t * S + s];
  }
  return out.every((p) => p.start >= 0) ? out : null;
}
