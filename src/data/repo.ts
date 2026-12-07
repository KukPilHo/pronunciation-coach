// The only module that touches the database. Screens call these functions and
// never Dexie directly, so the storage backend can be swapped later.
import type { ReferenceProfile } from '../engine/types';
import { splitSentences } from '../lib/text';
import { db } from './db';
import {
  DEFAULT_SETTINGS,
  type Assignment,
  type Attempt,
  type AudioAsset,
  type Comment,
  type Sentence,
  type Settings,
  type TextDoc,
  type User,
} from './types';

const uid = () => crypto.randomUUID();

// ---------- users
export async function login(loginId: string, password: string): Promise<User | null> {
  const user = await db.users.where('loginId').equals(loginId.trim()).first();
  return user && user.password === password ? user : null;
}
export const getUser = (id: string) => db.users.get(id);
export const listStudents = async () =>
  (await db.users.where('role').equals('student').toArray()).sort((a, b) => a.name.localeCompare(b.name, 'ko'));

export async function createStudent(input: { name: string; loginId: string; password: string; grade?: string }): Promise<User> {
  const loginId = input.loginId.trim();
  if (await db.users.where('loginId').equals(loginId).first()) throw new Error('이미 사용 중인 아이디입니다.');
  const user: User = { id: uid(), role: 'student', createdAt: Date.now(), ...input, loginId };
  await db.users.add(user);
  return user;
}
export const updateUser = (id: string, patch: Partial<User>) => db.users.update(id, patch);
export async function deleteStudent(id: string) {
  await db.transaction('rw', db.users, db.attempts, db.comments, db.assignments, async () => {
    await db.attempts.where('studentId').equals(id).delete();
    await db.comments.filter((c) => c.studentId === id).delete();
    await db.assignments.toCollection().modify((a) => {
      a.studentIds = a.studentIds.filter((s) => s !== id);
    });
    await db.users.delete(id);
  });
}

// ---------- texts & sentences
export const listTexts = () => db.texts.orderBy('createdAt').reverse().toArray();
export const getText = (id: string) => db.texts.get(id);
export const listSentences = (textId: string) => db.sentences.where('textId').equals(textId).sortBy('order');
export const getSentence = (id: string) => db.sentences.get(id);

export async function createText(title: string, body: string, createdBy: string, translations: string[] = []): Promise<TextDoc> {
  const text: TextDoc = { id: uid(), title: title.trim(), createdBy, createdAt: Date.now() };
  const sentences: Sentence[] = splitSentences(body).map((s, i) => ({
    id: uid(),
    textId: text.id,
    order: i + 1,
    text: s,
    translation: translations[i] ?? '',
    audioId: null,
    reference: null,
  }));
  if (sentences.length === 0) throw new Error('문장을 찾지 못했습니다. 영어 원문을 붙여넣어 주세요.');
  await db.transaction('rw', db.texts, db.sentences, async () => {
    await db.texts.add(text);
    await db.sentences.bulkAdd(sentences);
  });
  return text;
}

export async function deleteText(id: string) {
  await db.transaction('rw', [db.texts, db.sentences, db.audio, db.assignments, db.attempts, db.comments], async () => {
    const sentences = await db.sentences.where('textId').equals(id).toArray();
    await db.audio.bulkDelete(sentences.map((s) => s.audioId).filter((x): x is string => !!x));
    await db.sentences.where('textId').equals(id).delete();
    const assignments = await db.assignments.where('textId').equals(id).toArray();
    for (const a of assignments) {
      await db.attempts.where('assignmentId').equals(a.id).delete();
      await db.comments.filter((c) => c.assignmentId === a.id).delete();
    }
    await db.assignments.where('textId').equals(id).delete();
    await db.texts.delete(id);
  });
}

/**
 * Editing the English text invalidates its audio; translation edits do not.
 * A line break inside the text splits the sentence in two (or more).
 */
export async function updateSentence(id: string, patch: { text?: string; translation?: string }) {
  const s = await db.sentences.get(id);
  if (!s) return;
  const parts = patch.text === undefined ? [] : patch.text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length && parts.join(' ') !== s.text) {
    await db.transaction('rw', db.sentences, db.audio, async () => {
      if (s.audioId) await db.audio.delete(s.audioId);
      await db.sentences.update(id, {
        text: parts[0],
        audioId: null,
        reference: null,
        ...(patch.translation !== undefined ? { translation: patch.translation } : {}),
      });
      if (parts.length > 1) {
        // Fractional orders keep the new pieces right after this sentence until renumbering.
        await db.sentences.bulkAdd(
          parts.slice(1).map((text, i) => ({
            id: uid(),
            textId: s.textId,
            order: s.order + (i + 1) / (parts.length + 1),
            text,
            translation: '',
            audioId: null,
            reference: null,
          })),
        );
        await renumber(s.textId);
      }
    });
  } else if (patch.translation !== undefined) {
    await db.sentences.update(id, { translation: patch.translation });
  }
}

async function renumber(textId: string) {
  const all = await db.sentences.where('textId').equals(textId).sortBy('order');
  await Promise.all(all.map((s, i) => (s.order === i + 1 ? null : db.sentences.update(s.id, { order: i + 1 }))));
}

export async function deleteSentence(id: string) {
  const s = await db.sentences.get(id);
  if (!s) return;
  if (s.audioId) await db.audio.delete(s.audioId);
  await db.sentences.delete(id);
  await renumber(s.textId);
}

export async function mergeWithNext(id: string) {
  const s = await db.sentences.get(id);
  if (!s) return;
  const next = await db.sentences.where('[textId+order]').equals([s.textId, s.order + 1]).first();
  if (!next) return;
  for (const a of [s.audioId, next.audioId]) if (a) await db.audio.delete(a);
  await db.sentences.update(id, {
    text: `${s.text} ${next.text}`,
    translation: [s.translation, next.translation].filter(Boolean).join(' '),
    audioId: null,
    reference: null,
  });
  await db.sentences.delete(next.id);
  await renumber(s.textId);
}

export async function setSentenceAudio(
  sentenceId: string,
  asset: Omit<AudioAsset, 'id' | 'createdAt'>,
  reference: ReferenceProfile | null,
) {
  const s = await db.sentences.get(sentenceId);
  if (!s) return;
  const id = uid();
  await db.transaction('rw', db.audio, db.sentences, async () => {
    if (s.audioId) await db.audio.delete(s.audioId);
    await db.audio.add({ ...asset, id, createdAt: Date.now() });
    await db.sentences.update(sentenceId, { audioId: id, reference });
  });
}
export const getAudio = (id: string) => db.audio.get(id);

// ---------- assignments
export const listAssignments = () => db.assignments.orderBy('createdAt').reverse().toArray();
export const getAssignment = (id: string) => db.assignments.get(id);
export const listAssignmentsForStudent = async (studentId: string) =>
  (await listAssignments()).filter((a) => a.studentIds.includes(studentId));

export async function createAssignment(input: Omit<Assignment, 'id' | 'createdAt'>): Promise<Assignment> {
  const a: Assignment = { ...input, id: uid(), createdAt: Date.now() };
  await db.assignments.add(a);
  return a;
}
export async function deleteAssignment(id: string) {
  await db.transaction('rw', db.assignments, db.attempts, db.comments, async () => {
    await db.attempts.where('assignmentId').equals(id).delete();
    await db.comments.filter((c) => c.assignmentId === id).delete();
    await db.assignments.delete(id);
  });
}
export async function assignmentSentences(a: Assignment): Promise<Sentence[]> {
  return (await listSentences(a.textId)).filter((s) => s.order >= a.fromOrder && s.order <= a.toOrder);
}

// ---------- attempts (every recording is kept)
export async function addAttempt(input: Omit<Attempt, 'id' | 'createdAt'>): Promise<Attempt> {
  const attempt: Attempt = { ...input, id: uid(), createdAt: Date.now() };
  await db.attempts.add(attempt);
  return attempt;
}
export const updateAttempt = (id: string, patch: Partial<Attempt>) => db.attempts.update(id, patch);
export const listAttempts = async (assignmentId: string, studentId: string) =>
  (await db.attempts.where('[assignmentId+studentId]').equals([assignmentId, studentId]).toArray()).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
export const listAttemptsForAssignment = (assignmentId: string) =>
  db.attempts.where('assignmentId').equals(assignmentId).toArray();
export const listAttemptsForStudent = (studentId: string) => db.attempts.where('studentId').equals(studentId).toArray();

// ---------- comments
export const listComments = async (assignmentId: string, studentId: string) =>
  (await db.comments.where('[assignmentId+studentId]').equals([assignmentId, studentId]).toArray()).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
export async function addComment(input: Omit<Comment, 'id' | 'createdAt'>) {
  await db.comments.add({ ...input, id: uid(), createdAt: Date.now() });
}
export const deleteComment = (id: string) => db.comments.delete(id);

// ---------- settings
export async function getSettings(): Promise<Settings> {
  const row = await db.settings.get('app');
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<Settings>) ?? {}) };
}
export async function saveSettings(patch: Partial<Settings>) {
  await db.settings.put({ key: 'app', value: { ...(await getSettings()), ...patch } });
}

export async function resetAll() {
  await db.delete();
  location.reload();
}
