import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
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
import { readable, tipFor } from '../engine/phonemes';
import type { AssessmentResult, FeedbackTip, ReferenceProfile, WordResult } from '../engine/types';
import { playBlobSegment, playStandaloneWord, speakWord, stopActiveSegment, wordClipBounds } from '../lib/waveform';
import { cx, ScoreRing, scoreTone } from './ui';
import { WaveformCompare } from './WaveformCompare';

const WORD_RE = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;

function fixKoreanParticle(text: string): string {
  return text.replace(/([가-힣])이\(가\)/g, (_, ch: string) => {
    const code = ch.charCodeAt(0);
    const hasBatchim = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
    return `${ch}${hasBatchim ? '이' : '가'}`;
  });
}

function gradeInfo(score: number) {
  if (score >= 90) {
    return {
      grade: 'A+',
      label: '원어민 근접',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      accent: 'from-emerald-50/70 via-white to-white',
    };
  }
  if (score >= 80) {
    return {
      grade: 'A',
      label: '우수',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      accent: 'from-emerald-50/50 via-white to-white',
    };
  }
  if (score >= 65) {
    return {
      grade: 'B',
      label: '양호 · 부분 교정',
      badge: 'bg-amber-50 text-amber-800 border-amber-200',
      accent: 'from-amber-50/50 via-white to-white',
    };
  }
  if (score >= 45) {
    return {
      grade: 'C',
      label: '집중 연습 필요',
      badge: 'bg-orange-50 text-orange-800 border-orange-200',
      accent: 'from-orange-50/50 via-white to-white',
    };
  }
  return {
    grade: 'D',
    label: '기초 교정 필요',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    accent: 'from-rose-50/50 via-white to-white',
  };
}

function wordClass(w: WordResult, selected: boolean) {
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
}: {
  text: string;
  result: AssessmentResult | null;
  size?: 'lg' | 'md';
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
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
          {w.stress && !w.stress.ok && <sup className="ml-0.5 text-[10px] font-bold text-violet-600">강세</sup>}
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
        <WordDetail word={sel} wordIndex={selected} result={result} nativeBlob={nativeBlob} studentBlob={studentBlob} reference={reference} />
      ) : (
        <p className="mt-2 text-xs text-slate-400">단어를 누르면 모범 발음 기호와 소리별 점수를 바로 확인할 수 있어요.</p>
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
}: {
  word: WordResult;
  wordIndex: number;
  result: AssessmentResult;
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  reference?: ReferenceProfile | null;
}) {
  const worst = [...word.phonemes].filter((p) => p.issue).sort((a, b) => a.score - b.score)[0];
  const tip = worst ? tipFor(worst.ipa, worst.issue === 'substitution' ? worst.heard : undefined) : null;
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
            </div>
          );
        })}
      </div>

      {tip && (
        <p className="text-xs sm:text-sm text-slate-700 bg-indigo-50/60 border border-indigo-100 rounded-lg px-3 py-2">
          <span className="font-bold text-indigo-800">{tip.label}</span> · {tip.body}
        </p>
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
  const s = result.scores;
  const g = gradeInfo(s.overall);
  const totalWords = result.words.length;
  const goodWords = result.words.filter((w) => w.errorType === 'none' && w.score >= 80).length;
  const omittedCount = result.words.filter((w) => w.errorType === 'omission').length;
  const spokenWords = totalWords - omittedCount;
  const hesitationCount = result.pauses.filter((p) => !p.expected).length;
  const stressMissCount = result.words.filter((w) => w.stress && !w.stress.ok).length;

  const metrics = [
    {
      label: '정확도',
      en: 'Accuracy',
      value: s.accuracy,
      caption: totalWords ? `${goodWords}/${totalWords} 단어 정확` : '음소 정확도',
    },
    {
      label: '유창성',
      en: 'Fluency',
      value: s.fluency,
      caption: hesitationCount === 0 ? '끊김 없이 자연스러움' : `중간 멈춤 ${hesitationCount}회`,
    },
    {
      label: '완성도',
      en: 'Completeness',
      value: s.completeness,
      caption: omittedCount === 0 ? `${spokenWords}/${totalWords} 단어 모두 발화` : `빠뜨린 단어 ${omittedCount}개`,
    },
    {
      label: '강세·리듬',
      en: 'Prosody',
      note: '베타',
      value: s.prosody,
      caption: stressMissCount === 0 ? '강세·리듬 안정적' : `강세 주의 ${stressMissCount}단어`,
    },
  ];

  const praiseText = fixKoreanParticle(result.feedback.praise);

  return (
    <div className="space-y-4">
      {/* Executive Diagnostic Header */}
      <div className={cx('rounded-2xl border border-slate-200/90 bg-gradient-to-r p-4', g.accent)}>
        <div className={cx('flex gap-4', compact ? 'items-center' : 'flex-col sm:flex-row sm:items-center')}>
          <div className="flex items-center gap-4">
            <ScoreRing score={s.overall} size={compact ? 74 : 96} label="종합" />
            <div className="sm:hidden">
              <span className={cx('inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border', g.badge)}>
                <Award className="w-3.5 h-3.5" /> {g.grade} · {g.label}
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="hidden sm:flex flex-wrap items-center gap-2">
              <span className={cx('inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border', g.badge)}>
                <Award className="w-3.5 h-3.5" /> {g.grade} · {g.label}
              </span>
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">AI Pronunciation Report</span>
            </div>
            <p className="text-sm sm:text-base font-bold text-slate-900 leading-snug">{result.feedback.summary}</p>
            {praiseText && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50/90 border border-emerald-200/70 rounded-lg px-2.5 py-1">
                <ThumbsUp className="w-3.5 h-3.5 shrink-0" /> {praiseText}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 4-Axis Diagnostic Grid */}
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

      {/* Pace & Duration Gauge */}
      {!compact && result.rateRatio !== null && (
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
            const worst = [...w.phonemes].filter((p) => p.issue).sort((a, b) => a.score - b.score)[0];
            const tip = worst ? tipFor(worst.ipa, worst.issue === 'substitution' ? worst.heard : undefined) : null;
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
                          hasIssue ? cx(pt.bg, pt.border) : 'bg-slate-50 border-slate-200/80',
                        )}
                      >
                        <div className={cx('text-xs font-bold font-mono leading-tight', pt.text)}>{p.ipa}</div>
                        <div className="text-[10px] text-slate-400 leading-tight">{readable(p.ipa)}</div>
                        <div className={cx('text-[10px] font-bold tabular-nums mt-0.5', pt.text)}>{p.score}</div>
                        {p.issue === 'substitution' && p.heard && <div className="text-[10px] font-bold text-rose-600 leading-tight">→{p.heard}</div>}
                        {p.issue === 'omission' && <div className="text-[10px] font-bold text-slate-500 leading-tight">빠짐</div>}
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

function tipCategory(t: FeedbackTip) {
  if (t.title.includes('빠뜨린')) {
    return {
      tag: '완성도',
      border: 'border-l-rose-500 border-rose-200/80',
      bg: 'bg-rose-50/40',
      tagClass: 'bg-rose-100 text-rose-800',
      iconColor: 'text-rose-600',
    };
  }
  if (t.title.includes('강세')) {
    return {
      tag: '강세·리듬',
      border: 'border-l-violet-500 border-violet-200/80',
      bg: 'bg-violet-50/40',
      tagClass: 'bg-violet-100 text-violet-800',
      iconColor: 'text-violet-600',
    };
  }
  if (t.title.includes('끊어') || t.title.includes('속도')) {
    return {
      tag: '유창성',
      border: 'border-l-sky-500 border-sky-200/80',
      bg: 'bg-sky-50/40',
      tagClass: 'bg-sky-100 text-sky-800',
      iconColor: 'text-sky-600',
    };
  }
  return {
    tag: '음소 교정',
    border: 'border-l-amber-500 border-amber-200/80',
    bg: 'bg-amber-50/40',
    tagClass: 'bg-amber-100 text-amber-800',
    iconColor: 'text-amber-600',
  };
}

/** Prioritized coaching tips with category tags and interactive word playback pills. */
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
  const f = result.feedback;
  if (f.tips.length === 0) return null;

  const playNamedWord = (wordText: string) => {
    const idx = result.words.findIndex((w) => w.text.toLowerCase() === wordText.toLowerCase());
    if (idx < 0) return;
    onSelectWord?.(idx);
    const w = result.words[idx];
    if (studentBlob && w.errorType !== 'omission' && w.end > w.start) {
      playStudentWord(idx, result, studentBlob);
    } else {
      playNativeWord(idx, w.text, nativeBlob, reference);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Sparkles className="w-4 h-4 text-indigo-600" /> 맞춤 교정 포인트
        </h4>
        <span className="text-[11px] text-slate-400">우선순위 높은 항목부터 표시됩니다</span>
      </div>

      <div className="space-y-2">
        {f.tips.map((t, i) => {
          const cat = tipCategory(t);
          return (
            <div key={i} className={cx('rounded-xl border border-l-4 px-3.5 py-3 flex gap-3', cat.bg, cat.border)}>
              <Lightbulb className={cx('w-4 h-4 shrink-0 mt-0.5', cat.iconColor)} />
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={cx('text-[10px] font-bold px-1.5 py-0.5 rounded-md', cat.tagClass)}>{cat.tag}</span>
                  <span className="text-sm font-bold text-slate-900">{t.title}</span>
                  {t.words.map((word) => (
                    <button
                      key={word}
                      type="button"
                      onClick={() => playNamedWord(word)}
                      className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 hover:border-indigo-300 hover:text-indigo-700 px-2 py-0.5 text-xs font-semibold text-slate-700 transition-colors"
                      title={`${word} 발음 들어보기`}
                    >
                      <Volume2 className="w-3 h-3 opacity-60" />
                      {word}
                    </button>
                  ))}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t.body}</p>
              </div>
            </div>
          );
        })}
      </div>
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

      {compact ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 border border-indigo-200/80 rounded-lg px-3 py-1.5 transition-colors"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {expanded ? '파형 · 모범 발음 상세 접기' : '파형 비교 · 모범 발음 상세 보기'}
          </button>

          {expanded && (
            <div className="space-y-4">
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
            </div>
          )}

          <FeedbackList
            result={result}
            nativeBlob={nativeBlob}
            studentBlob={studentBlob}
            reference={reference}
            onSelectWord={setActiveWordIndex}
          />
        </div>
      ) : (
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
          <FeedbackList
            result={result}
            nativeBlob={nativeBlob}
            studentBlob={studentBlob}
            reference={reference}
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
