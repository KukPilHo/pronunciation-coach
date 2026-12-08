// Turns per-word analysis into scores, ranked issues and feedback. Used by the
// local engine, the Azure adapter, and when a teacher corrects a judgment.
import { buildFeedback, buildIssues, selectFocus } from './feedback';
import { RETRY_BELOW, scoreHeld } from './levels';
import type { AssessmentResult } from './types';

/** Overall = 60% sound accuracy, 15% fluency, 15% completeness, 10% prosody. */
export const WEIGHTS = { accuracy: 0.6, fluency: 0.15, completeness: 0.15, prosody: 0.1 };

/** Highest overall score while a priority-1 issue remains (top band A starts at 90). */
export const TOP_BAND_CAP = 89;

const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export type Draft = Omit<AssessmentResult, 'scores' | 'feedback' | 'issues' | 'focus' | 'retry' | 'base'> & {
  base: { fluency: number; prosody: number | null };
};

export function finalize(d: Draft): AssessmentResult {
  const { words } = d;
  // Uncertain words are shown but left out of the accuracy average.
  const counted = words.filter((w) => !w.uncertain);
  const pool = counted.length ? counted : words;
  const accuracy = Math.round(mean(pool.map((w) => (w.errorType === 'omission' ? 0 : w.score))));
  const spoken = words.filter((w) => w.errorType !== 'omission').length;
  const completeness = Math.round((100 * spoken) / Math.max(1, words.length));
  const fluency = Math.round(clamp(d.base.fluency) * (completeness / 100));
  const prosody = d.base.prosody === null ? null : Math.round(clamp(d.base.prosody) * (0.5 + completeness / 200));

  // On poor audio nothing is presented as certain.
  const issues = buildIssues(words, d.pauses, d.rateRatio).map((i) => (d.quality?.level === 'poor' ? { ...i, uncertain: true } : i));

  const w = WEIGHTS;
  let overall = Math.round(
    prosody === null
      ? (accuracy * w.accuracy + fluency * w.fluency + completeness * w.completeness) / (1 - w.prosody)
      : accuracy * w.accuracy + fluency * w.fluency + completeness * w.completeness + prosody * w.prosody,
  );
  // A confident error that hurts intelligibility (priority 1) rules out the top band,
  // however few words it affects: an average over words would otherwise hide it.
  if (issues.some((i) => i.priority === 1 && !i.uncertain)) overall = Math.min(overall, TOP_BAND_CAP);
  const scores = { overall, accuracy, fluency, completeness, prosody };
  const focus = selectFocus(issues);
  const retry =
    d.quality?.level === 'poor'
      ? `${d.quality.warnings[0] ?? '녹음 상태가 좋지 않아요.'} 다시 녹음하면 더 정확하게 분석할 수 있어요.`
      : overall < RETRY_BELOW
        ? '아직 알아듣기 어려운 곳이 많아요. 음원을 0.85배로 한 번 더 듣고 다시 녹음해 보세요.'
        : null;

  return { ...d, scores, issues, focus, retry, feedback: buildFeedback(scores, issues, focus, words, scoreHeld(d)) };
}
