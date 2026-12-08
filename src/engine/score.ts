// Turns model probabilities + expected phonemes into an AssessmentResult.
// Pure functions only (no DOM, no model), so the same code runs in the browser
// worker and in the Node test script.
import { forcedAlign } from './align';
import { finalize } from './finalize';
import { epentheticVowels, nasalOf } from './korean';
import { acceptedTokens, CONFUSABLE, ENGLISH_TOKENS, isTrueConsonant, isVowel, similarSound, WEAK_VOWELS } from './phonemes';
import { assessQuality } from './quality';
import type {
  AssessmentResult,
  G2PWord,
  PauseResult,
  PhonemeResult,
  ReferenceProfile,
  StressResult,
  WordResult,
} from './types';

export const ENGINE_VERSION = 'local-w2v-espeak/0.4';

/** Seconds per model output frame (wav2vec2: 320-sample stride at 16 kHz). */
export const FRAME_SEC = 0.02;
const HOP = 320;

// Calibration knobs. These were set by ear on synthetic and native samples;
// re-tune them against teacher-rated student recordings.
const CAL = {
  /** score = 100 * p^gamma, p = peak probability of the expected phoneme */
  gamma: 0.4,
  flagBelow: 60,
  substitutionMinProb: 0.35,
  /** A known-confusable partner sound heard with at least this probability counts against the phoneme. */
  confusableMinProb: 0.3,
  confusableWeight: 0.8,
  omissionMaxProb: 0.25,
  wordOmissionScore: 28,
  /** A sound heard in a phoneme's slot with at least this probability means the word was said, not skipped. */
  wordHeardProb: 0.5,
  pauseMinSec: 0.35,
  silenceDbBelowPeak: 30,
  // Confidence: a flag is shown as certain only with clear evidence.
  confidentConfusableProb: 0.4,
  confidentAltProb: 0.5,
  confidentOmissionMaxProb: 0.1,
  // Korean patterns
  nasalMinProb: 0.35,
  // CTC models mark a vowel with a one-frame spike, so a single strong frame is enough.
  epenthesisPeakProb: 0.45,
  epenthesisMinFrames: 1,
  epenthesisFrameProb: 0.3,
  epenthesisConfidentProb: 0.6,
};

export interface ModelOutput {
  probs: Float32Array;
  T: number;
  V: number;
  vocab: Record<string, number>;
  blankId: number;
}

function frameEnergyDb(audio: Float32Array, T: number): Float32Array {
  const out = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    const a = t * HOP;
    const b = Math.min(audio.length, a + 400);
    let sum = 0;
    for (let i = a; i < b; i++) sum += audio[i] * audio[i];
    out[t] = 10 * Math.log10(sum / Math.max(1, b - a) + 1e-10);
  }
  return out;
}

function percentile(values: Float32Array, q: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 1;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

interface Timeline {
  words: WordResult[];
  pauses: PauseResult[];
  speechRate: number;
  durationSec: number;
  /** Per word share of speaking time. */
  wordShares: number[];
  observedStress: (number | null)[];
}

function emptyResult(g2pWords: G2PWord[], durationSec: number, audio: Float32Array): AssessmentResult {
  const words: WordResult[] = g2pWords.map((w, index) => ({
    index,
    text: w.text,
    score: 0,
    errorType: 'omission',
    start: 0,
    end: 0,
    phonemes: w.phonemes.map((ipa) => ({ ipa, score: 0, issue: 'omission', start: 0, end: 0 })),
  }));
  const r = finalize({
    engine: 'local',
    engineVersion: ENGINE_VERSION,
    words,
    pauses: [],
    speechRate: 0,
    rateRatio: null,
    durationSec,
    quality: assessQuality(audio),
    base: { fluency: 0, prosody: null },
  });
  return {
    ...r,
    retry: '목소리가 거의 들리지 않았어요. 마이크 가까이에서 문장을 끝까지 다시 녹음해 보세요.',
    feedback: { ...r.feedback, summary: '목소리가 거의 들리지 않았어요.', tips: [] },
  };
}

function analyze(model: ModelOutput, g2pWords: G2PWord[], audio: Float32Array, poorAudio = false): Timeline | null {
  const { probs, T, V, vocab, blankId } = model;
  const flat: { word: number; pos: number; ipa: string }[] = [];
  g2pWords.forEach((w, wi) => w.phonemes.forEach((ipa, pos) => flat.push({ word: wi, pos, ipa })));
  if (flat.length === 0) return null;

  const idOf = (tok: string) => vocab[tok];
  const sets = flat.map((p) => {
    const toks = acceptedTokens(p.ipa);
    // Natives reduce the vowel of function words ("a" -> uh, "to" -> tuh).
    if (g2pWords[p.word].weak && isVowel(p.ipa)) toks.push(...WEAK_VOWELS);
    return [...new Set(toks.map(idOf).filter((x) => x !== undefined))];
  });
  const aligned = forcedAlign(probs, T, V, sets, blankId);
  if (!aligned) return null;

  const pool = ENGLISH_TOKENS.map((tok) => ({ tok, id: idOf(tok) })).filter((x) => x.id !== undefined);

  const phonemeResults: PhonemeResult[] = flat.map((p, i) => {
    const a = aligned[i];
    const winStart = i === 0 ? Math.max(0, a.start - 5) : aligned[i - 1].end + 1;
    const winEnd = i === flat.length - 1 ? Math.min(T - 1, a.end + 5) : aligned[i + 1].start - 1;
    const set = new Set(sets[i]);

    let pExp = 0;
    for (let t = a.start; t <= a.end; t++) {
      let s = 0;
      for (const id of set) s += probs[t * V + id];
      if (s > pExp) pExp = s;
    }
    pExp = Math.min(1, pExp);

    let best = 0;
    let bestTok = '';
    for (const c of pool) {
      if (set.has(c.id)) continue;
      for (let t = Math.min(winStart, a.start); t <= Math.max(winEnd, a.end); t++) {
        const v = probs[t * V + c.id];
        if (v > best) {
          best = v;
          bestTok = c.tok;
        }
      }
    }

    // Korean nasal assimilation: a word-final stop before m/n said as a nasal ("big man" → "bing man").
    const w = g2pWords[p.word];
    const nextWordFirst = g2pWords[p.word + 1]?.phonemes[0];
    const nasal = p.pos === w.phonemes.length - 1 && (nextWordFirst === 'm' || nextWordFirst === 'n') ? nasalOf(p.ipa) : undefined;

    // Known confusion pair (th/s, v/b, r/l ...) heard clearly in this slot?
    let confTok = '';
    let confP = 0;
    for (const tok of [...(CONFUSABLE[p.ipa] ?? []), ...(nasal ? [nasal] : [])]) {
      const id = idOf(tok);
      if (id === undefined || set.has(id)) continue;
      for (let t = Math.min(winStart, a.start); t <= Math.max(winEnd, a.end); t++) {
        const v = probs[t * V + id];
        if (v > confP) {
          confP = v;
          confTok = tok;
        }
      }
    }
    const confused = confP >= (nasal && confTok === nasal ? CAL.nasalMinProb : CAL.confusableMinProb);
    const effective = confused ? Math.max(0.005, pExp - confP * CAL.confusableWeight) : pExp;

    const score = Math.round(clamp(100 * Math.pow(effective, CAL.gamma)));
    const result: PhonemeResult = {
      ipa: p.ipa,
      score,
      p: Math.round(pExp * 1000) / 1000,
      alt: (confused ? confTok : bestTok) || undefined,
      altP: Math.round((confused ? confP : best) * 1000) / 1000,
      start: a.start * FRAME_SEC,
      end: (a.end + 1) * FRAME_SEC,
    };
    if (score < CAL.flagBelow) {
      let certain: boolean;
      if (confused) {
        result.issue = 'substitution';
        result.heard = confTok;
        if (nasal && confTok === nasal) result.pattern = 'nasalization';
        certain = confP >= CAL.confidentConfusableProb;
      } else if (best >= CAL.substitutionMinProb && best > pExp) {
        result.issue = 'substitution';
        result.heard = bestTok;
        certain = best >= CAL.confidentAltProb && best >= 1.5 * pExp;
      } else if (Math.max(best, pExp) < CAL.omissionMaxProb) {
        result.issue = 'omission';
        certain = Math.max(best, pExp) < CAL.confidentOmissionMaxProb && !w.weak;
      } else {
        result.issue = 'unclear';
        certain = false;
      }
      if (!certain || poorAudio) result.uncertain = true;
    }
    return result;
  });

  // ---- Korean vowel insertion after a consonant ("big" → "bigeu", "street" → "seuteuriteu").
  // Checked only where the next expected sound is a consonant or the end of the
  // sentence, so a following vowel is never mistaken for an inserted one.
  flat.forEach((p, i) => {
    if (isVowel(p.ipa)) return;
    const next = flat[i + 1];
    if (next && isVowel(next.ipa)) return;
    const a = aligned[i];
    const end = next ? aligned[i + 1].start - 1 : Math.min(T - 1, a.end + 12);
    const ids = epentheticVowels(p.ipa)
      .map(idOf)
      .filter((x): x is number => x !== undefined && !sets[i].includes(x));
    let peak = 0;
    let peakTok = '';
    let frames = 0;
    for (let t = a.start; t <= end; t++) {
      let sum = 0;
      let top = 0;
      let topId = -1;
      for (const id of ids) {
        const v = probs[t * V + id];
        sum += v;
        if (v > top) {
          top = v;
          topId = id;
        }
      }
      if (sum >= CAL.epenthesisFrameProb) frames++;
      if (sum > peak) {
        peak = sum;
        peakTok = Object.keys(vocab).find((k) => vocab[k] === topId) ?? '';
      }
    }
    if (peak >= CAL.epenthesisPeakProb && frames >= CAL.epenthesisMinFrames) {
      const r = phonemeResults[i];
      r.inserted = peakTok;
      r.insertedP = Math.round(peak * 1000) / 1000;
      if (peak < CAL.epenthesisConfidentProb || poorAudio) r.uncertain = true;
    }
  });

  // ---- The same vowel insertion when the next consonant was dropped ("stopped" → "stoppeu").
  // The aligner then puts the added vowel in the dropped consonant's slot, where it
  // looks like "t said as a vowel". Count it as a vowel added after the previous
  // consonant, and the consonant as missing.
  flat.forEach((p, i) => {
    const prev = flat[i - 1];
    // Only a real consonant (not "ju" in "valuable", whose vowel part is meant to be heard).
    if (!prev || prev.word !== p.word || !isTrueConsonant(p.ipa) || isVowel(prev.ipa)) return;
    const r = phonemeResults[i];
    const heard = r.heard;
    if (r.issue !== 'substitution' || !heard || !(isVowel(heard) || heard === 'j')) return;
    if ((r.p ?? 0) >= CAL.omissionMaxProb) return;
    const heardP = r.altP ?? 0;
    const weak = heardP < CAL.epenthesisConfidentProb || poorAudio;
    const before = phonemeResults[i - 1];
    if (!before.inserted) {
      before.inserted = heard;
      before.insertedP = heardP;
      if (!before.issue) {
        if (weak) before.uncertain = true;
        else delete before.uncertain;
      }
    }
    r.issue = 'omission';
    delete r.heard;
    // The vowel found right after this consonant was the same one.
    delete r.inserted;
    delete r.insertedP;
  });

  // ---- words
  const energy = frameEnergyDb(audio, T);
  let cursor = 0;
  const words: WordResult[] = g2pWords.map((w, index) => {
    const ph = phonemeResults.slice(cursor, cursor + w.phonemes.length);
    cursor += w.phonemes.length;
    // The weakest sound pulls the word down more than a plain average would.
    const score = ph.length
      ? Math.round(0.7 * mean(ph.map((p) => p.score)) + 0.3 * Math.min(...ph.map((p) => p.score)))
      : 0;
    const omitted = ph.filter((p) => p.issue === 'omission').length;
    const flagged = ph.filter((p) => p.issue || p.inserted);
    // A word said with wrong sounds ("of" → "op") scores low too, but something was
    // clearly heard in its place: that is a mispronunciation, not a skipped word.
    // When a word really is skipped, the aligner squeezes it next to its neighbours
    // and picks up their edge sounds ("Hare" → h in the slot of a skipped "The"),
    // so those do not count, and more than half of the sounds must be heard.
    const neighbour = new Set([
      ...acceptedTokens(g2pWords[index - 1]?.phonemes.at(-1) ?? ''),
      ...acceptedTokens(g2pWords[index + 1]?.phonemes[0] ?? ''),
    ]);
    const heard = ph.filter(
      (p) =>
        !p.issue ||
        (p.issue === 'substitution' &&
          !!p.heard &&
          (p.altP ?? 0) >= CAL.wordHeardProb &&
          similarSound(p.ipa, p.heard) &&
          !neighbour.has(p.heard)),
    ).length;
    const silent = heard <= ph.length / 2;
    let errorType: WordResult['errorType'] = 'none';
    if (ph.length && (omitted / ph.length >= 0.7 || (score < CAL.wordOmissionScore && silent))) errorType = 'omission';
    else if (score < CAL.flagBelow || flagged.length) errorType = 'mispronunciation';
    // An inserted vowel adds a syllable, so the word counts as mispronounced.
    const certainInsert = ph.some((p) => p.inserted && !p.uncertain);
    const finalScore = certainInsert ? Math.min(score, 70) : score;
    const uncertain =
      errorType === 'mispronunciation' && flagged.length > 0 && flagged.every((p) => p.uncertain) && score >= CAL.wordOmissionScore;
    return {
      index,
      text: w.text,
      score: finalScore,
      errorType,
      start: ph[0]?.start ?? 0,
      end: ph[ph.length - 1]?.end ?? 0,
      phonemes: ph,
      ...(uncertain ? { uncertain: true } : {}),
    };
  });

  // ---- pauses (energy based)
  const spoken = words.filter((w) => w.errorType !== 'omission' && w.phonemes.length);
  const first = spoken[0] ?? words[0];
  const last = spoken[spoken.length - 1] ?? words[words.length - 1];
  const spanStart = Math.max(0, Math.round(first.start / FRAME_SEC));
  const spanEnd = Math.min(T - 1, Math.round(last.end / FRAME_SEC) + 4);
  const peak = percentile(energy, 0.95);
  const threshold = peak - CAL.silenceDbBelowPeak;
  const pauses: PauseResult[] = [];
  let run = -1;
  for (let t = spanStart; t <= spanEnd + 1; t++) {
    const silent = t <= spanEnd && energy[t] < threshold;
    if (silent && run < 0) run = t;
    if (!silent && run >= 0) {
      const duration = (t - run) * FRAME_SEC;
      if (duration >= CAL.pauseMinSec) {
        const at = run * FRAME_SEC;
        let afterWord = 0;
        for (const w of words) if (w.phonemes.length && w.start <= at) afterWord = w.index;
        if (afterWord < words.length - 1) {
          pauses.push({ afterWord, duration, expected: g2pWords[afterWord].punctAfter });
        }
      }
      run = -1;
    }
  }

  const spanSec = Math.max(0.2, (spanEnd - spanStart + 1) * FRAME_SEC);
  const pauseSec = pauses.reduce((a, p) => a + p.duration, 0);
  const syllables = g2pWords.reduce(
    (a, w, i) => a + (words[i].errorType === 'omission' ? 0 : Math.max(1, w.nuclei.length)),
    0,
  );
  const speechRate = syllables / Math.max(0.2, spanSec - pauseSec);

  // ---- word timing shares (onset to onset, pauses removed)
  const onsets = words.map((w) => w.start);
  const raw = words.map((w, i) => {
    const next = i < words.length - 1 ? onsets[i + 1] : w.end + 0.08;
    const pause = pauses.filter((p) => p.afterWord === i).reduce((a, p) => a + p.duration, 0);
    return Math.max(0.02, next - w.start - pause);
  });
  const total = raw.reduce((a, b) => a + b, 0);
  const wordShares = raw.map((d) => d / total);

  // ---- stress (energy + length of each syllable nucleus)
  cursor = 0;
  const observedStress: (number | null)[] = g2pWords.map((w, wi) => {
    const base = cursor;
    cursor += w.phonemes.length;
    if (w.nuclei.length < 2 || words[wi].errorType === 'omission') return null;
    const feats = w.nuclei.map((pos) => {
      const a = aligned[base + pos];
      const nextStart = base + pos + 1 < aligned.length ? aligned[base + pos + 1].start : a.end + 6;
      const dur = Math.min(15, Math.max(1, nextStart - a.start));
      let e = 0;
      let n = 0;
      for (let t = Math.max(0, a.start - 1); t <= Math.min(T - 1, a.start + 3); t++) {
        e += energy[t];
        n++;
      }
      return { e: e / Math.max(1, n), dur };
    });
    const me = mean(feats.map((f) => f.e));
    const md = mean(feats.map((f) => f.dur));
    const prom = feats.map((f) => (f.e - me) / 5 + (f.dur - md) / Math.max(1, md));
    let obs = 0;
    prom.forEach((p, k) => {
      if (p > prom[obs]) obs = k;
    });
    if (w.stress !== null) {
      const ok = obs === w.stress || prom[obs] - prom[w.stress] < 0.35;
      const stress: StressResult = { expected: w.stress, observed: ok ? w.stress : obs, ok, syllables: w.nuclei.length };
      words[wi].stress = stress;
    }
    return obs;
  });

  return { words, pauses, speechRate, durationSec: audio.length / 16000, wordShares, observedStress };
}

export function profileFromModel(model: ModelOutput, g2pWords: G2PWord[], audio: Float32Array): ReferenceProfile {
  const tl = analyze(model, g2pWords, audio);
  if (!tl) return { speechRate: 0, durationSec: audio.length / 16000, words: [] };
  return {
    speechRate: tl.speechRate,
    durationSec: tl.durationSec,
    words: tl.wordShares.map((duration, i) => ({
      duration,
      observedStress: tl.observedStress[i],
      start: Math.round((tl.words[i]?.start ?? 0) * 1000) / 1000,
      end: Math.round((tl.words[i]?.end ?? 0) * 1000) / 1000,
    })),
  };
}

export function assessFromModel(
  model: ModelOutput,
  g2pWords: G2PWord[],
  audio: Float32Array,
  reference?: ReferenceProfile | null,
): AssessmentResult {
  const durationSec = audio.length / 16000;
  const quality = assessQuality(audio);
  const tl = analyze(model, g2pWords, audio, quality.level === 'poor');
  if (!tl) return emptyResult(g2pWords, durationSec, audio);
  const { words, pauses } = tl;

  const ref = reference && reference.words.length === words.length && reference.speechRate > 0 ? reference : null;
  const rateRatio = ref ? tl.speechRate / ref.speechRate : null;

  // Fluency: unexpected pauses and speaking much slower than the reference.
  const hesitations = pauses.filter((p) => !p.expected);
  const pausePenalty = Math.min(45, hesitations.length * 8 + hesitations.reduce((a, p) => a + p.duration, 0) * 12);
  const slowBy = rateRatio !== null ? 0.7 - rateRatio : 2.2 / Math.max(0.1, tl.speechRate) - 1;
  const ratePenalty = clamp(slowBy * 100, 0, 30);
  const fluencyBase = clamp(100 - pausePenalty - ratePenalty);

  // Prosody: word stress + rhythm similarity to the reference audio.
  // Words where even the reference audio does not show dictionary stress by
  // our measure are skipped (the measure is unreliable for them).
  const stressChecks = words.filter((w, i) => {
    if (!w.stress) return false;
    if (ref && ref.words[i].observedStress !== null && ref.words[i].observedStress !== w.stress.expected) {
      delete w.stress;
      return false;
    }
    return true;
  });
  const spoken = words.filter((w) => w.errorType !== 'omission');
  let prosodyBase: number | null = null;
  if (spoken.length >= 2) {
    const stressScore = stressChecks.length
      ? (100 * stressChecks.filter((w) => w.stress!.ok).length) / stressChecks.length
      : null;
    const rhythm = ref ? clamp(pearson(tl.wordShares, ref.words.map((w) => w.duration)) * 100) : null;
    const parts = [stressScore, rhythm].filter((x): x is number => x !== null);
    if (parts.length) prosodyBase = mean(parts);
  }

  return finalize({
    engine: 'local',
    engineVersion: ENGINE_VERSION,
    words,
    pauses,
    speechRate: Math.round(tl.speechRate * 100) / 100,
    rateRatio: rateRatio === null ? null : Math.round(rateRatio * 100) / 100,
    durationSec,
    quality,
    base: { fluency: fluencyBase, prosody: prosodyBase },
  });
}

export { isVowel };
