// Teacher corrections ("이 단어는 맞게 읽었음 / 틀렸음"). The engine's own
// result is kept unchanged; the corrected result is recomputed from it, like
// Microsoft Reading Progress's "Mark as correct". Corrections are also the
// labelled data for calibrating the engine later.
import { finalize } from './finalize';
import type { AssessmentResult, WordResult } from './types';

export interface Judgment {
  word_index: number;
  verdict: 'correct' | 'incorrect';
}

export function applyJudgments(result: AssessmentResult, judgments: Judgment[]): AssessmentResult {
  if (!judgments.length) return result;
  const byWord = new Map(judgments.map((j) => [j.word_index, j.verdict]));
  const words: WordResult[] = result.words.map((w, i) => {
    const verdict = byWord.get(i);
    if (!verdict) return w;
    if (verdict === 'correct') {
      return {
        ...w,
        teacher: 'correct',
        uncertain: false,
        errorType: 'none',
        score: Math.max(w.score, 90),
        phonemes: w.phonemes.map(({ issue: _i, heard: _h, uncertain: _u, inserted: _in, insertedP: _ip, pattern: _p, ...p }) => ({ ...p, score: Math.max(p.score, 80) })),
        stress: w.stress ? { ...w.stress, ok: true, observed: w.stress.expected } : undefined,
      };
    }
    return { ...w, teacher: 'incorrect', uncertain: false, errorType: w.errorType === 'omission' ? 'omission' : 'mispronunciation', score: Math.min(w.score, 50) };
  });
  // Results saved before v0.3 have no `base`; fall back to their final sub-scores.
  const base = result.base ?? { fluency: result.scores.fluency, prosody: result.scores.prosody };
  const { scores: _s, feedback: _f, issues: _is, focus: _fo, retry: _r, base: _b, ...rest } = result;
  return finalize({ ...rest, words, base });
}
