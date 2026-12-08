// Data shapes shared with the academy management system (학원관리 v1.0.0).
// Field names and value sets follow its Postgres tables and FastAPI JSON
// (snake_case, uuid ids, ISO timestamps, YYYY-MM-DD dates), so swapping the
// demo storage for the real API does not change any screen.
// DDL draft: supabase/pron_v0_2_draft.sql · design: docs/ams-compat.md
import type { AssessmentResult, EngineId, ReferenceProfile } from '../engine/types';

/** ISO 8601 timestamp (Postgres timestamptz as JSON). */
export type Timestamp = string;
/** YYYY-MM-DD (Postgres date as JSON). */
export type DateOnly = string;

export const GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3', '졸업'] as const;
export type Grade = (typeof GRADES)[number];
export type StudentStatus = 'active' | 'paused' | 'withdrawn';
export type StaffRole = 'admin' | 'teacher' | 'viewer' | 'pending';

// ───────────── 학원관리 v1.0.0에 이미 있는 표 (구조 그대로)

export interface Academy {
  id: string;
  name: string;
  slug: string | null;
  timezone: string;
  created_at: Timestamp;
}

/** Staff profile; id = auth user id. */
export interface Profile {
  id: string;
  name: string;
  phone: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AcademyMembership {
  academy_id: string;
  user_id: string;
  role: StaffRole;
  is_owner: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface Student {
  id: string;
  academy_id: string;
  name: string;
  grade: Grade | null;
  school_name: string | null;
  status: StudentStatus;
  registered_on: DateOnly;
  memo: string;
  created_at: Timestamp;
  created_by: string | null;
  updated_at: Timestamp;
  version: number;
}

export interface ClassRow {
  id: string;
  academy_id: string;
  name: string;
  class_type: string;
  is_archived: boolean;
  created_at: Timestamp;
  created_by: string | null;
}

export interface ClassMember {
  class_id: string;
  student_id: string;
  academy_id: string;
  joined_at: Timestamp;
}

/** One recording = one row (학원관리 speaking_logs). */
export interface SpeakingLog {
  id: string;
  academy_id: string;
  student_id: string;
  class_id: string | null;
  /** The sentence the student read. */
  prompt: string | null;
  /** speaking-audio/{academy_id}/{student_id}/{yyyy-mm}/{id}.webm */
  audio_path: string | null;
  duration_sec: number | null;
  transcript: string | null;
  /** Analysis engine version. */
  stt_model: string | null;
  recorded_at: Timestamp;
  recorded_by: string | null;
}

/** 1–5 rubric summary that the academy system's reports already read. */
export interface SpeakingAssessment {
  id: string;
  log_id: string;
  academy_id: string;
  fluency: number | null;
  pronunciation: number | null;
  grammar: number | null;
  vocabulary: number | null;
  feedback: string | null;
  errors: { type: string; span: string; suggestion: string }[];
  assessor: 'teacher' | 'ai';
  model: string | null;
  created_at: Timestamp;
  created_by: string | null;
}

// ───────────── 새로 제안하는 표

/** Student login (the academy system has staff login only). */
export interface StudentAccount {
  student_id: string;
  academy_id: string;
  user_id: string;
  login_id: string;
  created_at: Timestamp;
  created_by: string | null;
}

export interface PronText {
  id: string;
  academy_id: string;
  title: string;
  is_archived: boolean;
  created_at: Timestamp;
  created_by: string | null;
  updated_at: Timestamp;
  updated_by: string | null;
  version: number;
}

/** Where a sentence's native audio came from. 'upload' (human recording) comes next. */
export type AudioSource = 'tts' | 'upload';

export interface PronAudioAsset {
  id: string;
  academy_id: string;
  source: AudioSource;
  /** kokoro | azure | human */
  provider: string;
  voice: string | null;
  /** pron-audio/{academy_id}/{text_id}/{id}.wav */
  storage_path: string;
  duration_sec: number;
  /** Clip range inside a longer uploaded recording. */
  clip_start: number | null;
  clip_end: number | null;
  created_at: Timestamp;
  created_by: string | null;
}

export interface PronSentence {
  id: string;
  academy_id: string;
  text_id: string;
  ord: number;
  text: string;
  translation: string;
  audio_id: string | null;
  /** Timing profile of the native audio (speed/rhythm comparison). */
  reference: ReferenceProfile | null;
  updated_at: Timestamp;
  updated_by: string | null;
  version: number;
}

export interface PronAssignment {
  id: string;
  academy_id: string;
  text_id: string;
  /** Set when the assignment was given to a whole class. */
  class_id: string | null;
  title: string;
  from_ord: number;
  to_ord: number;
  due_on: DateOnly | null;
  created_at: Timestamp;
  created_by: string | null;
  updated_at: Timestamp;
  version: number;
}

export interface PronAssignmentStudent {
  assignment_id: string;
  student_id: string;
  academy_id: string;
}

export type AttemptStatus = 'pending' | 'done' | 'failed';

/** Pronunciation-coach part of one recording (log_id = speaking_logs.id). */
export interface PronAttemptRow {
  log_id: string;
  academy_id: string;
  student_id: string;
  assignment_id: string;
  sentence_id: string;
  engine: EngineId;
  status: AttemptStatus;
  overall: number | null;
  accuracy: number | null;
  fluency: number | null;
  completeness: number | null;
  prosody: number | null;
  result: AssessmentResult | null;
  error: string | null;
  analyzed_at: Timestamp | null;
}

export interface PronComment {
  id: string;
  academy_id: string;
  assignment_id: string;
  student_id: string;
  /** null = comment on the whole assignment */
  sentence_id: string | null;
  body: string;
  created_at: Timestamp;
  created_by: string | null;
}

/** Teacher correction of one word in one recording (recomputes that recording's scores). */
export interface PronJudgment {
  id: string;
  academy_id: string;
  log_id: string;
  word_index: number;
  verdict: 'correct' | 'incorrect';
  created_at: Timestamp;
  created_by: string | null;
}

/** A student saying "this judgment looks wrong". */
export interface PronDispute {
  id: string;
  academy_id: string;
  log_id: string;
  student_id: string;
  /** null = about the whole recording */
  word_index: number | null;
  note: string;
  status: 'open' | 'resolved';
  created_at: Timestamp;
  resolved_at: Timestamp | null;
  resolved_by: string | null;
}

/** What a teacher heard wrong in a word (optional detail of a pilot rating). */
export type RatingWordKind = 'sound' | 'extra' | 'missing' | 'stress';

/**
 * Pilot evaluation: one teacher's blind judgment of one recording, made
 * without seeing the engine result. Only compared with the engine; it never
 * changes scores (that is pron_judgments).
 */
export interface PronRating {
  id: string;
  academy_id: string;
  log_id: string;
  /** profiles.id of the teacher who listened. */
  rater_id: string;
  /** 1–5: how easily a listener understands (5 = very easily). null when unusable. */
  intelligibility: number | null;
  /** Words (engine word order) the teacher heard as wrong. */
  word_marks: { word_index: number; kind: RatingWordKind | null }[];
  /** The recording cannot be judged (silent, noisy, another sentence). */
  unusable: boolean;
  note: string;
  /** Time spent on this recording, for planning rating effort. */
  seconds: number | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface PronSettings {
  academy_id: string;
  engine: EngineId;
  tts_provider: 'kokoro' | 'azure';
  tts_voice: string;
  updated_at: Timestamp;
  updated_by: string | null;
}

// ───────────── API 응답 모양 (여러 표를 묶은 것)

/** GET /me — staff or student. */
export interface Session {
  user_id: string;
  name: string;
  academy_id: string;
  academy_name: string;
  kind: 'staff' | 'student';
  role: StaffRole | 'student';
  /** Set for students. */
  student_id: string | null;
  grade: Grade | null;
}

/** GET /students — with login id and class membership. */
export interface StudentWithAccount extends Student {
  login_id: string | null;
  class_ids: string[];
}

/** GET /pron/assignments — with the students it was given to. */
export interface Assignment extends PronAssignment {
  student_ids: string[];
}

/**
 * GET /pron/assignments/{id}/attempts — speaking_logs ⨝ pron_attempts.
 * `result` already has teacher corrections applied; `engine_result` is the untouched engine output.
 */
export interface Attempt extends PronAttemptRow {
  class_id: string | null;
  audio_path: string;
  duration_sec: number;
  recorded_at: Timestamp;
  engine_result: AssessmentResult | null;
  judgments: Pick<PronJudgment, 'word_index' | 'verdict'>[];
  disputes: PronDispute[];
}

/** Engine/voice choice. azure_* stay in the browser for the demo only; on the server they are env vars. */
export interface AppSettings {
  engine: EngineId;
  tts_provider: 'kokoro' | 'azure';
  tts_voice: string;
  azure_key: string;
  azure_region: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  engine: 'local',
  tts_provider: 'kokoro',
  tts_voice: 'af_heart',
  azure_key: '',
  azure_region: 'koreacentral',
};
