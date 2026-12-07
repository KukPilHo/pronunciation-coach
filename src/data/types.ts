import type { AssessmentResult, EngineId, ReferenceProfile } from '../engine/types';

export type Role = 'teacher' | 'student';

export interface User {
  id: string;
  role: Role;
  loginId: string;
  /** Demo build only: stored as plain text. Replace with real auth before production. */
  password: string;
  name: string;
  /** 초1 ~ 고3 */
  grade?: string;
  createdAt: number;
}

export interface TextDoc {
  id: string;
  title: string;
  createdBy: string;
  createdAt: number;
}

/** Where a sentence's native audio came from. Uploaded recordings can be added later without schema changes. */
export type AudioSource = 'tts' | 'upload';

export interface AudioAsset {
  id: string;
  source: AudioSource;
  /** e.g. "kokoro", "azure" */
  provider: string;
  voice?: string;
  blob: Blob;
  durationSec: number;
  createdAt: number;
}

export interface Sentence {
  id: string;
  textId: string;
  order: number;
  text: string;
  translation: string;
  audioId: string | null;
  /** Timing profile of the native audio, used for speed/rhythm comparison. */
  reference: ReferenceProfile | null;
}

export interface Assignment {
  id: string;
  textId: string;
  title: string;
  /** Inclusive sentence order range. */
  fromOrder: number;
  toOrder: number;
  studentIds: string[];
  dueAt: number | null;
  createdBy: string;
  createdAt: number;
}

export interface Attempt {
  id: string;
  assignmentId: string;
  textId: string;
  sentenceId: string;
  studentId: string;
  createdAt: number;
  audio: Blob;
  durationSec: number;
  engine: EngineId;
  /** null while analysis is running or if it failed. */
  result: AssessmentResult | null;
  error?: string;
}

export interface Comment {
  id: string;
  assignmentId: string;
  studentId: string;
  /** null = comment on the whole assignment */
  sentenceId: string | null;
  teacherId: string;
  body: string;
  createdAt: number;
}

export interface Settings {
  engine: EngineId;
  ttsProvider: 'kokoro' | 'azure';
  ttsVoice: string;
  azureKey: string;
  azureRegion: string;
}

export const DEFAULT_SETTINGS: Settings = {
  engine: 'local',
  ttsProvider: 'kokoro',
  ttsVoice: 'af_heart',
  azureKey: '',
  azureRegion: 'koreacentral',
};
