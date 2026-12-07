import type { Attempt } from '../data/types';

/** Highest-scoring analyzed attempt per sentence. */
export function bestBySentence(attempts: Attempt[]): Map<string, Attempt> {
  const best = new Map<string, Attempt>();
  for (const a of attempts) {
    if (!a.result) continue;
    const cur = best.get(a.sentence_id);
    if (!cur || a.result.scores.overall > cur.result!.scores.overall) best.set(a.sentence_id, a);
  }
  return best;
}

export function recordedSentenceIds(attempts: Attempt[]): Set<string> {
  return new Set(attempts.map((a) => a.sentence_id));
}

export function averageScore(attempts: Attempt[]): number | null {
  const best = [...bestBySentence(attempts).values()];
  if (!best.length) return null;
  return Math.round(best.reduce((s, a) => s + a.result!.scores.overall, 0) / best.length);
}

export interface WeakSound {
  ipa: string;
  heard?: string;
  count: number;
  /** How many times this sound was attempted at all. */
  total: number;
  words: string[];
}

/**
 * Sounds a student misses most often, from the latest analyzed attempt of each
 * sentence (per student). Attempts where most words are missing are skipped:
 * when the wrong sentence was read, the "heard instead" labels are noise.
 */
export function weakSounds(attempts: Attempt[], limit = 5): WeakSound[] {
  const latest = new Map<string, Attempt>();
  for (const a of [...attempts].sort((x, y) => x.recorded_at.localeCompare(y.recorded_at))) {
    if (a.result && a.result.scores.completeness >= 60) latest.set(`${a.student_id}:${a.sentence_id}`, a);
  }
  const totals = new Map<string, number>();
  const groups = new Map<string, WeakSound>();
  for (const a of latest.values()) {
    for (const w of a.result!.words) {
      if (w.errorType === 'omission') continue;
      for (const p of w.phonemes) {
        totals.set(p.ipa, (totals.get(p.ipa) ?? 0) + 1);
        if (!p.issue) continue;
        const heard = p.issue === 'substitution' ? p.heard : undefined;
        const key = `${p.ipa}>${heard ?? ''}`;
        const g = groups.get(key) ?? { ipa: p.ipa, heard, count: 0, total: 0, words: [] };
        g.count++;
        if (!g.words.includes(w.text.toLowerCase()) && g.words.length < 6) g.words.push(w.text.toLowerCase());
        groups.set(key, g);
      }
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, total: totals.get(g.ipa) ?? g.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
