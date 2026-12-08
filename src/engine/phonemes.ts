// Phoneme knowledge for US English as written by eSpeak NG (the label set the
// wav2vec2-lv-60-espeak model was trained on).

const VOWEL_START = /^[aeiouæɑɐɒɔəɚɛɜɪʊʌᵻ]/;

export function isVowel(token: string): boolean {
  return VOWEL_START.test(token) || token === 'n̩';
}

/**
 * Pronunciations a native speaker may produce for the same dictionary phoneme
 * (reduced vowels, flaps, merged vowels, r-coloured vowels the model may emit
 * as one token or two). Scoring accepts any of these for the expected token.
 */
const ACCEPT: Record<string, string[]> = {
  ə: ['ɐ', 'ᵻ', 'ʌ', 'ɪ', 'ɚ'],
  ɐ: ['ə', 'ᵻ', 'ʌ', 'ɪ', 'a'],
  ᵻ: ['ɪ', 'ə', 'i', 'ɐ'],
  ʌ: ['ə', 'ɐ', 'a'],
  ɪ: ['ᵻ', 'i'],
  i: ['iː', 'ɪ', 'ᵻ'],
  iː: ['i'],
  uː: ['u', 'ʊ'],
  ʊ: ['u'],
  ɑː: ['ɑ', 'ɔː', 'ɔ', 'a', 'aː'],
  ɔː: ['ɔ', 'ɑː', 'ɑ', 'oː', 'o'],
  ɔ: ['ɔː', 'ɑː', 'ɑ', 'o'],
  ɜː: ['ɚ', 'ɜ'],
  ɚ: ['ɜː', 'ɹ', 'ɜ', 'ə'],
  ɛ: ['e'],
  æ: ['a'],
  oʊ: ['o', 'oː', 'əʊ'],
  eɪ: ['e', 'eː'],
  ɾ: ['t', 'd'],
  t: ['ɾ', 'ʔ', 'tʰ'],
  d: ['ɾ'],
  ʔ: ['t'],
  əl: ['l', 'ə', 'ɫ'],
  l: ['ɫ', 'əl'],
  n̩: ['n', 'ə'],
  ɹ: ['ɚ', 'ɻ'],
  ɑːɹ: ['ɑː', 'ɹ', 'ɔːɹ', 'ɑ'],
  ɔːɹ: ['oːɹ', 'ɔː', 'oː', 'ɹ', 'o'],
  oːɹ: ['ɔːɹ', 'ɔː', 'oː', 'ɹ', 'o'],
  // hare/hair/very: US speakers range from [ɛɹ] to [eɹ]
  ɛɹ: ['ɛ', 'ɹ', 'e', 'eɪ', 'ɛː'],
  ɪɹ: ['ɪ', 'iː', 'ɹ', 'i', 'iə'],
  ʊɹ: ['ʊ', 'ɹ', 'ɚ', 'uː', 'oːɹ', 'ɔːɹ'],
  aɪɚ: ['aɪ', 'ɚ', 'aɪə'],
  aɪə: ['aɪ', 'ə', 'aɪɚ'],
  iə: ['i', 'iː', 'ə'],
};

export function acceptedTokens(token: string): string[] {
  return [token, ...(ACCEPT[token] ?? [])];
}

/**
 * Sound pairs Korean speakers commonly swap. When the model hears the partner
 * sound with real probability, the phoneme is marked down even if the expected
 * sound also got some probability (the model tends to "auto-correct" common words).
 */
export const CONFUSABLE: Record<string, string[]> = {
  θ: ['s', 't', 'f'],
  ð: ['d', 'z', 't'],
  v: ['b'],
  b: ['v'],
  f: ['p', 'h'],
  p: ['f'],
  ɹ: ['l', 'r'],
  l: ['ɹ', 'r'],
  z: ['dʒ', 's'],
  dʒ: ['z', 'tʃ'],
  ʒ: ['dʒ', 'z', 'ʃ'],
  ʃ: ['s'],
  æ: ['ɛ', 'e'],
  ɛ: ['æ'],
  iː: ['ɪ'],
  ɪ: ['iː'],
};

const OBSTRUENTS = new Set(['p', 'b', 't', 'd', 'k', 'ɡ', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'tʃ', 'dʒ', 'ʔ', 'ɾ']);
const NASALS = new Set(['m', 'n', 'ŋ', 'n̩']);
const APPROXIMANTS = new Set(['l', 'ɹ', 'r', 'w', 'j', 'əl', 'ɫ', 'ɻ']);

function soundClass(token: string): string {
  if (isVowel(token) && token !== 'n̩' && token !== 'əl') return 'vowel';
  if (OBSTRUENTS.has(token)) return 'obstruent';
  if (NASALS.has(token)) return 'nasal';
  if (APPROXIMANTS.has(token)) return 'approximant';
  return token;
}

/** Stop, fricative, affricate or nasal: not a glide (j, w, "ju") or liquid. */
export function isTrueConsonant(token: string): boolean {
  return OBSTRUENTS.has(token) || (NASALS.has(token) && token !== 'n̩');
}

/**
 * True when `heard` is a plausible way to mispronounce `expected` (vowel for
 * vowel, stop/fricative for stop/fricative, a known Korean swap ...). A
 * different sentence read by mistake fills every slot with unrelated sounds.
 */
export function similarSound(expected: string, heard: string): boolean {
  if (CONFUSABLE[expected]?.includes(heard)) return true;
  return soundClass(expected) === soundClass(heard);
}

/** Reduced vowels accepted in function words. */
export const WEAK_VOWELS = ['ə', 'ɐ', 'ᵻ', 'ɪ', 'ʌ', 'ɚ', 'i'];

export const FUNCTION_WORDS = new Set(
  ('a an the to of and or but for from at as in on by with was were is are am be been ' +
    'he she we you they it his her him them their your our my me us that than then there ' +
    'can could will would shall should had has have do does did not so if some into').split(' '),
);

/** Tokens that can show up in US English output; used as the competitor pool. */
export const ENGLISH_TOKENS = [
  'p', 'b', 't', 'd', 'k', 'ɡ', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'm', 'n', 'ŋ',
  'l', 'ɹ', 'w', 'j', 'tʃ', 'dʒ', 'ɾ', 'ʔ', 'iː', 'ɪ', 'ɛ', 'æ', 'ɑː', 'ɔː', 'ʊ', 'uː', 'ʌ',
  'ə', 'ɐ', 'ᵻ', 'ɚ', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'oʊ', 'i', 'əl', 'ɑːɹ', 'ɔːɹ', 'oːɹ',
  'ɛɹ', 'ɪɹ', 'ʊɹ', 'aɪɚ', 'aɪə', 'iə', 'n̩', 'o', 'ɔ', 'ɑ', 'e', 'a', 'u', 'r',
];

/** Simple spelling a student can read, shown next to the IPA symbol. */
const READABLE: Record<string, string> = {
  θ: 'th', ð: 'th', ʃ: 'sh', ʒ: 'zh', tʃ: 'ch', dʒ: 'j', ŋ: 'ng', ɹ: 'r', j: 'y', ɡ: 'g',
  ɾ: 't/d', ʔ: 't', iː: 'ee', ɪ: 'i', ɛ: 'e', æ: 'a', ɑː: 'ah', ɔː: 'aw', ʊ: 'oo', uː: 'oo',
  ʌ: 'u', ə: 'uh', ɐ: 'uh', ᵻ: 'i', ɚ: 'er', ɜː: 'er', eɪ: 'ay', aɪ: 'eye', ɔɪ: 'oy',
  aʊ: 'ow', oʊ: 'oh', i: 'ee', əl: 'l', ɑːɹ: 'ar', ɔːɹ: 'or', oːɹ: 'or', ɛɹ: 'air',
  ɪɹ: 'ear', ʊɹ: 'oor', aɪɚ: 'ire', n̩: 'n',
};

export function readable(token: string): string {
  return READABLE[token] ?? token;
}

interface Tip {
  /** Short Korean label for the sound, e.g. "th 소리 [θ]". */
  label: string;
  /** How to make the sound. */
  how: string;
  /** Extra line when a specific wrong sound was heard. */
  whenHeard?: Record<string, string>;
}

/** Coaching tips for sounds Korean speakers commonly miss. */
const TIPS: Record<string, Tip> = {
  θ: {
    label: 'th 소리 [θ]',
    how: '혀끝을 윗니와 아랫니 사이에 살짝 내밀고 바람만 내보내세요.',
    whenHeard: {
      s: '"ㅆ"처럼 들렸어요. 혀가 이 사이로 나와야 해요.',
      t: '"ㅌ"처럼 들렸어요. 혀를 떼지 말고 바람을 길게 내보내세요.',
      f: '"f"처럼 들렸어요. 입술이 아니라 혀를 이 사이에 두세요.',
    },
  },
  ð: {
    label: 'th 소리 [ð]',
    how: '혀끝을 이 사이에 두고 목을 울리며 소리 내세요.',
    whenHeard: {
      d: '"ㄷ"처럼 들렸어요. 혀를 이 사이에 두고 부드럽게 울려 주세요.',
      z: '"z"처럼 들렸어요. 혀가 이 사이로 나와야 해요.',
    },
  },
  f: {
    label: 'f 소리',
    how: '윗니를 아랫입술에 살짝 대고 바람을 내보내세요.',
    whenHeard: { p: '"ㅍ"처럼 들렸어요. 두 입술을 붙이지 말고 윗니를 아랫입술에 대세요.' },
  },
  v: {
    label: 'v 소리',
    how: '윗니를 아랫입술에 대고 목을 울리며 소리 내세요.',
    whenHeard: { b: '"ㅂ"처럼 들렸어요. 두 입술을 붙이지 말고 윗니를 아랫입술에 대세요.' },
  },
  z: {
    label: 'z 소리',
    how: '"s" 입 모양에서 목을 울려 주세요. 혀가 입천장에 닿지 않아요.',
    whenHeard: { dʒ: '"ㅈ"처럼 들렸어요. 혀를 입천장에서 떼고 "s"에 울림만 더하세요.', s: '울림이 빠졌어요. 목에 손을 대고 떨림을 느껴 보세요.' },
  },
  ɹ: {
    label: 'r 소리',
    how: '혀끝이 입천장에 닿지 않게 뒤로 살짝 말고, 입술을 둥글게 하세요.',
    whenHeard: { l: '"l"처럼 들렸어요. 혀끝이 어디에도 닿으면 안 돼요.', ɾ: '혀가 입천장을 쳤어요. 혀끝을 띄운 채로 소리 내세요.' },
  },
  l: {
    label: 'l 소리',
    how: '혀끝을 윗니 바로 뒤 잇몸에 꾹 붙이고 소리 내세요.',
    whenHeard: { ɹ: '"r"처럼 들렸어요. 혀끝을 윗잇몸에 확실히 붙이세요.' },
  },
  ʃ: { label: 'sh 소리', how: '입술을 둥글게 내밀고 "쉬" 하고 바람을 내보내세요.', whenHeard: { s: '"s"처럼 들렸어요. 입술을 더 둥글게 내미세요.' } },
  ʒ: { label: 'zh 소리', how: '"sh" 입 모양에서 목을 울려 주세요.' },
  tʃ: { label: 'ch 소리', how: '입술을 둥글게 하고 "취"처럼 짧고 강하게 터뜨리세요.' },
  dʒ: { label: 'j 소리', how: '입술을 둥글게 하고 "쥐"처럼 목을 울리며 터뜨리세요.', whenHeard: { z: '"z"처럼 들렸어요. 혀를 입천장에 붙였다 떼세요.' } },
  æ: {
    label: '[æ] 소리 (cat의 a)',
    how: '입을 양옆으로 크게 벌리고 턱을 내려 "애"를 길게 내세요.',
    whenHeard: { ɛ: '"에"에 가깝게 들렸어요. 턱을 더 내리고 입을 크게 벌리세요.' },
  },
  ɪ: {
    label: '짧은 [ɪ] 소리 (sit의 i)',
    how: '"이"와 "에"의 중간으로 짧고 힘을 빼고 내세요.',
    whenHeard: { iː: '너무 길고 또렷한 "이"로 들렸어요. 힘을 빼고 짧게 내세요.' },
  },
  iː: {
    label: '긴 [iː] 소리 (see의 ee)',
    how: '입꼬리를 양옆으로 당기고 "이-" 하고 길게 내세요.',
    whenHeard: { ɪ: '너무 짧았어요. 입꼬리를 당기고 길게 끌어 주세요.' },
  },
  ʊ: { label: '짧은 [ʊ] 소리 (book의 oo)', how: '입술 힘을 빼고 "으"와 "우" 중간으로 짧게 내세요.' },
  uː: { label: '긴 [uː] 소리 (food의 oo)', how: '입술을 동그랗게 내밀고 "우-" 하고 길게 내세요.' },
  ɔː: { label: '[ɔː] 소리 (call의 a)', how: '턱을 내리고 입술을 살짝 둥글게 해서 "어"와 "오" 중간으로 내세요.', whenHeard: { oʊ: '"오우"로 들렸어요. 입 모양을 바꾸지 말고 한 소리로 내세요.' } },
  ɑː: { label: '[ɑː] 소리 (hot의 o)', how: '입을 크게 벌리고 "아"로 내세요.', whenHeard: { oʊ: '"오"로 들렸어요. 미국식은 "아"에 가까워요.' } },
  oʊ: { label: '[oʊ] 소리 (go의 o)', how: '"오"에서 "우"로 입술을 오므리며 미끄러지듯 내세요.', whenHeard: { ɔː: '"오" 한 소리로 끝났어요. 끝에 "우"를 살짝 붙이세요.' } },
  eɪ: { label: '[eɪ] 소리 (day의 ay)', how: '"에"에서 "이"로 미끄러지듯 내세요.', whenHeard: { ɛ: '"에" 한 소리로 끝났어요. 끝에 "이"를 살짝 붙이세요.' } },
  ɚ: { label: 'er 소리 [ɚ]', how: '혀를 뒤로 말아 올린 채 "어r" 하고 내세요.' },
  ɜː: { label: 'er 소리 [ɜː]', how: '혀를 뒤로 말아 올린 채 "어r" 하고 길게 내세요.' },
  ŋ: { label: 'ng 소리', how: '혀 뒤쪽을 입천장에 붙이고 코로 "응" 하고 내세요. 끝에 "그"를 붙이지 않아요.' },
  w: { label: 'w 소리', how: '입술을 동그랗게 모았다가 빠르게 펴세요.' },
};

const FINAL_CONSONANT_TIP = '단어 끝 자음을 끝까지 소리 내세요. 뒤에 "으"를 붙이지 않고 자음만 살짝 터뜨려요.';

export function tipFor(expected: string, heard?: string): { label: string; body: string } {
  const base = TIPS[expected] ?? TIPS[expected.slice(0, 1)];
  if (!base) {
    return { label: `[${expected}] 소리`, body: '원어민 음원을 느리게 듣고 이 소리의 입 모양을 따라 해 보세요.' };
  }
  const extra = heard ? base.whenHeard?.[heard] : undefined;
  return { label: base.label, body: extra ? `${extra} ${base.how}` : base.how };
}

export { FINAL_CONSONANT_TIP };
