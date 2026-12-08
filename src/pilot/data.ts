// Loads everything the pilot screens need in one go (through repo.ts only).
import { listAcademyAttempts, listAssignments, listRatings, listSentencesByIds, listStaff, listStudents, type StaffMember } from '../data/repo';
import type { Assignment } from '../data/types';
import type { PilotItem } from './analysis';

export interface PilotData {
  items: PilotItem[];
  assignments: Assignment[];
  staff: StaffMember[];
}

/** scope: an assignment id, or '' for every assignment. Only analyzed recordings. */
export async function loadPilot(scope: string): Promise<PilotData> {
  const [attempts, assignments, staff, students, ratings] = await Promise.all([
    listAcademyAttempts(),
    listAssignments(),
    listStaff(),
    listStudents(),
    listRatings(),
  ]);
  const inScope = attempts.filter((a) => a.status === 'done' && a.engine_result && (!scope || a.assignment_id === scope));
  const sentences = await listSentencesByIds(inScope.map((a) => a.sentence_id));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const items: PilotItem[] = inScope.map((attempt) => ({
    attempt,
    result: attempt.engine_result!,
    sentence: sentences.get(attempt.sentence_id) ?? null,
    student: studentById.get(attempt.student_id) ?? null,
    ratings: ratings.filter((r) => r.log_id === attempt.log_id),
  }));
  return { items, assignments, staff };
}

/** The newest recording per student and sentence (what the student finally submitted). */
export function latestPerSentence(items: PilotItem[]): PilotItem[] {
  const latest = new Map<string, PilotItem>();
  for (const it of items) {
    const key = `${it.attempt.student_id}:${it.attempt.sentence_id}`;
    const cur = latest.get(key);
    if (!cur || it.attempt.recorded_at > cur.attempt.recorded_at) latest.set(key, it);
  }
  return [...latest.values()];
}

/** Stable per-teacher shuffle, so two teachers hear recordings in different orders. */
export function shuffleFor(rater: string, items: PilotItem[]): PilotItem[] {
  const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  return [...items].sort((a, b) => hash(rater + a.attempt.log_id) - hash(rater + b.attempt.log_id));
}

