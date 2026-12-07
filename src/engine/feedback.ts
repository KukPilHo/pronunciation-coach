// Rule-based Korean coaching text (no LLM call, so it costs nothing).
import { FINAL_CONSONANT_TIP, isVowel, tipFor } from './phonemes';
import type { Feedback, FeedbackTip, PauseResult, Scores, WordResult } from './types';

interface Input {
  scores: Scores;
  words: WordResult[];
  pauses: PauseResult[];
  rateRatio: number | null;
}

const ORDINAL = ['첫', '두', '세', '네', '다섯', '여섯'];

export function buildFeedback({ scores, words, pauses, rateRatio }: Input): Feedback {
  const tips: FeedbackTip[] = [];

  const omitted = words.filter((w) => w.errorType === 'omission');
  if (omitted.length) {
    tips.push({
      title: '빠뜨린 단어',
      body: '이 단어들이 잘 들리지 않았어요. 문장을 끝까지 또박또박 읽어 보세요.',
      words: omitted.map((w) => w.text),
    });
  }

  // Group flagged phonemes by the expected sound (and what was heard instead).
  const groups = new Map<string, { ipa: string; heard?: string; words: Set<string>; count: number; final: number }>();
  for (const w of words) {
    if (w.errorType === 'omission') continue;
    w.phonemes.forEach((p, i) => {
      if (!p.issue) return;
      const key = `${p.ipa}>${p.issue === 'substitution' ? p.heard : ''}`;
      const g = groups.get(key) ?? { ipa: p.ipa, heard: p.issue === 'substitution' ? p.heard : undefined, words: new Set(), count: 0, final: 0 };
      g.words.add(w.text);
      g.count++;
      if (i === w.phonemes.length - 1 && !isVowel(p.ipa) && p.issue === 'omission') g.final++;
      groups.set(key, g);
    });
  }
  const ranked = [...groups.values()].sort((a, b) => b.count - a.count);
  const finals = ranked.filter((g) => g.final > 0);
  if (finals.length) {
    tips.push({
      title: '단어 끝소리',
      body: FINAL_CONSONANT_TIP,
      words: [...new Set(finals.flatMap((g) => [...g.words]))],
    });
  }
  for (const g of ranked.filter((g) => g.final === 0).slice(0, 3)) {
    const tip = tipFor(g.ipa, g.heard);
    tips.push({ title: tip.label, body: tip.body, words: [...g.words] });
  }

  const stressMisses = words.filter((w) => w.stress && !w.stress.ok);
  if (stressMisses.length) {
    tips.push({
      title: '강세 위치',
      body: stressMisses
        .map((w) => `${w.text}: ${ORDINAL[w.stress!.expected] ?? w.stress!.expected + 1} 번째 음절을 더 세고 길게`)
        .join(' · '),
      words: stressMisses.map((w) => w.text),
    });
  }

  const hesitations = pauses.filter((p) => !p.expected);
  if (hesitations.length) {
    tips.push({
      title: '끊어 읽기',
      body: '문장 중간에서 멈칫했어요. 쉼표나 마침표에서만 쉬고 나머지는 이어서 읽어 보세요.',
      words: hesitations.map((p) => words[p.afterWord]?.text).filter(Boolean),
    });
  }
  if (rateRatio !== null && rateRatio < 0.7) {
    tips.push({
      title: '읽는 속도',
      body: `원어민 음원보다 많이 느려요 (약 ${Math.round(rateRatio * 100)}% 속도). 음원을 한 번 더 듣고 리듬을 따라가 보세요.`,
      words: [],
    });
  }

  const s = scores.overall;
  const summary =
    s >= 90
      ? '원어민 발음에 아주 가까워요.'
      : s >= 80
        ? '전체적으로 또렷하고 자연스러워요. 아래 한두 가지만 다듬어 보세요.'
        : s >= 65
          ? '뜻은 잘 전달돼요. 표시된 소리를 집중해서 다시 연습해 보세요.'
          : s >= 45
            ? '몇몇 단어가 알아듣기 어려웠어요. 느린 속도로 음원을 듣고 한 단어씩 따라 해 보세요.'
            : '아직 많이 달라요. 음원을 0.7배속으로 듣고 짧게 끊어서 따라 해 보세요.';

  const dims: [string, number | null][] = [
    ['정확도', scores.accuracy],
    ['유창성', scores.fluency],
    ['완성도', scores.completeness],
    ['강세·리듬', scores.prosody],
  ];
  const best = dims.filter((d): d is [string, number] => d[1] !== null).sort((a, b) => b[1] - a[1])[0];
  const subjectParticle = (label: string) => {
    const code = label.charCodeAt(label.length - 1);
    return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0 ? '이' : '가';
  };
  const praise = best && best[1] >= 75 ? `${best[0]}${subjectParticle(best[0])} 가장 좋았어요 (${best[1]}점).` : '';

  return { summary, praise, tips: tips.slice(0, 5) };
}
