// How scores are named and banded. Wording follows the intelligibility
// framing used by CEFR CV 2020 (phonological control), IELTS and PTE: how
// easily a listener understands, never "how native" the speaker sounds.
// One scale for every student (초·중·고).

export interface Level {
  grade: 'A' | 'B' | 'C' | 'D' | 'E';
  /** Short label shown next to the overall score. */
  label: string;
  /** One sentence about the listener's effort. */
  description: string;
  tone: 'good' | 'mid' | 'low';
}

export function levelFor(score: number): Level {
  if (score >= 90) return { grade: 'A', label: '아주 쉽게 알아들어요', description: '듣는 사람이 전혀 애쓰지 않아도 돼요.', tone: 'good' };
  if (score >= 80) return { grade: 'B', label: '대부분 쉽게 알아들어요', description: '듣는 사람이 거의 애쓰지 않아도 돼요.', tone: 'good' };
  if (score >= 65) return { grade: 'C', label: '조금 집중하면 알아들어요', description: '몇 군데에서 듣는 사람이 귀를 기울여야 해요.', tone: 'mid' };
  if (score >= 45) return { grade: 'D', label: '알아듣기 어려운 곳이 있어요', description: '여러 단어에서 듣는 사람이 다시 물어볼 수 있어요.', tone: 'low' };
  return { grade: 'E', label: '알아듣기 많이 어려워요', description: '음원을 천천히 듣고 짧게 끊어서 따라 해 보세요.', tone: 'low' };
}

/** Score names that say what is measured. */
export const DIMENSIONS = {
  overall: { label: '전달력', en: 'Intelligibility' },
  accuracy: { label: '소리 정확도', en: 'Accuracy' },
  fluency: { label: '끊김 없이 읽기', en: 'Fluency' },
  completeness: { label: '빠짐없이 읽기', en: 'Completeness' },
  prosody: { label: '강세·억양', en: 'Prosody', note: '참고' },
} as const;

export const DISCLAIMER = '자동 분석 결과예요. 공인 시험 점수가 아니에요.';

/**
 * On a poor recording (noise, clipping, too quiet) the scores are not shown:
 * uncertain words are left out of the average, so the number would only look
 * better than the recording deserves. The raw numbers stay in the result.
 */
export function scoreHeld(result: { quality?: { level: string } | null }): boolean {
  return result.quality?.level === 'poor';
}

export const HELD_LABEL = '점수 보류';

/** The overall score to show, or null while it is held (or not analyzed). */
export function shownScore(result: { scores: { overall: number }; quality?: { level: string } | null } | null | undefined): number | null {
  return result && !scoreHeld(result) ? result.scores.overall : null;
}

/** "87점", "점수 보류" — for lists of attempts. */
export function scoreText(result: { scores: { overall: number }; quality?: { level: string } | null }): string {
  return scoreHeld(result) ? HELD_LABEL : `${result.scores.overall}점`;
}
export const HELD_SUMMARY = '녹음 상태가 좋지 않아 이번에는 점수를 매기지 않았어요. 조용한 곳에서 다시 녹음해 주세요.';

/** Below this overall score the student is asked to record again. */
export const RETRY_BELOW = 60;

export const PRIORITY_LABEL: Record<1 | 2 | 3, string> = {
  1: '알아듣기에 영향 큼',
  2: '고치면 더 또렷해짐',
  3: '다듬기',
};
