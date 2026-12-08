import type { Attempt } from '../data/types';
import { buildIssues } from '../engine/feedback';
import { scoreHeld } from '../engine/levels';
import type { Priority } from '../engine/types';

/** Highest-scoring analyzed attempt per sentence (held scores of poor recordings left out). */
export function bestBySentence(attempts: Attempt[]): Map<string, Attempt> {
  const best = new Map<string, Attempt>();
  for (const a of attempts) {
    if (!a.result || scoreHeld(a.result)) continue;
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
  key: string;
  kind: string;
  title: string;
  body: string;
  priority: Priority;
  ipa?: string;
  heard?: string;
  /** Number of sentences where it happened. */
  count: number;
  words: string[];
}

const SOUND_KINDS = new Set(['substitution', 'omission', 'final-consonant', 'epenthesis', 'nasalization', 'teacher']);

/**
 * Sounds a student misses most often, from the latest analyzed attempt of each
 * sentence (per student): confident issues only, most harmful to intelligibility
 * first. Attempts where most words are missing are skipped (wrong sentence read).
 */
export function weakSounds(attempts: Attempt[], limit = 5): WeakSound[] {
  const latest = new Map<string, Attempt>();
  for (const a of [...attempts].sort((x, y) => x.recorded_at.localeCompare(y.recorded_at))) {
    if (a.result && !scoreHeld(a.result) && a.result.scores.completeness >= 60) latest.set(`${a.student_id}:${a.sentence_id}`, a);
  }
  const groups = new Map<string, WeakSound>();
  for (const a of latest.values()) {
    const r = a.result!;
    const issues = r.issues ?? buildIssues(r.words, r.pauses, r.rateRatio);
    for (const i of issues) {
      if (i.uncertain || !SOUND_KINDS.has(i.kind)) continue;
      const g = groups.get(i.key) ?? { key: i.key, kind: i.kind, title: i.title, body: i.body, priority: i.priority, ipa: i.ipa, heard: i.heard, count: 0, words: [] };
      g.count++;
      for (const wi of i.words) {
        const text = r.words[wi]?.text.toLowerCase();
        if (text && !g.words.includes(text) && g.words.length < 6) g.words.push(text);
      }
      groups.set(i.key, g);
    }
  }
  return [...groups.values()].sort((a, b) => a.priority - b.priority || b.count - a.count).slice(0, limit);
}
