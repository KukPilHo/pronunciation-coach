import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Flag,
  HelpCircle,
  Mic,
  RotateCcw,
  X,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gauge,
  Lightbulb,
  Sparkles,
  ThumbsUp,
  Volume2,
} from 'lucide-react';
import { issueForWord } from '../engine/feedback';
import { DIMENSIONS, DISCLAIMER, HELD_LABEL, levelFor, scoreHeld } from '../engine/levels';
import { readable } from '../engine/phonemes';
import type { AssessmentResult, Issue, ReferenceProfile, WordResult } from '../engine/types';
import { PriorityBadge } from './Priority';
import { playBlobSegment, playStandaloneWord, speakWord, stopActiveSegment, wordClipBounds } from '../lib/waveform';
import { cx, ScoreRing, scoreTone } from './ui';
import { WaveformCompare } from './WaveformCompare';

export const WORD_RE = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;

function fixKoreanParticle(text: string): string {
  return text.replace(/([가-힣])이\(가\)/g, (_, ch: string) => {
    const code = ch.charCodeAt(0);
    const hasBatchim = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
    return `${ch}${hasBatchim ? '이' : '가'}`;
  });
}

const LEVEL_STYLE = {
  good: { badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', accent: 'from-emerald-50/60 via-white to-white' },
  mid: { badge: 'bg-amber-50 text-amber-800 border-amber-200', accent: 'from-amber-50/50 via-white to-white' },
  low: { badge: 'bg-rose-50 text-rose-700 border-rose-200', accent: 'from-rose-50/50 via-white to-white' },
};

function gradeInfo(score: number) {
  const level = levelFor(score);
  return { grade: level.grade, label: level.label, ...LEVEL_STYLE[level.tone] };
}

function wordClass(w: WordResult, selected: boolean) {
  if (w.teacher === 'correct') return cx('bg-emerald-50 text-emerald-700', selected && 'ring-2 ring-indigo-400');
  if (w.uncertain) return cx('bg-white text-amber-700 border border-dashed border-amber-400', selected && 'ring-2 ring-indigo-400');
  if (w.errorType === 'omission') {
    return cx('bg-slate-100 text-slate-400 line-through decoration-slate-400', selected && 'ring-2 ring-slate-400');
  }
  const tone = scoreTone(w.errorType === 'mispronunciation' ? Math.min(w.score, 79) : w.score);
  return cx(tone.bg, tone.text, selected && 'ring-2 ring-indigo-400');
}

function isFocusWord(w: WordResult): boolean {
  return w.errorType !== 'none' || w.score < 80 || !!(w.stress && !w.stress.ok);
}

function wordIpa(w: WordResult): string {
  return w.phonemes.map((p) => p.ipa).join('');
}

/**
 * Play crisp standalone Kokoro native audio for `wordText` when available;
 * for words outside the pre-generated dictionary, fall back to a natural
 * 3-word context window from `nativeBlob` (at 0.85x) or device speech.
 */
function playNativeWord(
  index: number,
  wordText: string,
  nativeBlob?: Blob | null,
  reference?: ReferenceProfile | null,
) {
  void (async () => {
    if (await playStandaloneWord(wordText)) return;
    if (nativeBlob && reference?.words?.length) {
      const startIdx = Math.max(0, index - 1);
      const endIdx = Math.min(reference.words.length - 1, index + 1);
      const firstBounds = wordClipBounds(reference.words, startIdx, reference.durationSec);
      const lastBounds = wordClipBounds(reference.words, endIdx, reference.durationSec);
      if (firstBounds && lastBounds && lastBounds[1] > firstBounds[0]) {
        playBlobSegment(nativeBlob, firstBounds[0], lastBounds[1], undefined, { rate: 0.85 });
        return;
      }
    }
    speakWord(wordText, 0.85);
  })();
}

/** Play word `index` sliced directly from the student's recording. */
function playStudentWord(index: number, result: AssessmentResult, studentBlob?: Blob | null) {
  const w = result.words[index];
  const bounds = wordClipBounds(result.words, index, result.durationSec);
  if (studentBlob && w && w.errorType !== 'omission' && bounds) {
    playBlobSegment(studentBlob, bounds[0], bounds[1]);
  }
}

/** Visual syllable stress dots (e.g. ● ○ for 1st syllable stressed). */
function StressPattern({
  syllables,
  active,
  tone,
}: {
  syllables: number;
  active: number;
  tone: 'target' | 'ok' | 'miss';
}) {
  const count = Math.max(2, Math.min(6, syllables));
  const activeColor = tone === 'target' ? 'bg-indigo-600' : tone === 'ok' ? 'bg-emerald-600' : 'bg-rose-500';
  return (
    <span className="inline-flex items-center gap-1" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className={cx('rounded-full transition-all', i === active ? cx('w-2.5 h-2.5', activeColor) : 'w-1.5 h-1.5 bg-slate-300')}
        />
      ))}
    </span>
  );
}

/** The sentence with each word coloured by its score; click a word for sound-level detail. */
export function ScoredSentence({
  text,
  result,
  size = 'lg',
  nativeBlob,
  studentBlob,
  reference,
  onJudge,
  onDispute,
  disputedWords = [],
}: {
  text: string;
  result: AssessmentResult | null;
  size?: 'lg' | 'md';
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
  /** Teacher: correct the engine's judgment of a word (null = undo). */
  onJudge?: (wordIndex: number, verdict: 'correct' | 'incorrect' | null) => void;
  /** Student: "this judgment looks wrong". */
  onDispute?: (wordIndex: number) => void;
  disputedWords?: number[];
}) {
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => setSelected(null), [result]);

  const matches = [...text.matchAll(WORD_RE)];
  const aligned = !!result && result.words.length === matches.length;
  const textSize = size === 'lg' ? 'text-xl sm:text-2xl leading-relaxed' : 'text-base leading-relaxed';

  if (!result) return <p className={cx(textSize, 'font-semibold text-slate-800')}>{text}</p>;

  const parts: React.ReactNode[] = [];
  if (aligned) {
    let cursor = 0;
    matches.forEach((m, i) => {
      const start = m.index ?? 0;
      if (start > cursor) parts.push(<span key={`t${i}`}>{text.slice(cursor, start)}</span>);
      const w = result.words[i];
      parts.push(
        <button
          key={i}
          type="button"
          onClick={() => setSelected(selected === i ? null : i)}
          className={cx('rounded-md px-1 -mx-0.5 font-semibold transition-shadow', wordClass(w, selected === i))}
          title={`${w.score}점 · /${wordIpa(w)}/`}
        >
          {m[0]}
          {w.stress && !w.stress.ok && !w.teacher && <sup className="ml-0.5 text-[10px] font-bold text-violet-600">강세</sup>}
          {w.uncertain && !w.teacher && <sup className="ml-0.5 text-[10px] font-bold text-amber-600">?</sup>}
          {w.teacher === 'correct' && <sup className="ml-0.5 text-[10px] font-bold text-emerald-600">✓선생님</sup>}
          {w.teacher === 'incorrect' && <sup className="ml-0.5 text-[10px] font-bold text-rose-600">선생님</sup>}
          {disputedWords.includes(i) && <sup className="ml-0.5 text-[10px] font-bold text-sky-600">확인 요청</sup>}
        </button>,
      );
      cursor = start + m[0].length;
    });
    if (cursor < text.length) parts.push(<span key="tail">{text.slice(cursor)}</span>);
  } else {
    result.words.forEach((w, i) =>
      parts.push(
        <button key={i} type="button" onClick={() => setSelected(selected === i ? null : i)} className={cx('rounded-md px-1 mr-1 font-semibold', wordClass(w, selected === i))}>
          {w.text}
        </button>,
      ),
    );
  }
  const sel = selected !== null ? result.words[selected] : null;

  return (
    <div>
      <p className={cx(textSize, 'text-slate-800')}>{parts}</p>
      {sel && selected !== null ? (
        <WordDetail
          word={sel}
          wordIndex={selected}
          result={result}
          nativeBlob={nativeBlob}
          studentBlob={studentBlob}
          reference={reference}
          onJudge={onJudge}
          onDispute={onDispute}
          disputed={disputedWords.includes(selected)}
        />
      ) : (
        <p className="mt-2 text-xs text-slate-400">
          단어를 누르면 소리별 점수를 볼 수 있어요.
          {onJudge && ' 판정이 틀렸으면 단어를 눌러 고칠 수 있어요.'}
          {result.words.some((w) => w.uncertain) && ' 점선 단어는 확실하지 않아 점수에 넣지 않았어요.'}
        </p>
      )}
    </div>
  );
}

function WordDetail({
  word,
  wordIndex,
  result,
  nativeBlob,
  studentBlob,
  reference,
  onJudge,
  onDispute,
  disputed,
}: {
  word: WordResult;
  wordIndex: number;
  result: AssessmentResult;
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
  onJudge?: (wordIndex: number, verdict: 'correct' | 'incorrect' | null) => void;
  onDispute?: (wordIndex: number) => void;
  disputed?: boolean;
}) {
  const issue = (result.issues ?? []).find((i) => i.words.includes(wordIndex) && i.kind !== 'pause');
  const canPlayMine = !!studentBlob && word.errorType !== 'omission' && word.end > word.start;

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-extrabold text-slate-900 text-base">{word.text}</span>
          <span className="font-mono text-xs text-indigo-700 bg-indigo-50 border border-indigo-200/80 rounded-md px-2 py-0.5">/{wordIpa(word)}/</span>
          <span className={cx('text-xs font-bold px-2 py-0.5 rounded-full border', scoreTone(word.score).bg, scoreTone(word.score).text, scoreTone(word.score).border)}>
            {word.score}점
          </span>
          {word.errorType === 'omission' && <span className="text-xs font-semibold text-slate-500">들리지 않았어요</span>}
          {word.uncertain && !word.teacher && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
              <HelpCircle className="w-3 h-3" /> 확실하지 않음 · 점수 제외
            </span>
          )}
          {word.teacher && (
            <span className={cx('text-xs font-semibold rounded-full px-2 py-0.5 border', word.teacher === 'correct' ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-rose-700 bg-rose-50 border-rose-200')}>
              선생님 판정: {word.teacher === 'correct' ? '맞게 읽음' : '다시 연습'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => playNativeWord(wordIndex, word.text, nativeBlob, reference)}
            className="inline-flex items-center gap-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 px-2.5 py-1 text-xs font-semibold transition-colors"
          >
            <Volume2 className="w-3.5 h-3.5" /> 모범 발음
          </button>
          {canPlayMine && (
            <button
              type="button"
              onClick={() => playStudentWord(wordIndex, result, studentBlob)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 text-white hover:bg-slate-900 px-2.5 py-1 text-xs font-semibold transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" /> 내 발음
            </button>
          )}
        </div>
      </div>

      {word.stress && (
        <div className="flex flex-wrap items-center gap-3 text-xs bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
          <span className="font-semibold text-slate-500">강세 패턴</span>
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            모범 <StressPattern syllables={word.stress.syllables} active={word.stress.expected} tone="target" />
            <span className="text-slate-400">({word.stress.expected + 1}음절)</span>
          </span>
          <span className="text-slate-300">vs</span>
          <span className={cx('inline-flex items-center gap-1.5 font-semibold', word.stress.ok ? 'text-emerald-700' : 'text-rose-700')}>
            내 발음 <StressPattern syllables={word.stress.syllables} active={word.stress.observed} tone={word.stress.ok ? 'ok' : 'miss'} />
            <span>({word.stress.observed + 1}음절)</span>
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {word.phonemes.map((p, i) => {
          const tone = scoreTone(p.score);
          return (
            <div key={i} className={cx('rounded-lg border px-2.5 py-1.5 text-center min-w-[48px] bg-white', tone.border)}>
              <div className={cx('text-sm font-bold font-mono leading-tight', tone.text)}>{p.ipa}</div>
              <div className="text-[10px] text-slate-400">{readable(p.ipa)}</div>
              <div className="mt-1 h-1 rounded-full bg-slate-100 overflow-hidden">
                <div className={cx('h-full rounded-full', tone.fill)} style={{ width: `${p.score}%` }} />
              </div>
              <div className={cx('text-[10px] font-bold mt-0.5 tabular-nums', tone.text)}>{p.score}</div>
              {p.issue === 'substitution' && p.heard && <div className="text-[10px] font-bold text-rose-600">→ {p.heard}</div>}
              {p.issue === 'omission' && <div className="text-[10px] font-bold text-slate-500">빠짐</div>}
              {p.inserted && <div className="text-[10px] font-bold text-rose-600">+모음</div>}
              {p.uncertain && <div className="text-[10px] font-bold text-amber-600">?</div>}
            </div>
          );
        })}
      </div>

      {issue && !word.teacher && (
        <div className="text-xs sm:text-sm text-slate-700 bg-indigo-50/60 border border-indigo-100 rounded-lg px-3 py-2 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-indigo-800">{issue.title}</span>
            <PriorityBadge priority={issue.priority} />
            {issue.uncertain && <span className="text-[11px] font-semibold text-amber-700">확실하지 않음</span>}
          </div>
          <p>{issue.body}</p>
        </div>
      )}

      {onJudge && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200">
          <span className="text-xs font-semibold text-slate-500 mr-1">선생님 판정</span>
          <button
            type="button"
            onClick={() => onJudge(wordIndex, word.teacher === 'correct' ? null : 'correct')}
            className={cx('inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold', word.teacher === 'correct' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50')}
          >
            <Check className="w-3.5 h-3.5" /> 맞게 읽음
          </button>
          <button
            type="button"
            onClick={() => onJudge(wordIndex, word.teacher === 'incorrect' ? null : 'incorrect')}
            className={cx('inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold', word.teacher === 'incorrect' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50')}
          >
            <X className="w-3.5 h-3.5" /> 다시 연습
          </button>
          {word.teacher && <span className="text-[11px] text-slate-400">한 번 더 누르면 취소돼요. 점수가 다시 계산돼요.</span>}
        </div>
      )}
      {onDispute && !word.teacher && (
        <div className="pt-1 border-t border-slate-200">
          {disputed ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
              <Flag className="w-3.5 h-3.5" /> 선생님께 확인을 요청했어요
            </span>
          ) : (
            <button type="button" onClick={() => onDispute(wordIndex)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
              <Flag className="w-3.5 h-3.5" /> 이 판정이 이상해요 (선생님께 확인 요청)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Speaking rate comparison bar (student vs native target band 85%–115%). */
function PaceGauge({
  rateRatio,
  speechRate,
  durationSec,
  referenceDuration,
}: {
  rateRatio: number;
  speechRate: number;
  durationSec: number;
  referenceDuration?: number | null;
}) {
  const pct = Math.round(rateRatio * 100);
  // Display scale: 30% .. 160%
  const clamped = Math.max(30, Math.min(160, pct));
  const markerLeft = ((clamped - 30) / 130) * 100;
  const targetLeft = ((85 - 30) / 130) * 100;
  const targetWidth = ((115 - 85) / 130) * 100;

  const status =
    pct < 75
      ? { label: '원어민보다 느림', tone: 'text-amber-700 bg-amber-50 border-amber-200' }
      : pct <= 118
        ? { label: '적정 속도', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' }
        : { label: '다소 빠름', tone: 'text-sky-700 bg-sky-50 border-sky-200' };

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Gauge className="w-3.5 h-3.5 text-indigo-600" />
          말하기 속도 분석
          <span className={cx('ml-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border', status.tone)}>
            원어민의 {pct}% · {status.label}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums">
          <span>초당 {speechRate.toFixed(1)}음절</span>
          <span>
            내 발화 {durationSec.toFixed(1)}초{referenceDuration ? ` / 원어민 ${referenceDuration.toFixed(1)}초` : ''}
          </span>
        </div>
      </div>

      <div className="relative h-2.5 rounded-full bg-slate-200/80 overflow-visible">
        {/* Optimal native speed zone (85%–115%) */}
        <div
          className="absolute top-0 bottom-0 rounded-full bg-emerald-200/90 border border-emerald-300"
          style={{ left: `${targetLeft}%`, width: `${targetWidth}%` }}
          title="원어민 권장 속도 구간 (85%~115%)"
        />
        {/* Student pace marker */}
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-indigo-600 ring-2 ring-white shadow-sm"
          style={{ left: `${markerLeft}%` }}
        />
      </div>
      <div className="flex justify-between text-[10px] text-slate-400 mt-1.5 tabular-nums">
        <span>느림 (30%)</span>
        <span className="text-emerald-700 font-semibold">원어민 적정 구간 (85–115%)</span>
        <span>빠름 (160%)</span>
      </div>
    </div>
  );
}

/** Ringle-inspired diagnostic score summary with 4-axis metric cards & pace analysis. */
export function ScoreSummary({
  result,
  compact,
  referenceDuration,
}: {
  result: AssessmentResult;
  compact?: boolean;
  referenceDuration?: number | null;
}) {
  const held = scoreHeld(result);
  const s = held ? { overall: null, accuracy: null, fluency: null, completeness: null, prosody: null } : result.scores;
  const g = held
    ? { grade: HELD_LABEL, label: '다시 녹음해 주세요', badge: 'bg-slate-100 text-slate-700 border-slate-300', accent: 'from-slate-50 via-white to-white' }
    : gradeInfo(result.scores.overall);
  const totalWords = result.words.length;
  const goodWords = result.words.filter((w) => w.errorType === 'none' && w.score >= 80).length;
  const omittedCount = result.words.filter((w) => w.errorType === 'omission').length;
  const spokenWords = totalWords - omittedCount;
  const hesitationCount = result.pauses.filter((p) => !p.expected).length;
  const stressMissCount = result.words.filter((w) => w.stress && !w.stress.ok).length;

  const metrics = [
    {
      label: DIMENSIONS.accuracy.label,
      en: DIMENSIONS.accuracy.en,
      value: s.accuracy,
      caption: totalWords ? `${goodWords}/${totalWords} 단어 또렷함` : '소리 정확도',
    },
    {
      label: DIMENSIONS.fluency.label,
      en: DIMENSIONS.fluency.en,
      value: s.fluency,
      caption: hesitationCount === 0 ? '끊김 없이 자연스러움' : `중간 멈춤 ${hesitationCount}회`,
    },
    {
      label: DIMENSIONS.completeness.label,
      en: DIMENSIONS.completeness.en,
      value: s.completeness,
      caption: omittedCount === 0 ? `${spokenWords}/${totalWords} 단어 모두 발화` : `빠뜨린 단어 ${omittedCount}개`,
    },
    {
      label: DIMENSIONS.prosody.label,
      en: DIMENSIONS.prosody.en,
      note: DIMENSIONS.prosody.note,
      value: s.prosody,
      caption: stressMissCount === 0 ? '강세·리듬 안정적' : `강세 주의 ${stressMissCount}단어`,
    },
  ];

  const praiseText = fixKoreanParticle(result.feedback.praise);

  return (
    <div className="space-y-4">
      <QualityNotice result={result} />
      {/* Executive Diagnostic Header */}
      <div className={cx('rounded-2xl border border-slate-200/90 bg-gradient-to-r p-4', g.accent)}>
        <div className={cx('flex gap-4', compact ? 'items-center' : 'flex-col sm:flex-row sm:items-center')}>
          <div className="flex items-center gap-4">
            <ScoreRing score={s.overall} size={compact ? 74 : 96} label={DIMENSIONS.overall.label} />
            <div className="sm:hidden">
              <span className={cx('inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border', g.badge)}>
                {held ? <Mic className="w-3.5 h-3.5" /> : <Award className="w-3.5 h-3.5" />} {g.grade} · {g.label}
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="hidden sm:flex flex-wrap items-center gap-2">
              <span className={cx('inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border', g.badge)}>
                {held ? <Mic className="w-3.5 h-3.5" /> : <Award className="w-3.5 h-3.5" />} {g.grade} · {g.label}
              </span>
            </div>
            <p className="text-sm sm:text-base font-bold text-slate-900 leading-snug">{result.feedback.summary}</p>
            <p className="text-[11px] text-slate-400">{DISCLAIMER}</p>
            {praiseText && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50/90 border border-emerald-200/70 rounded-lg px-2.5 py-1">
                <ThumbsUp className="w-3.5 h-3.5 shrink-0" /> {praiseText}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 4-Axis Diagnostic Grid (hidden while the score is held: its numbers would not be trustworthy) */}
      {!held && (
      <div className={cx('grid gap-2.5', compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2')}>
        {metrics.map((m) => {
          const tone = scoreTone(m.value);
          return (
            <div key={m.label} className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-baseline justify-between gap-1 mb-1.5">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-800">{m.label}</span>
                  {!compact && <span className="ml-1.5 text-[10px] font-medium text-slate-400">{m.en}</span>}
                  {m.note && <span className="ml-1 text-[10px] font-semibold text-slate-400 bg-slate-100 rounded px-1 py-0.2">{m.note}</span>}
                </div>
                <span className={cx('text-base font-extrabold tabular-nums', tone.text)}>{m.value ?? '–'}</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div className={cx('h-full rounded-full transition-all', tone.fill)} style={{ width: `${m.value ?? 0}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 truncate">{m.caption}</p>
            </div>
          );
        })}
      </div>
      )}

      {/* Pace & Duration Gauge */}
      {!compact && !held && result.rateRatio !== null && (
        <PaceGauge
          rateRatio={result.rateRatio}
          speechRate={result.speechRate}
          durationSec={result.durationSec}
          referenceDuration={referenceDuration}
        />
      )}
    </div>
  );
}

/** Speak & ELSA-inspired Model Pronunciation & Focus Word Breakdown. */
function ModelPronunciationSection({
  result,
  nativeBlob,
  studentBlob,
  reference,
  activeWordIndex,
  onSelectWord,
}: {
  result: AssessmentResult;
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
  activeWordIndex: number | null;
  onSelectWord: (idx: number) => void;
}) {
  const [showAll, setShowAll] = useState(false);

  const focusWords = useMemo(
    () => result.words.map((w, idx) => ({ w, idx })).filter(({ w }) => isFocusWord(w)),
    [result.words],
  );

  const displayed = showAll ? result.words.map((w, idx) => ({ w, idx })) : focusWords;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center">
            <BookOpen className="w-4 h-4" />
          </span>
          <div>
            <h4 className="text-sm font-bold text-slate-900">모범 발음 & 단어별 음소 분석</h4>
            <p className="text-[11px] text-slate-500">사전 모범 발음 기호(IPA)와 내 실제 발음을 음소·강세 단위로 비교합니다.</p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className={cx('px-2.5 py-1 rounded-md transition-colors', !showAll ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800')}
          >
            집중 교정 ({focusWords.length})
          </button>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className={cx('px-2.5 py-1 rounded-md transition-colors', showAll ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800')}
          >
            전체 단어 ({result.words.length})
          </button>
        </div>
      </div>

      {/* Full Sentence Model IPA Transcription Strip */}
      <div className="rounded-xl bg-slate-900 text-slate-100 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">Model IPA · 문장 모범 발음 기호</span>
          <span className="text-[10px] text-slate-400">US English</span>
        </div>
        <p className="font-mono text-xs sm:text-sm leading-relaxed text-slate-100 break-words">
          /{' '}
          {result.words.map((w, i) => {
            const bad = isFocusWord(w);
            return (
              <button
                key={i}
                type="button"
                onClick={() => {
                  onSelectWord(i);
                  playNativeWord(i, w.text, nativeBlob, reference);
                }}
                className={cx(
                  'inline rounded px-1 py-0.5 mr-1 transition-colors hover:bg-white/15',
                  bad ? 'text-amber-300 underline decoration-amber-400/60 underline-offset-4' : 'text-slate-200',
                  activeWordIndex === i && 'bg-indigo-500/40 text-white',
                )}
                title={`${w.text} 모범 발음 듣기`}
              >
                {wordIpa(w)}
              </button>
            );
          })}
          /
        </p>
      </div>

      {/* Word Cards */}
      {displayed.length === 0 ? (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 px-3.5 py-3 flex items-center gap-2 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span className="font-semibold">모든 단어를 안정적으로 발음했어요! 오른쪽 &lsquo;전체 단어&rsquo;를 눌러 세부 음소를 볼 수 있습니다.</span>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {displayed.map(({ w, idx }) => {
            const displayScore = w.errorType === 'mispronunciation' ? Math.min(w.score, 79) : w.score;
            const tone = scoreTone(displayScore);
            const wordIssue = (result.issues ?? []).find((i) => i.words.includes(idx) && i.kind !== 'pause');
            const own = wordIssue && !w.teacher ? issueForWord(wordIssue, result.words, idx) : null;
            const tip = own ? { label: own.title, body: own.body } : null;
            const canPlayMine = !!studentBlob && w.errorType !== 'omission' && w.end > w.start;

            return (
              <div
                key={idx}
                onClick={() => onSelectWord(idx)}
                className={cx(
                  'rounded-xl border p-3.5 transition-all cursor-pointer space-y-2.5 bg-slate-50/50',
                  activeWordIndex === idx ? 'border-indigo-400 ring-2 ring-indigo-100 bg-white' : 'border-slate-200/90 hover:border-slate-300 bg-white',
                )}
              >
                {/* Word header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-extrabold text-slate-900">{w.text}</span>
                      <span className={cx('text-xs font-bold px-2 py-0.5 rounded-full border tabular-nums', tone.bg, tone.text, tone.border)}>
                        {w.errorType === 'omission' ? '미발화' : `${w.score}점`}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-indigo-700 mt-0.5">
                      모범 /{wordIpa(w)}/ <span className="font-sans text-slate-400">({w.phonemes.map((p) => readable(p.ipa)).join('·')})</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectWord(idx);
                        playNativeWord(idx, w.text, nativeBlob, reference);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-2 py-1 text-[11px] font-bold transition-colors"
                      title="원어민 음원에서 이 단어만 잘라 듣기"
                    >
                      <Volume2 className="w-3 h-3" /> 모범
                    </button>
                    {canPlayMine && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectWord(idx);
                          playStudentWord(idx, result, studentBlob);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 text-white hover:bg-slate-900 px-2 py-1 text-[11px] font-bold transition-colors"
                        title="내 녹음에서 이 단어 구간만 듣기"
                      >
                        <Volume2 className="w-3 h-3" /> 내 소리
                      </button>
                    )}
                  </div>
                </div>

                {/* Phoneme breakdown strip */}
                <div className="flex flex-wrap gap-1.5">
                  {w.phonemes.map((p, pi) => {
                    const pt = scoreTone(p.score);
                    const hasIssue = !!p.issue;
                    return (
                      <div
                        key={pi}
                        className={cx(
                          'rounded-lg border px-2 py-1 text-center min-w-[40px]',
                          hasIssue ? cx(pt.bg, pt.border) : p.inserted ? 'bg-rose-50/60 border-rose-200' : 'bg-slate-50 border-slate-200/80',
                        )}
                      >
                        <div className={cx('text-xs font-bold font-mono leading-tight', pt.text)}>{p.ipa}</div>
                        <div className="text-[10px] text-slate-400 leading-tight">{readable(p.ipa)}</div>
                        <div className={cx('text-[10px] font-bold tabular-nums mt-0.5', pt.text)}>{p.score}</div>
                        {p.issue === 'substitution' && p.heard && <div className="text-[10px] font-bold text-rose-600 leading-tight">→{p.heard}</div>}
                        {p.issue === 'omission' && <div className="text-[10px] font-bold text-slate-500 leading-tight">빠짐</div>}
                        {p.inserted && (
                          <div className="text-[10px] font-bold text-rose-600 leading-tight" title="이 자음 뒤에 모음이 붙었어요">
                            +{['tʃ', 'dʒ', 'ʃ', 'ʒ'].includes(p.ipa) ? '이' : '으'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Stress pattern comparison if multi-syllable */}
                {w.stress && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] bg-slate-50 border border-slate-200/70 rounded-lg px-2.5 py-1.5">
                    <span className="font-bold text-slate-500">강세</span>
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      모범 <StressPattern syllables={w.stress.syllables} active={w.stress.expected} tone="target" />
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className={cx('inline-flex items-center gap-1 font-semibold', w.stress.ok ? 'text-emerald-700' : 'text-rose-700')}>
                      내 발음 <StressPattern syllables={w.stress.syllables} active={w.stress.observed} tone={w.stress.ok ? 'ok' : 'miss'} />
                      {!w.stress.ok && <span>({w.stress.expected + 1}음절 강하게)</span>}
                    </span>
                  </div>
                )}

                {/* Specific articulatory tip */}
                {tip && (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <span className="font-bold text-slate-800">{tip.label}:</span> {tip.body}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Poor recording / low score: ask for another take before anything else. */
export function QualityNotice({ result }: { result: AssessmentResult }) {
  const q = result.quality;
  if (!result.retry && !(q && q.level === 'fair')) return null;
  const poor = !!result.retry;
  return (
    <div className={cx('flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm', poor ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800')}>
      {q && q.level !== 'good' ? <Mic className="w-4 h-4 shrink-0 mt-0.5" /> : <RotateCcw className="w-4 h-4 shrink-0 mt-0.5" />}
      <div>
        <p className="font-semibold">{result.retry ?? q?.warnings[0]}</p>
        {poor && q && q.level !== 'good' && <p className="text-xs mt-0.5">녹음 상태가 좋지 않을 때는 모든 지적을 "확실하지 않음"으로 표시해요.</p>}
      </div>
    </div>
  );
}

function legacyIssues(result: AssessmentResult): { focus: Issue[]; rest: Issue[] } {
  // Results saved before v0.3 have tips but no ranked issues.
  const focus = result.feedback.tips.slice(0, 2).map(
    (t, i): Issue => ({
      key: `tip${i}`,
      kind: 'substitution',
      priority: 2,
      title: t.title,
      body: t.body,
      words: t.words.map((w) => result.words.findIndex((x) => x.text === w)).filter((x) => x >= 0),
      severity: 0,
      uncertain: false,
    }),
  );
  return { focus, rest: [] };
}

/** The 1–2 things to fix first, then everything else folded away. */
export function FeedbackList({
  result,
  nativeBlob,
  studentBlob,
  reference,
  onSelectWord,
}: {
  result: AssessmentResult;
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
  onSelectWord?: (idx: number) => void;
}) {
  const [showRest, setShowRest] = useState(false);
  const { focus, rest } = useMemo(() => {
    if (!result.issues) return legacyIssues(result);
    const keys = result.focus ?? [];
    return {
      focus: keys.map((k) => result.issues!.find((i) => i.key === k)).filter((i): i is Issue => !!i),
      rest: result.issues.filter((i) => !keys.includes(i.key)),
    };
  }, [result]);

  const playWord = (idx: number) => {
    onSelectWord?.(idx);
    const w = result.words[idx];
    if (!w) return;
    if (studentBlob && w.errorType !== 'omission' && w.end > w.start) playStudentWord(idx, result, studentBlob);
    else playNativeWord(idx, w.text, nativeBlob, reference);
  };

  const wordPills = (i: Issue) =>
    i.words.slice(0, 6).map((wi) => (
      <span key={wi} className="inline-flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => playNativeWord(wi, result.words[wi]?.text ?? '', nativeBlob, reference)}
          className="inline-flex items-center gap-1 rounded-l-md bg-white border border-slate-200 hover:border-indigo-300 hover:text-indigo-700 px-2 py-0.5 text-xs font-semibold text-slate-700"
          title="모범 발음 듣기"
        >
          <Volume2 className="w-3 h-3 opacity-60" />
          {result.words[wi]?.text}
        </button>
        {studentBlob && result.words[wi] && result.words[wi].errorType !== 'omission' && (
          <button
            type="button"
            onClick={() => playWord(wi)}
            className="rounded-r-md bg-slate-800 text-white px-1.5 py-0.5 text-[11px] font-semibold hover:bg-slate-900"
            title="내 발음 듣기"
          >
            나
          </button>
        )}
      </span>
    ));

  if (focus.length === 0 && rest.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
        <CheckCircle2 className="w-4 h-4" /> 이번 문장에서 먼저 고칠 소리가 없어요.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Sparkles className="w-4 h-4 text-indigo-600" /> 이번 문장에서 먼저 고칠 {focus.length ? `${focus.length}가지` : '것'}
        </h4>
        <span className="text-[11px] text-slate-400">알아듣기에 영향이 큰 것부터</span>
      </div>

      {focus.length === 0 && <p className="text-sm text-slate-500">확실하게 짚을 만한 문제는 없어요. 아래 참고 항목만 확인해 보세요.</p>}

      <div className="space-y-2">
        {focus.map((i) => (
          <div key={i.key} className={cx('rounded-xl border px-3.5 py-3 flex gap-3', i.priority === 1 ? 'border-rose-200 bg-rose-50/40' : 'border-amber-200 bg-amber-50/40')}>
            <Lightbulb className={cx('w-4 h-4 shrink-0 mt-0.5', i.priority === 1 ? 'text-rose-600' : 'text-amber-600')} />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-slate-900">{i.title}</span>
                <PriorityBadge priority={i.priority} />
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{i.body}</p>
              {i.words.length > 0 && i.key !== 'rate' && <div className="flex flex-wrap gap-1.5">{wordPills(i)}</div>}
            </div>
          </div>
        ))}
      </div>

      {rest.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowRest((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            {showRest ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            다른 참고 항목 {rest.length}개 {showRest ? '접기' : '보기'}
          </button>
          {showRest && (
            <ul className="mt-2 space-y-1.5">
              {rest.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                  <PriorityBadge priority={i.priority} short />
                  {i.uncertain && <span className="font-semibold text-amber-700">확실하지 않음</span>}
                  <span className="font-semibold text-slate-800">{i.title}</span>
                  <span className="text-slate-400">{i.words.map((w) => result.words[w]?.text).filter(Boolean).join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Full professional pronunciation diagnostic report:
 * Executive score + 4-axis breakdown + pace gauge + native/student waveform comparison
 * + model IPA & word-by-word phoneme analysis + prioritized coaching action plan.
 */
export function PronunciationReport({
  result,
  nativeBlob,
  studentBlob,
  reference,
  compact = false,
}: {
  result: AssessmentResult;
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
  compact?: boolean;
}) {
  const [activeWordIndex, setActiveWordIndex] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(!compact);

  useEffect(() => {
    setActiveWordIndex(null);
    return () => stopActiveSegment();
  }, [result]);

  return (
    <div className="space-y-4">
      <ScoreSummary result={result} compact={compact} referenceDuration={reference?.durationSec} />

      {/* What to fix first sits right under the score: on a phone the waveform
          and sound-by-sound cards below are several screens long. */}
      <FeedbackList
        result={result}
        nativeBlob={nativeBlob}
        studentBlob={studentBlob}
        reference={reference}
        onSelectWord={setActiveWordIndex}
      />

      {compact && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 border border-indigo-200/80 rounded-lg px-3 py-1.5 transition-colors"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {expanded ? '파형 · 모범 발음 상세 접기' : '파형 비교 · 모범 발음 상세 보기'}
        </button>
      )}

      {expanded && (
        <>
          <WaveformCompare
            nativeBlob={nativeBlob}
            studentBlob={studentBlob}
            result={result}
            reference={reference}
            activeWordIndex={activeWordIndex}
            onSelectWord={setActiveWordIndex}
          />
          <ModelPronunciationSection
            result={result}
            nativeBlob={nativeBlob}
            studentBlob={studentBlob}
            reference={reference}
            activeWordIndex={activeWordIndex}
            onSelectWord={setActiveWordIndex}
          />
        </>
      )}
    </div>
  );
}

export function AnalysisError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-800">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <div>
        <p>{message}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="mt-1 font-bold underline">
            다시 분석하기
          </button>
        )}
      </div>
    </div>
  );
}
