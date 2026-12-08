// Shared result shape for every pronunciation engine (local open-source model
// or Azure). Modeled on Azure Pronunciation Assessment's output so swapping
// engines never changes the UI or the stored data.

export type EngineId = 'local' | 'azure';

export type WordErrorType = 'none' | 'mispronunciation' | 'omission';
export type PhonemeIssue = 'substitution' | 'omission' | 'unclear';

export interface PhonemeResult {
  /** Expected phoneme (IPA). */
  ipa: string;
  /** 0–100 */
  score: number;
  /** What the engine heard instead, when it could tell. */
  heard?: string;
  issue?: PhonemeIssue;
  /** Raw model probability of the expected sound (kept so scores can be re-calibrated later). */
  p?: number;
  /** Strongest competing sound and its probability. */
  alt?: string;
  altP?: number;
  /** The engine is not sure about this flag; it is shown but not scored. */
  uncertain?: boolean;
  /** A vowel the student added right after this consonant (Korean epenthesis, e.g. "bigeu"). */
  inserted?: string;
  insertedP?: number;
  /** Korean-specific pattern behind the error (word-final stop said as a nasal before m/n). */
  pattern?: 'nasalization';
  start: number;
  end: number;
}

export interface StressResult {
  /** Index of the syllable that should carry primary stress. */
  expected: number;
  /** Index of the syllable the student made most prominent. */
  observed: number;
  ok: boolean;
  syllables: number;
}

export interface WordResult {
  index: number;
  text: string;
  /** 0–100 */
  score: number;
  errorType: WordErrorType;
  start: number;
  end: number;
  phonemes: PhonemeResult[];
  stress?: StressResult;
  /** Every flag on this word is uncertain: shown, not counted in the score. */
  uncertain?: boolean;
  /** Teacher's verdict overriding the engine. */
  teacher?: 'correct' | 'incorrect';
}

export interface PauseResult {
  /** Pause happened after this word index. */
  afterWord: number;
  duration: number;
  /** True when the reference text has punctuation here (a natural pause). */
  expected: boolean;
}

export interface Scores {
  overall: number;
  accuracy: number;
  fluency: number;
  completeness: number;
  /** null when the engine could not measure prosody. */
  prosody: number | null;
}

export interface FeedbackTip {
  title: string;
  body: string;
  words: string[];
}

export interface Feedback {
  summary: string;
  praise: string;
  /** Only the 1–2 most important things to fix in this sentence. */
  tips: FeedbackTip[];
  /** Number of further (lower-priority or uncertain) issues not shown as tips. */
  others?: number;
}

/** 1 = hurts intelligibility most (fix first), 3 = polish. */
export type Priority = 1 | 2 | 3;

export type IssueKind =
  | 'word-omission'
  | 'epenthesis'
  | 'nasalization'
  | 'substitution'
  | 'omission'
  | 'final-consonant'
  | 'stress'
  | 'pause'
  | 'teacher';

/** One thing to fix, possibly in several words. */
export interface Issue {
  /** Stable key, e.g. "sub:v>b" — the same error in different sentences shares it. */
  key: string;
  kind: IssueKind;
  priority: Priority;
  title: string;
  body: string;
  /** Word indices where it happened. */
  words: number[];
  ipa?: string;
  heard?: string;
  /** Lowest phoneme/word score among the occurrences (lower = worse). */
  severity: number;
  /** Shown as "확실하지 않음"; never chosen as a focus issue. */
  uncertain: boolean;
}

export interface AudioQuality {
  level: 'good' | 'fair' | 'poor';
  /** Loud speech level and background level (dBFS), and their difference. */
  peakDb: number;
  noiseDb: number;
  snrDb: number;
  /** Share of samples at full scale (0–1). */
  clipped: number;
  warnings: string[];
}

export interface AssessmentResult {
  engine: EngineId;
  engineVersion: string;
  scores: Scores;
  words: WordResult[];
  pauses: PauseResult[];
  /** Syllables per second while speaking (pauses excluded). */
  speechRate: number;
  /** Student rate ÷ reference audio rate, when a reference exists. */
  rateRatio: number | null;
  durationSec: number;
  feedback: Feedback;
  /** All detected issues, most important first. */
  issues?: Issue[];
  /** Keys of the 1–2 issues to fix first. */
  focus?: string[];
  quality?: AudioQuality;
  /** Set when the student should record again (low score or poor audio). */
  retry?: string | null;
  /** Scores before completeness weighting, kept so teacher corrections can recompute the total. */
  base?: { fluency: number; prosody: number | null };
}

/** Timing/prominence profile of the native reference audio for one sentence. */
export interface ReferenceProfile {
  speechRate: number;
  durationSec: number;
  /** Per word: share of total speaking time, prominent syllable, and audio timestamps (sec). */
  words: { duration: number; observedStress: number | null; start?: number; end?: number }[];
}

/** One word of the reference text with its expected phonemes. */
export interface G2PWord {
  text: string;
  /** Model-vocabulary tokens (IPA). */
  phonemes: string[];
  /** Index into `phonemes` of each syllable nucleus. */
  nuclei: number[];
  /** Index into `nuclei` of the primary-stressed syllable, or null. */
  stress: number | null;
  /** True when punctuation follows this word in the text. */
  punctAfter: boolean;
  /** Function word that natives usually reduce (a, the, to, of ...). */
  weak: boolean;
}

export interface AssessRequest {
  /** Mono 16 kHz samples. */
  audio: Float32Array;
  referenceText: string;
  reference?: ReferenceProfile | null;
}

export interface EngineProgress {
  stage: 'download' | 'ready' | 'analyzing';
  /** 0–1 for downloads. */
  progress?: number;
  message?: string;
}

export interface PronunciationEngine {
  id: EngineId;
  label: string;
  assess(req: AssessRequest, onProgress?: (p: EngineProgress) => void): Promise<AssessmentResult>;
  /** Build the reference profile from native audio (used for speed/rhythm comparison). */
  profileReference?(
    req: AssessRequest,
    onProgress?: (p: EngineProgress) => void,
  ): Promise<ReferenceProfile>;
}
