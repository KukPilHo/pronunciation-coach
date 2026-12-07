import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioWaveform, Pause, Play, Volume2 } from 'lucide-react';
import type { AssessmentResult, ReferenceProfile, WordResult } from '../engine/types';
import { useObjectUrl } from '../lib/audio';
import { extractWaveform, playBlobSegment, stopActiveSegment, wordClipBounds, type WaveformData } from '../lib/waveform';
import { cx, scoreTone } from './ui';

const BAR_COUNT = 84;

function useWaveform(blob: Blob | null | undefined) {
  const [data, setData] = useState<WaveformData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    if (!blob) {
      setData(null);
      return;
    }
    extractWaveform(blob, BAR_COUNT)
      .then((wf) => {
        if (!cancelled) setData(wf);
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  return { data, failed };
}

function useTrackPlayer(blob: Blob | null | undefined, rate = 1) {
  const url = useObjectUrl(blob);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, url]);

  useEffect(() => {
    setPlaying(false);
    setProgress(0);
    return () => {
      audioRef.current?.pause();
    };
  }, [url]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const a = audioRef.current;
      if (a && a.duration > 0 && Number.isFinite(a.duration)) {
        setProgress(Math.min(1, a.currentTime / a.duration));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const toggle = () => {
    const a = audioRef.current;
    if (!a || !url) return;
    stopActiveSegment();
    if (playing) {
      a.pause();
      return;
    }
    if (a.currentTime >= a.duration - 0.05) a.currentTime = 0;
    a.playbackRate = rate;
    void a.play();
  };

  const seekTo = (ratio: number) => {
    const a = audioRef.current;
    if (!a || !url || !Number.isFinite(a.duration) || a.duration <= 0) return;
    stopActiveSegment();
    const clamped = Math.max(0, Math.min(1, ratio));
    a.currentTime = clamped * a.duration;
    setProgress(clamped);
    a.playbackRate = rate;
    void a.play();
  };

  const pause = () => {
    audioRef.current?.pause();
  };

  return { url, audioRef, playing, progress, setPlaying, setProgress, toggle, seekTo, pause };
}

function barColorForScore(score: number | null, played: boolean): string {
  if (score === null) return played ? '#64748b' : '#cbd5e1';
  if (score >= 80) return played ? '#059669' : '#6ee7b7';
  if (score >= 60) return played ? '#d97706' : '#fcd34d';
  return played ? '#e11d48' : '#fda4af';
}

export function WaveformCompare({
  nativeBlob,
  studentBlob,
  result,
  reference,
  activeWordIndex,
  onSelectWord,
}: {
  nativeBlob?: Blob | null;
  studentBlob?: Blob | null;
  result: AssessmentResult;
  reference?: ReferenceProfile | null;
  activeWordIndex?: number | null;
  onSelectWord?: (index: number) => void;
}) {
  const [nativeSlow, setNativeSlow] = useState(false);
  const [playingWordIdx, setPlayingWordIdx] = useState<number | null>(null);

  const nativeWf = useWaveform(nativeBlob);
  const studentWf = useWaveform(studentBlob);

  const nativePlayer = useTrackPlayer(nativeBlob, nativeSlow ? 0.75 : 1);
  const studentPlayer = useTrackPlayer(studentBlob, 1);

  useEffect(() => () => stopActiveSegment(), []);

  // Map each student waveform bar to the active word at that timestamp.
  const studentDuration = studentWf.data?.duration || result.durationSec || 1;
  const barWordScores = useMemo(() => {
    const out: (number | null)[] = new Array(BAR_COUNT).fill(null);
    if (!studentDuration) return out;
    for (let i = 0; i < BAR_COUNT; i++) {
      const t = ((i + 0.5) / BAR_COUNT) * studentDuration;
      const w = result.words.find((word) => word.errorType !== 'omission' && word.end > word.start && t >= word.start && t <= word.end);
      if (w) out[i] = w.errorType === 'mispronunciation' ? Math.min(w.score, 79) : w.score;
    }
    return out;
  }, [result.words, studentDuration]);

  const highlightedIndex = playingWordIdx ?? activeWordIndex ?? null;
  const highlightedStudentBounds = useMemo(
    () => (highlightedIndex !== null ? wordClipBounds(result.words, highlightedIndex, studentDuration) : null),
    [highlightedIndex, result.words, studentDuration],
  );
  const nativeDuration = nativeWf.data?.duration || reference?.durationSec || 0;
  const highlightedNativeBounds = useMemo(
    () => (highlightedIndex !== null && reference ? wordClipBounds(reference.words, highlightedIndex, nativeDuration) : null),
    [highlightedIndex, reference, nativeDuration],
  );

  const unexpectedPauses = useMemo(
    () =>
      result.pauses
        .filter((p) => !p.expected)
        .map((p) => {
          const prev = result.words[p.afterWord];
          if (!prev || prev.end <= 0) return null;
          return {
            start: prev.end,
            end: prev.end + p.duration,
            duration: p.duration,
          };
        })
        .filter((x): x is { start: number; end: number; duration: number } => x !== null),
    [result.pauses, result.words],
  );

  const handlePlayWord = (w: WordResult, idx: number) => {
    onSelectWord?.(idx);
    const bounds = wordClipBounds(result.words, idx, studentDuration);
    if (!studentBlob || w.errorType === 'omission' || !bounds) return;
    nativePlayer.pause();
    studentPlayer.pause();
    setPlayingWordIdx(idx);
    playBlobSegment(studentBlob, bounds[0], bounds[1], () => setPlayingWordIdx((cur) => (cur === idx ? null : cur)));
  };

  if (!nativeBlob && !studentBlob) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
            <AudioWaveform className="w-4 h-4" />
          </span>
          <div>
            <h4 className="text-sm font-bold text-slate-900">음성 파형 & 구간 비교</h4>
            <p className="text-[11px] text-slate-500">파형을 눌러 원하는 위치부터 듣거나, 아래 단어를 눌러 해당 구간만 바로 들어보세요.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-medium text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-indigo-500" /> 원어민
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> 우수(80+)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> 주의(60–79)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> 교정(&lt;60)
          </span>
        </div>
      </div>

      {/* Track 1: Native Reference */}
      <div className="rounded-xl bg-white border border-slate-200/80 p-3">
        {nativePlayer.url && (
          <audio
            ref={nativePlayer.audioRef}
            src={nativePlayer.url}
            preload="auto"
            onPlay={() => {
              studentPlayer.pause();
              nativePlayer.setPlaying(true);
            }}
            onPause={() => nativePlayer.setPlaying(false)}
            onEnded={() => {
              nativePlayer.setPlaying(false);
              nativePlayer.setProgress(0);
            }}
          />
        )}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!nativePlayer.url}
            onClick={nativePlayer.toggle}
            className="w-9 h-9 shrink-0 rounded-full bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 flex items-center justify-center shadow-xs transition-colors"
            aria-label="원어민 음원 재생"
          >
            {nativePlayer.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-indigo-700">원어민 모범 발음</span>
                {nativeBlob && (
                  <button
                    type="button"
                    onClick={() => setNativeSlow((v) => !v)}
                    className={cx(
                      'text-[10px] font-bold px-1.5 py-0.5 rounded-md border transition-colors',
                      nativeSlow ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100',
                    )}
                  >
                    0.75x 느리게
                  </button>
                )}
              </div>
              <span className="text-[11px] font-semibold tabular-nums text-slate-400">
                {nativeWf.data ? `${nativeWf.data.duration.toFixed(1)}초` : nativeBlob ? '파형 분석 중…' : '음원 준비 중'}
              </span>
            </div>

            {nativeWf.data ? (
              <WaveformBars
                peaks={nativeWf.data.peaks}
                progress={nativePlayer.progress}
                getBarColor={(_, played) => (played ? '#4f46e5' : '#c7d2fe')}
                highlightRange={
                  highlightedNativeBounds && nativeDuration > 0
                    ? [Math.max(0, highlightedNativeBounds[0] / nativeDuration), Math.min(1, highlightedNativeBounds[1] / nativeDuration)]
                    : undefined
                }
                onSeek={nativePlayer.seekTo}
              />
            ) : (
              <div className="h-11 rounded-lg bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-400">
                {nativeWf.failed ? '원어민 파형을 표시할 수 없어요.' : nativeBlob ? '파형을 추출하고 있어요…' : '원어민 음원이 준비되면 파형이 표시돼요.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Track 2: Student Recording */}
      {studentBlob && (
        <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-2.5">
          {studentPlayer.url && (
            <audio
              ref={studentPlayer.audioRef}
              src={studentPlayer.url}
              preload="auto"
              onPlay={() => {
                nativePlayer.pause();
                setPlayingWordIdx(null);
                studentPlayer.setPlaying(true);
              }}
              onPause={() => studentPlayer.setPlaying(false)}
              onEnded={() => {
                studentPlayer.setPlaying(false);
                studentPlayer.setProgress(0);
              }}
            />
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={!studentPlayer.url}
              onClick={studentPlayer.toggle}
              className="w-9 h-9 shrink-0 rounded-full bg-slate-800 text-white hover:bg-slate-900 disabled:opacity-40 flex items-center justify-center shadow-xs transition-colors"
              aria-label="내 녹음 재생"
            >
              {studentPlayer.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">내 발음 파형</span>
                  {unexpectedPauses.length > 0 && (
                    <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-1.5 py-0.5">
                      중간 멈춤 {unexpectedPauses.length}회
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold tabular-nums text-slate-400">
                  {studentWf.data ? `${studentWf.data.duration.toFixed(1)}초` : `${result.durationSec.toFixed(1)}초`}
                </span>
              </div>

              {studentWf.data ? (
                <div className="relative">
                  <WaveformBars
                    peaks={studentWf.data.peaks}
                    progress={studentPlayer.progress}
                    getBarColor={(i, played) => barColorForScore(barWordScores[i], played || studentPlayer.progress === 0)}
                    highlightRange={
                      highlightedStudentBounds && studentDuration > 0
                        ? [Math.max(0, highlightedStudentBounds[0] / studentDuration), Math.min(1, highlightedStudentBounds[1] / studentDuration)]
                        : undefined
                    }
                    pauseRanges={unexpectedPauses.map((p) => [
                      Math.max(0, p.start / studentDuration),
                      Math.min(1, p.end / studentDuration),
                    ])}
                    onSeek={studentPlayer.seekTo}
                  />
                </div>
              ) : (
                <div className="h-11 rounded-lg bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-400">
                  {studentWf.failed ? '내 녹음 파형을 표시할 수 없어요.' : '내 녹음 파형을 추출하고 있어요…'}
                </div>
              )}
            </div>
          </div>

          {/* Clickable word segment strip */}
          <div className="pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-400 mr-1 flex items-center gap-1">
                <Volume2 className="w-3 h-3" /> 구간 듣기:
              </span>
              {result.words.map((w, idx) => {
                const omitted = w.errorType === 'omission' || w.end <= w.start;
                const displayScore = w.errorType === 'mispronunciation' ? Math.min(w.score, 79) : w.score;
                const tone = scoreTone(displayScore);
                const isSelected = playingWordIdx === idx || activeWordIndex === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={omitted}
                    onClick={() => handlePlayWord(w, idx)}
                    className={cx(
                      'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold transition-all',
                      omitted
                        ? 'bg-slate-50 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                        : cx(tone.bg, tone.text, tone.border, 'hover:brightness-95'),
                      isSelected && 'ring-2 ring-indigo-500 ring-offset-1',
                    )}
                    title={omitted ? '들리지 않은 단어' : `${w.text} (${w.score}점) · 클릭해서 내 발음 구간 듣기`}
                  >
                    <span>{w.text}</span>
                    {!omitted && <span className="text-[10px] opacity-75 tabular-nums">{w.score}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function WaveformBars({
  peaks,
  progress,
  getBarColor,
  highlightRange,
  pauseRanges,
  onSeek,
}: {
  peaks: number[];
  progress: number;
  getBarColor: (index: number, played: boolean) => string;
  highlightRange?: [number, number];
  pauseRanges?: [number, number][];
  onSeek: (ratio: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const width = 420;
  const height = 46;
  const mid = height / 2;
  const step = width / peaks.length;
  const barW = Math.max(2, step * 0.62);

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    onSeek((e.clientX - rect.left) / rect.width);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      onClick={handleClick}
      className="w-full h-11 cursor-pointer select-none rounded-lg bg-slate-50/70"
      role="img"
      aria-label="오디오 파형"
    >
      {/* Center baseline */}
      <line x1={0} y1={mid} x2={width} y2={mid} stroke="#e2e8f0" strokeWidth={1} />

      {/* Unexpected pause shaded regions */}
      {pauseRanges?.map(([a, b], idx) => (
        <rect
          key={idx}
          x={a * width}
          y={0}
          width={Math.max(2, (b - a) * width)}
          height={height}
          fill="#fef3c7"
          opacity={0.75}
        />
      ))}

      {/* Active word highlight region */}
      {highlightRange && (
        <rect
          x={highlightRange[0] * width}
          y={0}
          width={Math.max(4, (highlightRange[1] - highlightRange[0]) * width)}
          height={height}
          fill="#6366f1"
          opacity={0.14}
          rx={2}
        />
      )}

      {/* Mirrored amplitude bars */}
      {peaks.map((p, i) => {
        const ratio = (i + 0.5) / peaks.length;
        const played = progress > 0 && ratio <= progress;
        const barH = Math.max(3, p * (height - 8));
        const x = i * step + (step - barW) / 2;
        const y = mid - barH / 2;
        return <rect key={i} x={x} y={y} width={barW} height={barH} rx={barW / 2} fill={getBarColor(i, played)} />;
      })}

      {/* Live playhead */}
      {progress > 0 && progress < 1 && (
        <line x1={progress * width} y1={2} x2={progress * width} y2={height - 2} stroke="#0f172a" strokeWidth={1.6} strokeLinecap="round" />
      )}
    </svg>
  );
}
