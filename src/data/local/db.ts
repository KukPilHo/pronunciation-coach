import Dexie, { type Table } from 'dexie';
import type {
  Academy,
  AcademyMembership,
  ClassMember,
  ClassRow,
  PronAssignment,
  PronAssignmentStudent,
  PronAttemptRow,
  PronAudioAsset,
  PronComment,
  PronDispute,
  PronJudgment,
  PronRating,
  PronSentence,
  PronText,
  Profile,
  SpeakingAssessment,
  SpeakingLog,
  Student,
  StudentAccount,
} from '../types';

/** Stand-in for Supabase Auth in the demo (plain-text passwords, demo only). */
export interface DemoAuthUser {
  id: string;
  /** Staff: e-mail style id. Students: login_id. */
  login: string;
  password: string;
  kind: 'staff' | 'student';
}

/** Stand-in for Supabase Storage. */
export interface StorageObject {
  path: string;
  blob: Blob;
  content_type: string;
  created_at: string;
}

// Demo storage. Table and column names mirror the academy system's Postgres
// tables, so demo data can be exported to SQL as-is. Only repo.ts touches it.
class LocalDB extends Dexie {
  academies!: Table<Academy, string>;
  profiles!: Table<Profile, string>;
  academy_memberships!: Table<AcademyMembership, [string, string]>;
  students!: Table<Student, string>;
  classes!: Table<ClassRow, string>;
  class_members!: Table<ClassMember, [string, string]>;
  speaking_logs!: Table<SpeakingLog, string>;
  speaking_assessments!: Table<SpeakingAssessment, string>;
  student_accounts!: Table<StudentAccount, string>;
  pron_texts!: Table<PronText, string>;
  pron_audio_assets!: Table<PronAudioAsset, string>;
  pron_sentences!: Table<PronSentence, string>;
  pron_assignments!: Table<PronAssignment, string>;
  pron_assignment_students!: Table<PronAssignmentStudent, [string, string]>;
  pron_attempts!: Table<PronAttemptRow, string>;
  pron_comments!: Table<PronComment, string>;
  pron_judgments!: Table<PronJudgment, string>;
  pron_disputes!: Table<PronDispute, string>;
  pron_ratings!: Table<PronRating, string>;
  demo_auth_users!: Table<DemoAuthUser, string>;
  storage_objects!: Table<StorageObject, string>;
  demo_settings!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    // v0.1 used 'pronunciation-coach' with a different layout; this is a fresh store.
    super('pronunciation-coach-v2');
    this.version(1).stores({
      academies: 'id',
      profiles: 'id',
      academy_memberships: '[academy_id+user_id], user_id',
      students: 'id, academy_id',
      classes: 'id, academy_id',
      class_members: '[class_id+student_id], student_id, class_id',
      speaking_logs: 'id, student_id',
      speaking_assessments: 'id, log_id',
      student_accounts: 'student_id, &user_id, &[academy_id+login_id]',
      pron_texts: 'id, academy_id, created_at',
      pron_audio_assets: 'id',
      pron_sentences: 'id, text_id, [text_id+ord]',
      pron_assignments: 'id, text_id, created_at',
      pron_assignment_students: '[assignment_id+student_id], student_id, assignment_id',
      pron_attempts: 'log_id, assignment_id, student_id, sentence_id, [assignment_id+student_id]',
      pron_comments: 'id, [assignment_id+student_id]',
      demo_auth_users: 'id, &login',
      storage_objects: 'path',
      demo_settings: 'key',
    });
    // v0.3: teacher corrections and student disputes
    this.version(2).stores({
      pron_judgments: 'id, log_id, &[log_id+word_index]',
      pron_disputes: 'id, log_id, status',
    });
    // v0.4: pilot evaluation (teachers' blind ratings)
    this.version(3).stores({
      pron_ratings: 'id, log_id, rater_id, &[log_id+rater_id]',
    });
  }
}

export const db = new LocalDB();
