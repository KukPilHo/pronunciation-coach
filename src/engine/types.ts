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
  tips: FeedbackTip[];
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
