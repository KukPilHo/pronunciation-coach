// Text -> expected phonemes, using eSpeak NG (via phonemizer.js). The acoustic
// model was trained on eSpeak labels, so this gives an exact label match.
import { phonemize } from 'phonemizer';
import { FUNCTION_WORDS, isVowel } from './phonemes';
import type { G2PWord } from './types';

/** Split a sentence into speakable words, remembering punctuation after each. */
export function splitWords(text: string): { text: string; punctAfter: boolean }[] {
  const re = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;
  const matches: { text: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) matches.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return matches.map((w, i) => {
    const next = matches[i + 1]?.start ?? text.length;
    const between = text.slice(w.end, next);
    return { text: w.text, punctAfter: /[.,;:!?—–]/.test(between) || i === matches.length - 1 };
  });
}

function tokenize(ipa: string, vocabTokens: string[]) {
  const phonemes: string[] = [];
  const nuclei: number[] = [];
  let stress: number | null = null;
  let pendingPrimary = false;
  let i = 0;
  while (i < ipa.length) {
    const ch = ipa[i];
    if (ch === 'ˈ') {
      pendingPrimary = true;
      i++;
      continue;
    }
    const matched = vocabTokens.find((tok) => ipa.startsWith(tok, i));
    if (!matched) {
      i++; // stress/length marks and anything the model has no label for
      continue;
    }
    if (isVowel(matched)) {
      if (pendingPrimary && stress === null) stress = nuclei.length;
      pendingPrimary = false;
      nuclei.push(phonemes.length);
    }
    phonemes.push(matched);
    i += matched.length;
  }
  return { phonemes, nuclei, stress };
}

const cache = new Map<string, string>();

/**
 * Words are phonemized one at a time: in whole sentences eSpeak glues function
 * words together ("was a" -> "wʌzɐ"), which loses the word boundaries we need.
 * Reduced forms of function words are handled at scoring time instead.
 *
 * @param vocabTokens model vocabulary tokens, longest first.
 */
export async function g2p(text: string, vocabTokens: string[]): Promise<G2PWord[]> {
  const out: G2PWord[] = [];
  for (const w of splitWords(text)) {
    const key = w.text.toLowerCase().replace('’', "'");
    let ipa = cache.get(key);
    if (ipa === undefined) {
      ipa = (await phonemize(key, 'en-us')).join('').replace(/\s+/g, '');
      cache.set(key, ipa);
    }
    out.push({ text: w.text, punctAfter: w.punctAfter, weak: FUNCTION_WORDS.has(key), ...tokenize(ipa, vocabTokens) });
  }
  return out;
}
