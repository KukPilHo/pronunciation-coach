// The only module screens use for data. Each function matches one planned
// academy-system API call (docs/ams-compat.md §4); in stage 2 the bodies
// become apiRequest() calls and nothing else changes.
// Stage 1 (now): everything is stored in this browser via ./local/db.
import { applyJudgments } from '../engine/judgments';
import type { AssessmentResult, EngineId, ReferenceProfile } from '../engine/types';
import { splitSentences } from '../lib/text';
import { db } from './local/db';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Assignment,
  type AudioSource,
  type Attempt,
  type ClassRow,
  type DateOnly,
  type Grade,
  type PronAssignment,
  type PronAttemptRow,
  type PronComment,
  type PronDispute,
  type PronJudgment,
  type PronSentence,
  type PronText,
  type Session,
  type SpeakingAssessment,
  type SpeakingLog,
  type Student,
  type StudentWithAccount,
} from './types';

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const today = (): DateOnly => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

// ───────────── session
// The server derives the acting user and academy from the JWT; the demo keeps them here.
let actor: { user_id: string; academy_id: string } | null = null;
function who() {
  if (!actor) throw new Error('로그인이 필요합니다.');
  return actor;
}

async function buildSession(user_id: string): Promise<Session | null> {
  const account = await db.student_accounts.where('user_id').equals(user_id).first();
  if (account) {
    const [student, academy] = await Promise.all([db.students.get(account.student_id), db.academies.get(account.academy_id)]);
    if (!student || !academy || student.status === 'withdrawn') return null;
    return {
      user_id,
      name: student.name,
      academy_id: academy.id,
      academy_name: academy.name,
      kind: 'student',
      role: 'student',
      student_id: student.id,
      grade: student.grade,
    };
  }
  const membership = await db.academy_memberships.where('user_id').equals(user_id).first();
  const profile = await db.profiles.get(user_id);
  if (!membership || !profile || membership.role === 'pending') return null;
  const academy = await db.academies.get(membership.academy_id);
  if (!academy) return null;
  return {
    user_id,
    name: profile.name,
    academy_id: academy.id,
    academy_name: academy.name,
    kind: 'staff',
    role: membership.role,
    student_id: null,
    grade: null,
  };
}

/** Supabase Auth sign-in + GET /me. */
export async function login(login: string, password: string): Promise<Session | null> {
  const user = await db.demo_auth_users.where('login').equals(login.trim().toLowerCase()).first();
  if (!user || user.password !== password) return null;
  const session = await buildSession(user.id);
  if (session) actor = { user_id: session.user_id, academy_id: session.academy_id };
  return session;
}

/** GET /me with a stored sign-in. */
export async function getSession(user_id: string): Promise<Session | null> {
  const session = await buildSession(user_id);
  actor = session ? { user_id: session.user_id, academy_id: session.academy_id } : null;
  return session;
}

export function clearSession() {
  actor = null;
}

// ───────────── classes (학원관리 /classes)
export async function listClasses(): Promise<ClassRow[]> {
  const { academy_id } = who();
  return (await db.classes.where('academy_id').equals(academy_id).toArray())
    .filter((c) => !c.is_archived)
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export async function createClass(name: string): Promise<ClassRow> {
  const { academy_id, user_id } = who();
  const trimmed = name.trim();
  if (!trimmed) throw new Error('반 이름을 입력해 주세요.');
  const row: ClassRow = { id: uid(), academy_id, name: trimmed, class_type: 'regular', is_archived: false, created_at: now(), created_by: user_id };
  await db.classes.add(row);
  return row;
}

// ───────────── students (학원관리 /students + 신규 /students/{id}/account)
export async function listStudents(): Promise<StudentWithAccount[]> {
  const { academy_id } = who();
  const students = (await db.students.where('academy_id').equals(academy_id).toArray()).filter((s) => s.status !== 'withdrawn');
  const [accounts, members] = await Promise.all([db.student_accounts.toArray(), db.class_members.toArray()]);
  return students
    .map((s) => ({
      ...s,
      login_id: accounts.find((a) => a.student_id === s.id)?.login_id ?? null,
      class_ids: members.filter((m) => m.student_id === s.id).map((m) => m.class_id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export const getStudent = (id: string) => db.students.get(id);

const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

/** Like 학원관리 POST /students/bulk (class required) + POST /students/{id}/account. */
export async function createStudent(input: {
  name: string;
  grade: Grade | null;
  class_id: string;
  login_id: string;
  password: string;
}): Promise<Student> {
  const { academy_id, user_id } = who();
  const login_id = input.login_id.trim().toLowerCase();
  if (!input.name.trim()) throw new Error('이름을 입력해 주세요.');
  if (!LOGIN_RE.test(login_id)) throw new Error('아이디는 영문 소문자·숫자·점·밑줄·하이픈 3~32자로 만들어 주세요.');
  if (input.password.length < 4) throw new Error('비밀번호는 4자 이상이어야 합니다.');
  if (!(await db.classes.get(input.class_id))) throw new Error('들어갈 반을 골라 주세요.');
  if (await db.demo_auth_users.where('login').equals(login_id).first()) throw new Error('이미 사용 중인 아이디입니다.');

  const t = now();
  const student: Student = {
    id: uid(),
    academy_id,
    name: input.name.trim(),
    grade: input.grade,
    school_name: null,
    status: 'active',
    registered_on: today(),
    memo: '',
    created_at: t,
    created_by: user_id,
    updated_at: t,
    version: 1,
  };
  const authId = uid();
  await db.transaction('rw', [db.students, db.class_members, db.demo_auth_users, db.student_accounts], async () => {
    await db.students.add(student);
    await db.class_members.add({ class_id: input.class_id, student_id: student.id, academy_id, joined_at: t });
    await db.demo_auth_users.add({ id: authId, login: login_id, password: input.password, kind: 'student' });
    await db.student_accounts.add({ student_id: student.id, academy_id, user_id: authId, login_id, created_at: t, created_by: user_id });
  });
  return student;
}

export async function resetStudentPassword(student_id: string, password: string) {
  if (password.length < 4) throw new Error('비밀번호는 4자 이상이어야 합니다.');
  const account = await db.student_accounts.get(student_id);
  if (!account) throw new Error('이 학생은 아직 계정이 없습니다.');
  await db.demo_auth_users.update(account.user_id, { password });
}

/** 학원관리 DELETE /students/{id} — the student and everything recorded for them. */
export async function deleteStudent(id: string) {
  const tables = [
    db.students, db.class_members, db.student_accounts, db.demo_auth_users, db.speaking_logs,
    db.speaking_assessments, db.pron_attempts, db.pron_comments, db.pron_assignment_students, db.storage_objects,
    db.pron_judgments, db.pron_disputes,
  ];
  await db.transaction('rw', tables, async () => {
    const logs = await db.speaking_logs.where('student_id').equals(id).toArray();
    await db.storage_objects.bulkDelete(logs.map((l) => l.audio_path).filter((p): p is string => !!p));
    await db.speaking_assessments.where('log_id').anyOf(logs.map((l) => l.id)).delete();
    await db.pron_judgments.where('log_id').anyOf(logs.map((l) => l.id)).delete();
    await db.pron_disputes.filter((d) => d.student_id === id).delete();
    await db.speaking_logs.where('student_id').equals(id).delete();
    await db.pron_attempts.where('student_id').equals(id).delete();
    await db.pron_comments.filter((c) => c.student_id === id).delete();
    await db.pron_assignment_students.where('student_id').equals(id).delete();
    await db.class_members.where('student_id').equals(id).delete();
    const account = await db.student_accounts.get(id);
    if (account) {
      await db.demo_auth_users.delete(account.user_id);
      await db.student_accounts.delete(id);
    }
    await db.students.delete(id);
  });
}

// ───────────── storage (Supabase Storage; demo keeps blobs locally)
export async function getStorageBlob(path: string): Promise<Blob | null> {
  return (await db.storage_objects.get(path))?.blob ?? null;
}

// ───────────── texts & sentences (/pron/texts, /pron/sentences)
export async function listTexts(): Promise<PronText[]> {
  const { academy_id } = who();
  return (await db.pron_texts.where('academy_id').equals(academy_id).toArray())
    .filter((t) => !t.is_archived)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
export const getText = (id: string) => db.pron_texts.get(id);
export const listSentences = (text_id: string) => db.pron_sentences.where('text_id').equals(text_id).sortBy('ord');
export const getSentence = (id: string) => db.pron_sentences.get(id);

function newSentence(text_id: string, academy_id: string, ord: number, text: string, translation: string, user_id: string | null): PronSentence {
  return { id: uid(), academy_id, text_id, ord, text, translation, audio_id: null, reference: null, updated_at: now(), updated_by: user_id, version: 1 };
}

export async function createText(title: string, body: string, translations: string[] = []): Promise<PronText> {
  const { academy_id, user_id } = who();
  const t = now();
  const text: PronText = {
    id: uid(),
    academy_id,
    title: title.trim() || '제목 없는 원문',
    is_archived: false,
    created_at: t,
    created_by: user_id,
    updated_at: t,
    updated_by: user_id,
    version: 1,
  };
  const sentences = splitSentences(body).map((s, i) => newSentence(text.id, academy_id, i + 1, s, translations[i] ?? '', user_id));
  if (sentences.length === 0) throw new Error('문장을 찾지 못했습니다. 영어 원문을 붙여넣어 주세요.');
  await db.transaction('rw', db.pron_texts, db.pron_sentences, async () => {
    await db.pron_texts.add(text);
    await db.pron_sentences.bulkAdd(sentences);
  });
  return text;
}

async function deleteAudioAsset(id: string | null) {
  if (!id) return;
  const asset = await db.pron_audio_assets.get(id);
  if (asset) await db.storage_objects.delete(asset.storage_path);
  await db.pron_audio_assets.delete(id);
}

async function deleteAssignmentData(assignment_id: string) {
  const attempts = await db.pron_attempts.where('assignment_id').equals(assignment_id).toArray();
  const logIds = attempts.map((a) => a.log_id);
  const logs = await db.speaking_logs.bulkGet(logIds);
  await db.storage_objects.bulkDelete(logs.map((l) => l?.audio_path).filter((p): p is string => !!p));
  await db.speaking_assessments.where('log_id').anyOf(logIds).delete();
  await db.pron_judgments.where('log_id').anyOf(logIds).delete();
  await db.pron_disputes.where('log_id').anyOf(logIds).delete();
  await db.speaking_logs.bulkDelete(logIds);
  await db.pron_attempts.where('assignment_id').equals(assignment_id).delete();
  await db.pron_comments.filter((c) => c.assignment_id === assignment_id).delete();
  await db.pron_assignment_students.where('assignment_id').equals(assignment_id).delete();
  await db.pron_assignments.delete(assignment_id);
}

const ALL_PRON_TABLES = () => [
  db.pron_texts, db.pron_sentences, db.pron_audio_assets, db.pron_assignments, db.pron_assignment_students,
  db.pron_attempts, db.pron_comments, db.speaking_logs, db.speaking_assessments, db.storage_objects,
  db.pron_judgments, db.pron_disputes,
];

export async function deleteText(id: string) {
  await db.transaction('rw', ALL_PRON_TABLES(), async () => {
    for (const s of await db.pron_sentences.where('text_id').equals(id).toArray()) await deleteAudioAsset(s.audio_id);
    await db.pron_sentences.where('text_id').equals(id).delete();
    for (const a of await db.pron_assignments.where('text_id').equals(id).toArray()) await deleteAssignmentData(a.id);
    await db.pron_texts.delete(id);
  });
}

async function renumber(text_id: string) {
  const all = await db.pron_sentences.where('text_id').equals(text_id).sortBy('ord');
  await Promise.all(all.map((s, i) => (s.ord === i + 1 ? null : db.pron_sentences.update(s.id, { ord: i + 1 }))));
}

/**
 * Editing the English text invalidates its audio; translation edits do not.
 * A line break inside the text splits the sentence in two (or more).
 */
export async function updateSentence(id: string, patch: { text?: string; translation?: string }) {
  const actorId = actor?.user_id ?? null;
  const s = await db.pron_sentences.get(id);
  if (!s) return;
  const parts = patch.text === undefined ? [] : patch.text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length && parts.join(' ') !== s.text) {
    await db.transaction('rw', db.pron_sentences, db.pron_audio_assets, db.storage_objects, async () => {
      await deleteAudioAsset(s.audio_id);
      await db.pron_sentences.update(id, {
        text: parts[0],
        audio_id: null,
        reference: null,
        updated_at: now(),
        updated_by: actorId,
        version: s.version + 1,
        ...(patch.translation !== undefined ? { translation: patch.translation } : {}),
      });
      if (parts.length > 1) {
        // Fractional ords keep the new pieces right after this sentence until renumbering.
        await db.pron_sentences.bulkAdd(
          parts.slice(1).map((text, i) => newSentence(s.text_id, s.academy_id, s.ord + (i + 1) / (parts.length + 1), text, '', actorId)),
        );
        await renumber(s.text_id);
      }
    });
  } else if (patch.translation !== undefined) {
    await db.pron_sentences.update(id, { translation: patch.translation, updated_at: now(), updated_by: actorId, version: s.version + 1 });
  }
}

export async function deleteSentence(id: string) {
  const s = await db.pron_sentences.get(id);
  if (!s) return;
  await db.transaction('rw', db.pron_sentences, db.pron_audio_assets, db.storage_objects, async () => {
    await deleteAudioAsset(s.audio_id);
    await db.pron_sentences.delete(id);
    await renumber(s.text_id);
  });
}

export async function mergeWithNext(id: string) {
  const s = await db.pron_sentences.get(id);
  if (!s) return;
  const next = await db.pron_sentences.where('[text_id+ord]').equals([s.text_id, s.ord + 1]).first();
  if (!next) return;
  await db.transaction('rw', db.pron_sentences, db.pron_audio_assets, db.storage_objects, async () => {
    await deleteAudioAsset(s.audio_id);
    await deleteAudioAsset(next.audio_id);
    await db.pron_sentences.update(id, {
      text: `${s.text} ${next.text}`,
      translation: [s.translation, next.translation].filter(Boolean).join(' '),
      audio_id: null,
      reference: null,
      updated_at: now(),
      updated_by: actor?.user_id ?? null,
      version: s.version + 1,
    });
    await db.pron_sentences.delete(next.id);
    await renumber(s.text_id);
  });
}

/** POST /pron/sentences/{id}/audio/upload-url → PUT /pron/sentences/{id}/audio */
export async function setSentenceAudio(
  sentence_id: string,
  asset: { source: AudioSource; provider: string; voice: string | null; blob: Blob; duration_sec: number },
  reference: ReferenceProfile | null,
) {
  const s = await db.pron_sentences.get(sentence_id);
  if (!s) return;
  const id = uid();
  const ext = asset.blob.type.includes('mpeg') ? 'mp3' : 'wav';
  const storage_path = `pron-audio/${s.academy_id}/${s.text_id}/${id}.${ext}`;
  const t = now();
  await db.transaction('rw', db.pron_audio_assets, db.pron_sentences, db.storage_objects, async () => {
    await deleteAudioAsset(s.audio_id);
    await db.storage_objects.put({ path: storage_path, blob: asset.blob, content_type: asset.blob.type || 'audio/wav', created_at: t });
    await db.pron_audio_assets.add({
      id,
      academy_id: s.academy_id,
      source: asset.source,
      provider: asset.provider,
      voice: asset.voice,
      storage_path,
      duration_sec: asset.duration_sec,
      clip_start: null,
      clip_end: null,
      created_at: t,
      created_by: actor?.user_id ?? null,
    });
    await db.pron_sentences.update(sentence_id, { audio_id: id, reference, updated_at: t });
  });
}
export const getAudioAsset = (id: string) => db.pron_audio_assets.get(id);

// ───────────── assignments (/pron/assignments)
async function withStudents(a: PronAssignment): Promise<Assignment> {
  const rows = await db.pron_assignment_students.where('assignment_id').equals(a.id).toArray();
  return { ...a, student_ids: rows.map((r) => r.student_id) };
}

export async function listAssignments(): Promise<Assignment[]> {
  const { academy_id } = who();
  const all = (await db.pron_assignments.toArray()).filter((a) => a.academy_id === academy_id);
  all.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return Promise.all(all.map(withStudents));
}

export async function getAssignment(id: string): Promise<Assignment | undefined> {
  const a = await db.pron_assignments.get(id);
  return a ? withStudents(a) : undefined;
}

export async function listAssignmentsForStudent(student_id: string): Promise<Assignment[]> {
  const ids = (await db.pron_assignment_students.where('student_id').equals(student_id).toArray()).map((r) => r.assignment_id);
  const rows = (await db.pron_assignments.bulkGet(ids)).filter((a): a is PronAssignment => !!a);
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return Promise.all(rows.map(withStudents));
}

export async function createAssignment(input: {
  text_id: string;
  class_id: string | null;
  title: string;
  from_ord: number;
  to_ord: number;
  student_ids: string[];
  due_on: DateOnly | null;
}): Promise<Assignment> {
  const { academy_id, user_id } = who();
  if (!input.student_ids.length) throw new Error('과제를 받을 학생을 골라 주세요.');
  const t = now();
  const row: PronAssignment = {
    id: uid(),
    academy_id,
    text_id: input.text_id,
    class_id: input.class_id,
    title: input.title,
    from_ord: Math.min(input.from_ord, input.to_ord),
    to_ord: Math.max(input.from_ord, input.to_ord),
    due_on: input.due_on,
    created_at: t,
    created_by: user_id,
    updated_at: t,
    version: 1,
  };
  await db.transaction('rw', db.pron_assignments, db.pron_assignment_students, async () => {
    await db.pron_assignments.add(row);
    await db.pron_assignment_students.bulkAdd(input.student_ids.map((student_id) => ({ assignment_id: row.id, student_id, academy_id })));
  });
  return { ...row, student_ids: input.student_ids };
}

export async function deleteAssignment(id: string) {
  await db.transaction('rw', ALL_PRON_TABLES(), () => deleteAssignmentData(id));
}

export async function assignmentSentences(a: PronAssignment): Promise<PronSentence[]> {
  return (await listSentences(a.text_id)).filter((s) => s.ord >= a.from_ord && s.ord <= a.to_ord);
}

// ───────────── attempts (speaking_logs + pron_attempts; every recording is kept)
async function joinAttempts(rows: PronAttemptRow[]): Promise<Attempt[]> {
  const ids = rows.map((r) => r.log_id);
  const [logs, judgments, disputes] = await Promise.all([
    db.speaking_logs.bulkGet(ids),
    db.pron_judgments.where('log_id').anyOf(ids).toArray(),
    db.pron_disputes.where('log_id').anyOf(ids).toArray(),
  ]);
  return rows
    .map((r, i) => {
      const log = logs[i];
      if (!log) return null;
      const js = judgments.filter((j) => j.log_id === r.log_id).map((j) => ({ word_index: j.word_index, verdict: j.verdict }));
      return {
        ...r,
        result: r.result && js.length ? applyJudgments(r.result, js) : r.result,
        engine_result: r.result,
        judgments: js,
        disputes: disputes.filter((d) => d.log_id === r.log_id).sort((a, b) => a.created_at.localeCompare(b.created_at)),
        class_id: log.class_id,
        audio_path: log.audio_path ?? '',
        duration_sec: Number(log.duration_sec ?? 0),
        recorded_at: log.recorded_at,
      };
    })
    .filter((a): a is Attempt => !!a)
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
}

/** POST /speaking-logs/upload-url → POST /speaking-logs (with the pron part). */
export async function addAttempt(input: {
  assignment_id: string;
  sentence_id: string;
  student_id: string;
  prompt: string;
  audio: Blob;
  duration_sec: number;
  engine: EngineId;
}): Promise<Attempt> {
  const { academy_id, user_id } = who();
  const assignment = await db.pron_assignments.get(input.assignment_id);
  const id = uid();
  const t = now();
  const ext = input.audio.type.includes('mp4') ? 'm4a' : input.audio.type.includes('wav') ? 'wav' : 'webm';
  const audio_path = `speaking-audio/${academy_id}/${input.student_id}/${t.slice(0, 7)}/${id}.${ext}`;
  const log: SpeakingLog = {
    id,
    academy_id,
    student_id: input.student_id,
    class_id: assignment?.class_id ?? null,
    prompt: input.prompt,
    audio_path,
    duration_sec: Math.round(input.duration_sec * 10) / 10,
    transcript: null,
    stt_model: null,
    recorded_at: t,
    recorded_by: user_id,
  };
  const row: PronAttemptRow = {
    log_id: id,
    academy_id,
    student_id: input.student_id,
    assignment_id: input.assignment_id,
    sentence_id: input.sentence_id,
    engine: input.engine,
    status: 'pending',
    overall: null,
    accuracy: null,
    fluency: null,
    completeness: null,
    prosody: null,
    result: null,
    error: null,
    analyzed_at: null,
  };
  await db.transaction('rw', db.storage_objects, db.speaking_logs, db.pron_attempts, async () => {
    await db.storage_objects.put({ path: audio_path, blob: input.audio, content_type: input.audio.type || 'audio/webm', created_at: t });
    await db.speaking_logs.add(log);
    await db.pron_attempts.add(row);
  });
  return {
    ...row,
    engine_result: null,
    judgments: [],
    disputes: [],
    class_id: log.class_id,
    audio_path,
    duration_sec: log.duration_sec ?? 0,
    recorded_at: t,
  };
}

/** 0–100 → the academy system's 1–5 rubric. */
export function toRubric(score: number | null): number | null {
  if (score === null) return null;
  return score >= 90 ? 5 : score >= 75 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : 1;
}

/**
 * PUT /pron/attempts/{log_id}/result — analysis runs in the browser; only the
 * result is stored. Also writes the 1–5 summary row the academy system reads.
 */
/** Writes the score columns and the 1–5 summary row the academy system reads. */
async function writeScores(log_id: string, effective: AssessmentResult, assessor: 'ai' | 'teacher') {
  const s = effective.scores;
  await db.pron_attempts.update(log_id, {
    overall: s.overall,
    accuracy: s.accuracy,
    fluency: s.fluency,
    completeness: s.completeness,
    prosody: s.prosody,
  });
  const log = await db.speaking_logs.get(log_id);
  await db.speaking_assessments.where('log_id').equals(log_id).delete();
  const summary: SpeakingAssessment = {
    id: uid(),
    log_id,
    academy_id: log?.academy_id ?? '',
    fluency: toRubric(s.fluency),
    pronunciation: toRubric(s.accuracy),
    grammar: null,
    vocabulary: null,
    feedback: effective.feedback.summary,
    // Only confident issues go to the academy system's reports.
    errors: (effective.issues ?? [])
      .filter((i) => !i.uncertain)
      .map((i) => ({
        type: i.kind,
        span: i.words.map((w) => effective.words[w]?.text).filter(Boolean).join(' '),
        suggestion: `P${i.priority} ${i.title}`,
      })),
    assessor,
    model: effective.engineVersion,
    created_at: now(),
    created_by: actor?.user_id ?? null,
  };
  await db.speaking_assessments.add(summary);
}

export async function saveAttemptResult(log_id: string, result: AssessmentResult | null, error?: string) {
  const t = now();
  await db.transaction('rw', db.pron_attempts, db.speaking_logs, db.speaking_assessments, async () => {
    if (!result) {
      await db.pron_attempts.update(log_id, { status: 'failed', error: error ?? '분석에 실패했어요.', analyzed_at: t });
      return;
    }
    await db.pron_attempts.update(log_id, { status: 'done', result, error: null, analyzed_at: t });
    await db.speaking_logs.update(log_id, {
      stt_model: result.engineVersion,
      transcript: result.words.filter((w) => w.errorType !== 'omission').map((w) => w.text).join(' '),
    });
    await writeScores(log_id, result, 'ai');
  });
}

// ───────────── teacher corrections & student disputes
/**
 * PUT /pron/attempts/{log_id}/judgments/{word_index} — verdict null removes the correction.
 * Recomputes the recording's scores and resolves open disputes about that word.
 */
export async function setJudgment(log_id: string, word_index: number, verdict: 'correct' | 'incorrect' | null) {
  const { academy_id, user_id } = who();
  const t = now();
  await db.transaction('rw', [db.pron_judgments, db.pron_attempts, db.speaking_logs, db.speaking_assessments, db.pron_disputes], async () => {
    const existing = await db.pron_judgments.where('[log_id+word_index]').equals([log_id, word_index]).first();
    if (existing) await db.pron_judgments.delete(existing.id);
    if (verdict) {
      const row: PronJudgment = { id: uid(), academy_id, log_id, word_index, verdict, created_at: t, created_by: user_id };
      await db.pron_judgments.add(row);
    }
    const attempt = await db.pron_attempts.get(log_id);
    if (attempt?.result) {
      const js = (await db.pron_judgments.where('log_id').equals(log_id).toArray()).map((j) => ({ word_index: j.word_index, verdict: j.verdict }));
      await writeScores(log_id, applyJudgments(attempt.result, js), js.length ? 'teacher' : 'ai');
    }
    await db.pron_disputes
      .where('log_id')
      .equals(log_id)
      .filter((d) => d.status === 'open' && (d.word_index === word_index || d.word_index === null))
      .modify({ status: 'resolved', resolved_at: t, resolved_by: user_id });
  });
}

/** POST /pron/attempts/{log_id}/disputes — a student flags a judgment as wrong. */
export async function addDispute(log_id: string, word_index: number | null, note = '') {
  const { academy_id } = who();
  const attempt = await db.pron_attempts.get(log_id);
  if (!attempt) return;
  const dup = await db.pron_disputes
    .where('log_id')
    .equals(log_id)
    .filter((d) => d.status === 'open' && d.word_index === word_index)
    .first();
  if (dup) return;
  const row: PronDispute = {
    id: uid(),
    academy_id,
    log_id,
    student_id: attempt.student_id,
    word_index,
    note,
    status: 'open',
    created_at: now(),
    resolved_at: null,
    resolved_by: null,
  };
  await db.pron_disputes.add(row);
}

export async function resolveDispute(id: string) {
  await db.pron_disputes.update(id, { status: 'resolved', resolved_at: now(), resolved_by: actor?.user_id ?? null });
}

export async function listAttempts(assignment_id: string, student_id: string): Promise<Attempt[]> {
  return joinAttempts(await db.pron_attempts.where('[assignment_id+student_id]').equals([assignment_id, student_id]).toArray());
}
export async function listAttemptsForAssignment(assignment_id: string): Promise<Attempt[]> {
  return joinAttempts(await db.pron_attempts.where('assignment_id').equals(assignment_id).toArray());
}
export async function listAttemptsForStudent(student_id: string): Promise<Attempt[]> {
  return joinAttempts(await db.pron_attempts.where('student_id').equals(student_id).toArray());
}

// ───────────── comments (/pron/comments)
export async function listComments(assignment_id: string, student_id: string): Promise<PronComment[]> {
  return (await db.pron_comments.where('[assignment_id+student_id]').equals([assignment_id, student_id]).toArray()).sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
}
export async function addComment(input: { assignment_id: string; student_id: string; sentence_id: string | null; body: string }) {
  const { academy_id, user_id } = who();
  await db.pron_comments.add({ ...input, id: uid(), academy_id, created_at: now(), created_by: user_id });
}
export const deleteComment = (id: string) => db.pron_comments.delete(id);

// ───────────── settings (pron_settings; azure_* is demo-only, server env later)
export async function getSettings(): Promise<AppSettings> {
  const row = await db.demo_settings.get('app');
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<AppSettings>) ?? {}) };
}
export async function saveSettings(patch: Partial<AppSettings>) {
  await db.demo_settings.put({ key: 'app', value: { ...(await getSettings()), ...patch } });
}

export async function resetAll() {
  await db.delete();
  location.reload();
}
