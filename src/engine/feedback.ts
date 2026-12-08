// Rule-based Korean coaching (no LLM call, so it costs nothing).
// Research behind the rules (reports/해외 발음 코칭 서비스와 연구 동향.md):
// - show only 1–2 confident issues per sentence: feedback that is mostly right
//   helps as much as perfect feedback, mostly-wrong feedback does not help
//   (Silpachai et al. 2024);
// - rank by harm to intelligibility, not by how often a sound appears.
import { coachEpenthesis, coachNasalization, coachSubstitution, omissionPriority, substitutionPriority } from './korean';
import { DIMENSIONS, HELD_SUMMARY, levelFor } from './levels';
import { FINAL_CONSONANT_TIP, isVowel } from './phonemes';
import type { Feedback, Issue, PauseResult, Priority, Scores, WordResult } from './types';

const ORDINAL = ['첫', '두', '세', '네', '다섯', '여섯'];

interface Acc {
  key: string;
  kind: Issue['kind'];
  priority: Priority;
  title: string;
  body: string;
  words: Set<number>;
  ipa?: string;
  heard?: string;
  severity: number;
  confident: boolean;
  /** Body without word names, used once the issue covers several words. */
  general?: string;
}

/** Every issue in the sentence, most important first. */
export function buildIssues(words: WordResult[], pauses: PauseResult[], rateRatio: number | null): Issue[] {
  const acc = new Map<string, Acc>();
  const add = (a: Omit<Acc, 'words' | 'confident'> & { word: number; confident: boolean }) => {
    const cur = acc.get(a.key);
    if (cur) {
      cur.words.add(a.word);
      cur.severity = Math.min(cur.severity, a.severity);
      cur.confident ||= a.confident;
      cur.priority = Math.min(cur.priority, a.priority) as Priority;
      return;
    }
    const { word, ...rest } = a;
    acc.set(a.key, { ...rest, words: new Set([word]) });
  };

  words.forEach((w, wi) => {
    if (w.teacher === 'correct') return;
    if (w.teacher === 'incorrect') {
      add({
        key: 'teacher',
        kind: 'teacher',
        priority: 1,
        title: '선생님이 다시 연습하라고 표시한 단어',
        body: '모범 발음을 듣고 이 단어만 몇 번 따라 해 보세요.',
        word: wi,
        severity: Math.min(w.score, 50),
        confident: true,
      });
    }
    if (w.errorType === 'omission') {
      add({
        key: 'word-omission',
        kind: 'word-omission',
        priority: 1,
        title: '빠뜨린 단어',
        body: '이 단어가 들리지 않았어요. 문장을 끝까지 한 단어씩 또박또박 읽어 보세요.',
        word: wi,
        severity: 0,
        confident: !w.uncertain,
      });
      return;
    }
    w.phonemes.forEach((p, pi) => {
      const next = w.phonemes[pi + 1]?.ipa;
      const confident = !p.uncertain;
      if (p.inserted) {
        const c = coachEpenthesis(p.ipa, w.text);
        // Severity from how clearly the added vowel was heard (the consonant itself may be fine).
        const severity = Math.min(60, Math.round(100 * (1 - (p.insertedP ?? 0.4))));
        add({ key: 'epenthesis', kind: 'epenthesis', priority: 1, ...c, general: coachEpenthesis(p.ipa).body, word: wi, severity, confident });
      }
      if (!p.issue) return;
      if (p.pattern === 'nasalization' && p.heard) {
        const c = coachNasalization(p.ipa, p.heard, w.text, words[wi + 1]?.text ?? '');
        const general = coachNasalization(p.ipa, p.heard).body;
        add({ key: `nasal:${p.ipa}>${p.heard}`, kind: 'nasalization', priority: 1, ...c, general, ipa: p.ipa, heard: p.heard, word: wi, severity: p.score, confident });
        return;
      }
      const isFinal = pi === w.phonemes.length - 1;
      if (p.issue === 'omission') {
        if (isFinal && !isVowel(p.ipa)) {
          add({
            key: 'final-consonant',
            kind: 'final-consonant',
            priority: omissionPriority(p.ipa, true, next),
            title: '단어 끝소리가 빠졌어요',
            body: FINAL_CONSONANT_TIP,
            ipa: p.ipa,
            word: wi,
            severity: p.score,
            confident,
          });
        } else {
          const c = coachSubstitution(p.ipa, undefined, next);
          add({ key: `omit:${p.ipa}`, kind: 'omission', priority: omissionPriority(p.ipa, false, next), ...c, ipa: p.ipa, word: wi, severity: p.score, confident });
        }
        return;
      }
      const heard = p.issue === 'substitution' ? p.heard : undefined;
      const c = coachSubstitution(p.ipa, heard, next);
      add({
        key: heard ? `sub:${p.ipa}>${heard}` : `unclear:${p.ipa}`,
        kind: 'substitution',
        priority: substitutionPriority(p.ipa, heard, next),
        ...c,
        ipa: p.ipa,
        heard,
        word: wi,
        severity: p.score,
        // An unclear sound with no clear alternative is never presented as certain.
        confident: confident && !!heard,
      });
    });
    if (w.stress && !w.stress.ok) {
      add({
        key: 'stress',
        kind: 'stress',
        priority: 2,
        title: '강세 위치',
        body: `${w.text}: ${ORDINAL[w.stress.expected] ?? w.stress.expected + 1} 번째 음절을 더 세고 길게 읽어요.`,
        word: wi,
        severity: 60,
        confident: true,
      });
    }
  });

  const hesitations = pauses.filter((p) => !p.expected && words[p.afterWord]?.teacher !== 'correct');
  if (hesitations.length) {
    const longest = hesitations.reduce((a, p) => (p.duration > a.duration ? p : a));
    const total = hesitations.reduce((a, p) => a + p.duration, 0);
    hesitations.forEach((p) =>
      add({
        key: 'pause',
        kind: 'pause',
        priority: total >= 0.6 ? 2 : 3,
        title: `${words[longest.afterWord]?.text ?? ''} 다음에 ${longest.duration.toFixed(1)}초 멈췄어요`,
        body: '쉼표나 마침표에서만 짧게(0.3초 정도) 쉬고, 나머지는 이어서 읽어 보세요.',
        word: p.afterWord,
        severity: Math.max(0, 70 - total * 20),
        confident: true,
      }),
    );
  }
  if (rateRatio !== null && rateRatio < 0.7) {
    add({
      key: 'rate',
      kind: 'pause',
      priority: 3,
      title: '읽는 속도가 느려요',
      body: `원어민 음원의 약 ${Math.round(rateRatio * 100)}% 속도예요. 음원을 한 번 더 듣고 리듬을 따라가 보세요.`,
      word: 0,
      severity: Math.round(rateRatio * 100),
      confident: true,
    });
  }

  return [...acc.values()]
    .map((a) => ({
      key: a.key,
      kind: a.kind,
      priority: a.priority,
      title: a.title,
      body: a.words.size > 1 && a.general ? a.general : a.body,
      words: [...a.words].sort((x, y) => x - y),
      ipa: a.ipa,
      heard: a.heard,
      severity: a.severity,
      uncertain: !a.confident,
    }))
    .sort((x, y) => Number(x.uncertain) - Number(y.uncertain) || x.priority - y.priority || x.severity - y.severity || y.words.length - x.words.length);
}

/** Title and explanation of `issue` as it applies to one word (for that word's card). */
export function issueForWord(issue: Issue, words: WordResult[], wi: number): { title: string; body: string } {
  const w = words[wi];
  if (w && issue.kind === 'epenthesis') {
    const p = w.phonemes.find((x) => x.inserted);
    if (p) return coachEpenthesis(p.ipa, w.text);
  }
  if (w && issue.kind === 'nasalization' && issue.ipa && issue.heard) {
    return coachNasalization(issue.ipa, issue.heard, w.text, words[wi + 1]?.text);
  }
  return { title: issue.title, body: issue.body };
}

/** The 1–2 confident issues the student should fix first. */
export function selectFocus(issues: Issue[], max = 2): string[] {
  return issues
    .filter((i) => !i.uncertain && i.key !== 'rate')
    .slice(0, max)
    .map((i) => i.key);
}

export function buildFeedback(scores: Scores, issues: Issue[], focus: string[], words: WordResult[], held = false): Feedback {
  const level = levelFor(scores.overall);
  const focused = focus.map((k) => issues.find((i) => i.key === k)).filter((i): i is Issue => !!i);
  const tips = focused.map((i) => ({ title: i.title, body: i.body, words: i.words.map((w) => words[w]?.text).filter(Boolean) }));
  if (held) return { summary: HELD_SUMMARY, praise: '', tips, others: issues.length - focused.length };

  const dims: [string, number | null][] = [
    [DIMENSIONS.accuracy.label, scores.accuracy],
    [DIMENSIONS.fluency.label, scores.fluency],
    [DIMENSIONS.completeness.label, scores.completeness],
    [DIMENSIONS.prosody.label, scores.prosody],
  ];
  const best = dims.filter((d): d is [string, number] => d[1] !== null).sort((a, b) => b[1] - a[1])[0];
  const praise = best && best[1] >= 75 ? `${best[0]} 점수가 가장 좋았어요 (${best[1]}점).` : '';

  const summary =
    focused.length === 0
      ? `${level.description} 먼저 고칠 소리가 보이지 않아요.`
      : `${level.description} 아래 ${focused.length === 1 ? '한 가지' : '두 가지'}만 먼저 고쳐 보세요.`;

  return { summary, praise, tips, others: issues.length - focused.length };
}
