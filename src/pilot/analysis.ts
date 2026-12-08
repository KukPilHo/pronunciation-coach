// Pilot evaluation: how far the engine agrees with teachers' ears.
// Always uses the engine's own result (engine_result), never the score after
// teacher corrections, and the agreement statistics used for automated
// speaking scores (Williamson, Xi & Breyer 2012): quadratic weighted kappa,
// exact/adjacent agreement, standardized mean difference, and the same
// numbers between two teachers as the ceiling. See docs/pilot-protocol.md.
import type { Attempt, PronRating, PronSentence, RatingWordKind, StudentWithAccount } from '../data/types';
import { buildIssues } from '../engine/feedback';
import { levelFor, scoreHeld } from '../engine/levels';
import type { AssessmentResult, Issue, IssueKind, Priority } from '../engine/types';

export interface PilotItem {
  attempt: Attempt;
  /** The engine's own result (teacher corrections not applied). */
  result: AssessmentResult;
  sentence: PronSentence | null;
  student: StudentWithAccount | null;
  ratings: PronRating[];
}

// ───────────── levels
const LEVEL_NUM = { A: 5, B: 4, C: 3, D: 2, E: 1 } as const;
/** Engine level as the teachers' 1–5 scale (A = 5 … E = 1). */
export const engineLevel = (score: number) => LEVEL_NUM[levelFor(score).grade];
/** levels.ts cut points, lowest first: D ≥45, C ≥65, B ≥80, A ≥90. */
export const CURRENT_CUTS = [45, 65, 80, 90];
const levelWithCuts = (score: number, cuts: number[]) => 1 + cuts.filter((c) => score >= c).length;

export const TEACHER_SCALE: { value: number; label: string; hint: string }[] = [
  { value: 5, label: '아주 쉽게 알아들어요', hint: '전혀 애쓰지 않아도 됨' },
  { value: 4, label: '대부분 쉽게 알아들어요', hint: '거의 애쓰지 않아도 됨' },
  { value: 3, label: '조금 집중하면 알아들어요', hint: '몇 군데 귀를 기울여야 함' },
  { value: 2, label: '알아듣기 어려운 곳이 있어요', hint: '여러 단어를 다시 물어볼 수 있음' },
  { value: 1, label: '알아듣기 많이 어려워요', hint: '문장 대부분을 알아듣기 어려움' },
];

// ───────────── engine word flags
/** Issue kinds that point at specific words (pauses and speed do not). */
const WORD_KINDS = new Set<IssueKind>(['word-omission', 'epenthesis', 'nasalization', 'substitution', 'omission', 'final-consonant', 'stress']);

export function engineIssues(r: AssessmentResult): Issue[] {
  return (r.issues ?? buildIssues(r.words, r.pauses, r.rateRatio)).filter((i) => i.kind !== 'teacher');
}

export interface WordFlag {
  /** At least one confident issue (shown to the student as a thing to fix). */
  certain: boolean;
  issues: Issue[];
}

export function wordFlags(r: AssessmentResult): Map<number, WordFlag> {
  const map = new Map<number, WordFlag>();
  for (const issue of engineIssues(r)) {
    if (!WORD_KINDS.has(issue.kind)) continue;
    for (const w of issue.words) {
      const f = map.get(w) ?? { certain: false, issues: [] };
      f.issues.push(issue);
      if (!issue.uncertain) f.certain = true;
      map.set(w, f);
    }
  }
  return map;
}

/** Engine issue kind in the teachers' four words. */
export function ratingKindOf(kind: IssueKind): RatingWordKind | null {
  if (kind === 'word-omission') return 'missing';
  if (kind === 'epenthesis') return 'extra';
  if (kind === 'stress') return 'stress';
  if (kind === 'substitution' || kind === 'omission' || kind === 'final-consonant' || kind === 'nasalization') return 'sound';
  return null;
}

export const RATING_KIND_LABEL: Record<RatingWordKind, string> = {
  sound: '소리 틀림',
  extra: '모음 넣음',
  missing: '빠뜨림',
  stress: '강세',
};

// ───────────── statistics
const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
function variance(x: number[]) {
  if (x.length < 2) return NaN;
  const m = mean(x);
  return x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1);
}
function ranks(x: number[]): number[] {
  const order = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(x.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
function pearson(x: number[], y: number[]): number | null {
  if (x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
export const spearman = (x: number[], y: number[]) => pearson(ranks(x), ranks(y));

/** Quadratic weighted kappa for two 1–5 ratings of the same recordings. */
export function qwk(a: number[], b: number[], k = 5): number | null {
  if (a.length < 2) return null;
  const O = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const ha = new Array<number>(k).fill(0);
  const hb = new Array<number>(k).fill(0);
  for (let i = 0; i < a.length; i++) {
    O[a[i] - 1][b[i] - 1]++;
    ha[a[i] - 1]++;
    hb[b[i] - 1]++;
  }
  let num = 0;
  let den = 0;
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      const w = (i - j) ** 2 / (k - 1) ** 2;
      num += w * O[i][j];
      den += (w * ha[i] * hb[j]) / a.length;
    }
  return den ? 1 - num / den : null;
}

/** Cohen's kappa for two yes/no judgments of the same words. */
export function kappa(a: boolean[], b: boolean[]): number | null {
  if (!a.length) return null;
  const n = a.length;
  let agree = 0;
  let pa = 0;
  let pb = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) agree++;
    if (a[i]) pa++;
    if (b[i]) pb++;
  }
  const po = agree / n;
  const pe = (pa / n) * (pb / n) + (1 - pa / n) * (1 - pb / n);
  return pe === 1 ? null : (po - pe) / (1 - pe);
}

export interface Agreement {
  n: number;
  spearman: number | null;
  qwk: number | null;
  /** Share of recordings with the same level / within one level. */
  exact: number | null;
  adjacent: number | null;
  /** Mean of (first − second) in levels: + means the first is more generous. */
  meanDiff: number | null;
  /** Standardized mean difference (pooled SD). */
  smd: number | null;
}

function agreement(first: number[], second: number[], firstRaw = first): Agreement {
  const n = first.length;
  if (!n) return { n, spearman: null, qwk: null, exact: null, adjacent: null, meanDiff: null, smd: null };
  const diffs = first.map((v, i) => v - second[i]);
  const pooled = Math.sqrt((variance(first) + variance(second)) / 2);
  return {
    n,
    spearman: spearman(firstRaw, second),
    qwk: qwk(first, second),
    exact: diffs.filter((d) => d === 0).length / n,
    adjacent: diffs.filter((d) => Math.abs(d) <= 1).length / n,
    meanDiff: mean(diffs),
    smd: pooled > 0 ? mean(diffs) / pooled : null,
  };
}

// ───────────── report
export interface WordCase {
  item: PilotItem;
  rating: PronRating;
  word_index: number;
  word: string;
  /** Engine issues on this word (confident first). */
  issues: Issue[];
  teacherKind: RatingWordKind | null;
  /** How many teachers' ratings disagreed with the engine on this word. */
  raters: number;
}

export interface GapCase {
  item: PilotItem;
  rating: PronRating;
  engineScore: number;
  engineLevel: number;
  teacher: number;
  raters: number;
}

export interface PilotReport {
  counts: {
    recordings: number;
    students: number;
    ratedRecordings: number;
    ratings: number;
    usableRatings: number;
    byRater: Map<string, number>;
    /** Recordings rated by two or more teachers. */
    doubleRated: number;
    medianSeconds: number | null;
    engineVersions: string[];
  };
  sentence: {
    engine: Agreement;
    human: Agreement | null;
    /** Engine scores grouped by the teacher's level. */
    byTeacher: { level: number; n: number; mean: number | null; min: number | null; max: number | null; scores: number[] }[];
    /** Best cut points for this data (needs 30+ ratings). */
    suggested: { cuts: number[]; qwk: number | null; exact: number | null } | null;
  };
  words: {
    words: number;
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    precision: number | null;
    recall: number | null;
    kappa: number | null;
    byPriority: { priority: Priority; flagged: number; agreed: number }[];
    byIssue: { key: string; title: string; priority: Priority; flagged: number; agreed: number }[];
    /** Words the engine marked "확실하지 않음": how often teachers heard them wrong. */
    uncertain: { n: number; markedWrong: number };
    /** Teacher gave a kind for a word the engine flagged: same kind? */
    kindMatch: { n: number; same: number };
    human: { words: number; kappa: number | null; bothWrong: number; oneWrong: number } | null;
  };
  quality: { n: number; teacherUnusable: number; enginePoor: number; both: number };
  cases: { falseAlarms: WordCase[]; misses: WordCase[]; gaps: GapCase[] };
}

function bestCuts(scores: number[], teacher: number[]) {
  const cand: number[] = [];
  for (let c = 20; c <= 95; c += 5) cand.push(c);
  let best: { cuts: number[]; qwk: number; exact: number } | null = null;
  for (let a = 0; a < cand.length; a++)
    for (let b = a + 1; b < cand.length; b++)
      for (let c = b + 1; c < cand.length; c++)
        for (let d = c + 1; d < cand.length; d++) {
          const cuts = [cand[a], cand[b], cand[c], cand[d]];
          const lv = scores.map((s) => levelWithCuts(s, cuts));
          const q = qwk(lv, teacher) ?? -1;
          const ex = lv.filter((v, i) => v === teacher[i]).length / lv.length;
          if (!best || q > best.qwk + 1e-9 || (Math.abs(q - best.qwk) < 1e-9 && ex > best.exact)) best = { cuts, qwk: q, exact: ex };
        }
  return best;
}

export function analyzePilot(items: PilotItem[]): PilotReport {
  const byRater = new Map<string, number>();
  const seconds: number[] = [];
  let ratingsCount = 0;
  for (const it of items)
    for (const r of it.ratings) {
      ratingsCount++;
      byRater.set(r.rater_id, (byRater.get(r.rater_id) ?? 0) + 1);
      if (r.seconds) seconds.push(r.seconds);
    }
  seconds.sort((a, b) => a - b);

  // ── sentence level: every usable rating is one (engine, teacher) pair.
  // Recordings where the engine held its score (poor audio) have no engine level.
  const eScore: number[] = [];
  const eLevel: number[] = [];
  const tLevel: number[] = [];
  const pairs: { item: PilotItem; rating: PronRating }[] = [];
  for (const it of items)
    for (const r of it.ratings) {
      if (scoreHeld(it.result)) continue;
      if (r.unusable || r.intelligibility === null) continue;
      eScore.push(it.result.scores.overall);
      eLevel.push(engineLevel(it.result.scores.overall));
      tLevel.push(r.intelligibility);
      pairs.push({ item: it, rating: r });
    }
  // Two teachers on the same recording (first two usable ratings).
  const h1: number[] = [];
  const h2: number[] = [];
  const humanPairs: [PronRating, PronRating, PilotItem][] = [];
  for (const it of items) {
    const usable = it.ratings.filter((r) => !r.unusable && r.intelligibility !== null).sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (usable.length >= 2) {
      h1.push(usable[0].intelligibility!);
      h2.push(usable[1].intelligibility!);
      humanPairs.push([usable[0], usable[1], it]);
    }
  }
  const byTeacher = [5, 4, 3, 2, 1].map((level) => {
    const scores = eScore.filter((_, i) => tLevel[i] === level).sort((a, b) => a - b);
    return {
      level,
      n: scores.length,
      mean: scores.length ? Math.round(mean(scores)) : null,
      min: scores[0] ?? null,
      max: scores[scores.length - 1] ?? null,
      scores,
    };
  });
  const best = eScore.length >= 30 ? bestCuts(eScore, tLevel) : null;

  // ── word level
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  const flagsAll: boolean[] = [];
  const marksAll: boolean[] = [];
  const pri = new Map<Priority, { flagged: number; agreed: number }>();
  const iss = new Map<string, { key: string; title: string; priority: Priority; flagged: number; agreed: number }>();
  const uncertain = { n: 0, markedWrong: 0 };
  const kindMatch = { n: 0, same: 0 };
  // One case per recording and word, however many teachers rated it.
  const falseAlarms = new Map<string, WordCase>();
  const misses = new Map<string, WordCase>();
  const addCase = (into: Map<string, WordCase>, c: WordCase) => {
    const key = `${c.item.attempt.log_id}:${c.word_index}`;
    const cur = into.get(key);
    if (cur) cur.raters++;
    else into.set(key, c);
  };
  for (const { item, rating } of pairs) {
    const flags = wordFlags(item.result);
    const marks = new Map(rating.word_marks.map((m) => [m.word_index, m.kind]));
    item.result.words.forEach((w, wi) => {
      const f = flags.get(wi);
      const certain = !!f?.certain;
      const marked = marks.has(wi);
      flagsAll.push(certain);
      marksAll.push(marked);
      if (certain && marked) tp++;
      else if (certain) fp++;
      else if (marked) fn++;
      else tn++;
      const sure = f?.issues.filter((i) => !i.uncertain) ?? [];
      const issues = f ? [...sure, ...f.issues.filter((i) => i.uncertain)] : [];
      if (certain) {
        const top = Math.min(...sure.map((i) => i.priority)) as Priority;
        const p = pri.get(top) ?? { flagged: 0, agreed: 0 };
        p.flagged++;
        if (marked) p.agreed++;
        pri.set(top, p);
        // Grouped by what the student sees (e.g. every "받침이 콧소리로" variant together).
        for (const i of new Map(sure.map((x) => [`${x.priority}:${x.title}`, x])).values()) {
          const key = `${i.priority}:${i.title}`;
          const e = iss.get(key) ?? { key, title: i.title, priority: i.priority, flagged: 0, agreed: 0 };
          e.flagged++;
          if (marked) e.agreed++;
          iss.set(key, e);
        }
        const tk = marks.get(wi);
        if (marked && tk) {
          kindMatch.n++;
          if (sure.some((i) => ratingKindOf(i.kind) === tk)) kindMatch.same++;
        }
        if (!marked) addCase(falseAlarms, { item, rating, word_index: wi, word: w.text, issues, teacherKind: null, raters: 1 });
      } else {
        if (f) {
          uncertain.n++;
          if (marked) uncertain.markedWrong++;
        }
        if (marked) addCase(misses, { item, rating, word_index: wi, word: w.text, issues, teacherKind: marks.get(wi) ?? null, raters: 1 });
      }
    });
  }
  // Teacher vs teacher on words.
  let human: PilotReport['words']['human'] = null;
  if (humanPairs.length) {
    const a: boolean[] = [];
    const b: boolean[] = [];
    let bothWrong = 0;
    let oneWrong = 0;
    for (const [r1, r2, it] of humanPairs) {
      const m1 = new Set(r1.word_marks.map((m) => m.word_index));
      const m2 = new Set(r2.word_marks.map((m) => m.word_index));
      it.result.words.forEach((_, wi) => {
        a.push(m1.has(wi));
        b.push(m2.has(wi));
        if (m1.has(wi) && m2.has(wi)) bothWrong++;
        else if (m1.has(wi) || m2.has(wi)) oneWrong++;
      });
    }
    human = { words: a.length, kappa: kappa(a, b), bothWrong, oneWrong };
  }

  // ── recording quality
  const quality = { n: 0, teacherUnusable: 0, enginePoor: 0, both: 0 };
  for (const it of items)
    for (const r of it.ratings) {
      quality.n++;
      const poor = it.result.quality?.level === 'poor';
      if (r.unusable) quality.teacherUnusable++;
      if (poor) quality.enginePoor++;
      if (poor && r.unusable) quality.both++;
    }

  const gapByLog = new Map<string, GapCase>();
  for (const { item, rating } of pairs) {
    const g: GapCase = {
      item,
      rating,
      engineScore: item.result.scores.overall,
      engineLevel: engineLevel(item.result.scores.overall),
      teacher: rating.intelligibility!,
      raters: 1,
    };
    if (Math.abs(g.engineLevel - g.teacher) < 2) continue;
    const cur = gapByLog.get(item.attempt.log_id);
    if (!cur) gapByLog.set(item.attempt.log_id, g);
    else if (Math.abs(g.engineLevel - g.teacher) > Math.abs(cur.engineLevel - cur.teacher)) gapByLog.set(item.attempt.log_id, { ...g, raters: cur.raters + 1 });
    else cur.raters++;
  }
  const gaps = [...gapByLog.values()].sort((x, y) => Math.abs(y.engineLevel - y.teacher) - Math.abs(x.engineLevel - x.teacher));

  const prioOf = (c: WordCase) => Math.min(9, ...c.issues.filter((i) => !i.uncertain).map((i) => i.priority));
  return {
    counts: {
      recordings: items.length,
      students: new Set(items.map((i) => i.attempt.student_id)).size,
      ratedRecordings: items.filter((i) => i.ratings.length).length,
      ratings: ratingsCount,
      usableRatings: pairs.length,
      byRater,
      doubleRated: items.filter((i) => new Set(i.ratings.map((r) => r.rater_id)).size >= 2).length,
      medianSeconds: seconds.length ? seconds[Math.floor(seconds.length / 2)] : null,
      engineVersions: [...new Set(items.filter((i) => i.ratings.length).map((i) => i.result.engineVersion))],
    },
    sentence: {
      engine: agreement(eLevel, tLevel, eScore),
      human: h1.length ? agreement(h1, h2) : null,
      byTeacher,
      suggested: best ? { cuts: best.cuts, qwk: best.qwk, exact: best.exact } : null,
    },
    words: {
      words: tp + fp + fn + tn,
      tp,
      fp,
      fn,
      tn,
      precision: tp + fp ? tp / (tp + fp) : null,
      recall: tp + fn ? tp / (tp + fn) : null,
      kappa: kappa(flagsAll, marksAll),
      byPriority: ([1, 2, 3] as Priority[]).map((p) => ({ priority: p, ...(pri.get(p) ?? { flagged: 0, agreed: 0 }) })),
      byIssue: [...iss.values()].sort((a, b) => a.priority - b.priority || b.flagged - a.flagged),
      uncertain,
      kindMatch,
      human,
    },
    quality,
    cases: {
      falseAlarms: [...falseAlarms.values()].sort((a, b) => prioOf(a) - prioOf(b) || b.raters - a.raters),
      misses: [...misses.values()].sort((a, b) => b.raters - a.raters),
      gaps,
    },
  };
}
