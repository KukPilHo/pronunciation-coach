// Ranks pronunciation errors by how much they hurt intelligibility for
// Korean learners of US English, and words the coaching text.
//
// Priority 1 (fix first) comes from intelligibility research on Korean
// speakers (Barrass et al.: inserted vowels 15–38% intelligible, final stop
// turned nasal 31%, /wʊ/ 28%, /ɝ/ 49%, f→p 66%, v→b 62%) plus high
// functional-load contrasts. θ/s, ð/d, æ/ɛ were mostly understood (77–95%),
// so they are "polish". l/r sits in the middle: those listeners were not
// US natives, who may be stricter about it. See reports/해외 발음 코칭 서비스와 연구 동향.md.
import { isVowel, readable, tipFor } from './phonemes';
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

const EPENTHESIS_TITLE = '자음 뒤에 모음을 넣었어요';
const NASAL_TITLE = '받침이 콧소리로 바뀌었어요';

/** Without `word`: the general explanation, for an issue found in several words. */
export function coachEpenthesis(consonant: string, word?: string): Coaching {
  if (!word) {
    return {
      title: EPENTHESIS_TITLE,
      body: '단어 끝이나 자음 사이에 "으"(ch·sh·j 뒤에서는 "이") 소리가 붙었어요. 음절이 하나 늘어나 다른 단어처럼 들려요. 자음에서 바로 멈추거나 다음 소리로 넘어가세요.',
    };
  }
  const ko = ['tʃ', 'dʒ', 'ʃ', 'ʒ'].includes(consonant) ? '"이"' : '"으"';
  return {
    title: EPENTHESIS_TITLE,
    body: `${word} 의 ${readable(consonant)} 뒤에 ${ko} 소리가 붙었어요. 음절이 하나 늘어나 다른 단어처럼 들려요. 자음에서 바로 멈추거나 다음 소리로 넘어가세요.`,
  };
}

/** Without `word`: the general explanation, for an issue found in several words. */
export function coachNasalization(stop: string, nasal: string, word?: string, next?: string): Coaching {
  const s = readable(stop);
  const n = readable(nasal);
  if (!word) {
    return {
      title: NASAL_TITLE,
      body: `m·n 앞의 ${s} 를 한국어처럼 이어 읽어 ${n} 로 바뀌었어요. ${s} 를 짧게 끊고 다음 단어를 시작하세요.`,
    };
  }
  return {
    title: NASAL_TITLE,
    body: `${word} ${next ?? ''} 를 한국어처럼 이어 읽어 ${s} 가 ${n} 로 바뀌었어요. ${word} 의 ${s} 를 짧게 끊고 ${next ?? '다음 단어'} 를 시작하세요.`,
  };
}

/**
 * A few words for a chip or a table cell ("v → b", "모음 넣기"), where the
 * full title would not fit. IPA is shown as simple spelling.
 */
export function shortLabel(i: { kind: string; ipa?: string; heard?: string; title: string }): string {
  switch (i.kind) {
    case 'epenthesis':
      return '모음 넣기';
    case 'nasalization':
      return i.ipa && i.heard ? `받침 ${readable(i.ipa)} → ${readable(i.heard)}` : '받침 콧소리';
    case 'final-consonant':
      return '끝소리 빠짐';
    case 'word-omission':
      return '단어 빠뜨림';
    case 'teacher':
      return '선생님 표시';
    case 'stress':
      return '강세';
    case 'pause':
      return '멈춤';
  }
  if (!i.ipa) return i.title;
  if (R_VOWELS.has(i.ipa)) return 'er 소리';
  if (i.ipa === 'w') return 'w 소리';
  if (i.kind === 'omission') return `${readable(i.ipa)} 빠짐`;
  return i.heard ? `${readable(i.ipa)} → ${readable(i.heard)}` : `${readable(i.ipa)} 소리`;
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
