// Ranks pronunciation errors by how much they hurt intelligibility for
// Korean learners of US English, and words the coaching text.
//
// Priority 1 (fix first) comes from intelligibility research on Korean
// speakers (Barrass et al.: inserted vowels 15–38% intelligible, final stop
// turned nasal 31%, /wʊ/ 28%, /ɝ/ 49%, f→p 66%, v→b 62%) plus high
// functional-load contrasts. θ/s, ð/d, æ/ɛ were mostly understood (77–95%),
// so they are "polish". l/r sits in the middle: those listeners were not
// US natives, who may be stricter about it. See reports/해외 발음 코칭 서비스와 연구 동향.md.
import { isVowel, tipFor } from './phonemes';
import type { Priority } from './types';

const P1_SUBSTITUTIONS = new Set(['f>p', 'v>b', 'p>f', 'b>v', 'f>h']);
const P3_EXPECTED = new Set(['θ', 'ð', 'æ', 'ɛ', 'ʊ', 'ɔː', 'ɑː', 'oʊ', 'eɪ', 'ə', 'ɐ', 'ᵻ', 'ʌ']);
const R_VOWELS = new Set(['ɜː', 'ɚ', 'ɜ']);

export function substitutionPriority(expected: string, heard: string | undefined, nextExpected?: string): Priority {
  if (R_VOWELS.has(expected)) return 1;
  if (expected === 'w' && (nextExpected === 'ʊ' || nextExpected === 'uː' || nextExpected === 'u')) return 1;
  if (heard && P1_SUBSTITUTIONS.has(`${expected}>${heard}`)) return 1;
  if (P3_EXPECTED.has(expected)) return 3;
  if (isVowel(expected)) return 3;
  return 2;
}

export function omissionPriority(expected: string, isWordFinal: boolean, nextExpected?: string): Priority {
  if (expected === 'w' && (nextExpected === 'ʊ' || nextExpected === 'uː')) return 1;
  if (R_VOWELS.has(expected)) return 1;
  if (isWordFinal && !isVowel(expected)) return 2;
  return isVowel(expected) ? 3 : 2;
}

const NASAL_OF: Record<string, string> = { p: 'm', b: 'm', t: 'n', d: 'n', k: 'ŋ', ɡ: 'ŋ' };
export const nasalOf = (stop: string): string | undefined => NASAL_OF[stop];

/**
 * Vowels a Korean speaker tends to add after a consonant (으, 이 after ch/j/sh).
 * The recognizer labels 으 inconsistently (ɨ, ʊ, uː, ə, a ...), so the set is broad;
 * it is only checked where no vowel is expected.
 */
export function epentheticVowels(consonant: string): string[] {
  const base = ['ɨ', 'ɯ', 'ə', 'ɐ', 'ᵻ', 'ʊ', 'u', 'uː', 'a', 'ʌ', 'ɑː', 'oʊ'];
  return ['tʃ', 'dʒ', 'ʃ', 'ʒ'].includes(consonant) ? [...base, 'i', 'iː', 'ɪ'] : base;
}

export interface Coaching {
  title: string;
  body: string;
}

export function coachEpenthesis(consonant: string, word: string): Coaching {
  const ko = ['tʃ', 'dʒ', 'ʃ', 'ʒ'].includes(consonant) ? '"이"' : '"으"';
  return {
    title: '자음 뒤에 모음을 넣었어요',
    body: `${word} 의 ${consonant} 뒤에 ${ko} 소리가 붙었어요. 음절이 하나 늘어나 다른 단어처럼 들려요. 자음에서 바로 멈추거나 다음 소리로 넘어가세요.`,
  };
}

export function coachNasalization(stop: string, nasal: string, word: string, next: string): Coaching {
  return {
    title: '받침이 콧소리로 바뀌었어요',
    body: `${word} ${next} 를 한국어처럼 이어 읽어 ${stop} 가 ${nasal} 로 바뀌었어요. ${word} 의 ${stop} 를 짧게 끊고 ${next} 를 시작하세요.`,
  };
}

export function coachSubstitution(expected: string, heard: string | undefined, nextExpected?: string): Coaching {
  if (expected === 'w' && (nextExpected === 'ʊ' || nextExpected === 'uː')) {
    return {
      title: 'w 소리가 빠졌어요 (wool, woman)',
      body: '"울"이 아니라 입술을 먼저 동그랗게 모은 뒤 "우-울" 하고 미끄러지듯 시작하세요.',
    };
  }
  if (R_VOWELS.has(expected)) {
    return {
      title: 'er 소리 [ɝ] (girl, bird)',
      body: '"걸"처럼 "어"로 끝내지 말고, 혀를 뒤로 말아 올린 채 "어r" 하고 길게 내세요.',
    };
  }
  const t = tipFor(expected, heard);
  return { title: t.label, body: t.body };
}
