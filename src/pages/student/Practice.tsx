import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Languages, Loader2, MessageSquare, Mic, Square, Upload } from 'lucide-react';
import { useAuth } from '../../auth';
import { PlayButton } from '../../components/Audio';
import { ModelBanner } from '../../components/ModelBanner';
import { AnalysisError, PronunciationReport, ScoredSentence } from '../../components/Result';
import { Button, Card, cx, scoreTone } from '../../components/ui';
import { useSentenceAudio, useStorageBlob } from '../../data/hooks';
import { addAttempt, addDispute, assignmentSentences, getAssignment, getSettings, getStorageBlob, listAttempts, listComments, saveAttemptResult } from '../../data/repo';
import type { Attempt, PronSentence as Sentence } from '../../data/types';
import { assess } from '../../engine/client';
import { scoreText, shownScore } from '../../engine/levels';
import { useRecorder } from '../../lib/audio';
import { navigate } from '../../lib/router';
import { bestBySentence } from '../../lib/stats';
import { formatDateTime } from '../../lib/text';

const RATES = [0.7, 0.85, 1];

export function Practice({ assignmentId }: { assignmentId: string }) {
  const { user } = useAuth();
  const studentId = user!.student_id!;
  const assignment = useLiveQuery(() => getAssignment(assignmentId), [assignmentId]);
  const sentences = useLiveQuery(async () => (assignment ? assignmentSentences(assignment) : undefined), [assignment?.id]);
  const attempts = useLiveQuery(() => listAttempts(assignmentId, studentId), [assignmentId, studentId]) ?? [];
  const comments = useLiveQuery(() => listComments(assignmentId, studentId), [assignmentId, studentId]) ?? [];

  const [index, setIndex] = useState(0);
  const [viewId, setViewId] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [showKo, setShowKo] = useState(false);
  const [analyzing, setAnalyzing] = useState<Set<string>>(new Set());
  const recorder = useRecorder();
  const fileRef = useRef<HTMLInputElement>(null);

  // Open at the first sentence that has no recording yet.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !sentences) return;
    opened.current = true;
    const done = new Set(attempts.map((a) => a.sentence_id));
    const first = sentences.findIndex((s) => !done.has(s.id));
    setIndex(first < 0 ? 0 : first);
  }, [sentences, attempts]);

  const sentence = sentences?.[index];
  const { asset: audio, blob: nativeBlob } = useSentenceAudio(sentence);
  const mine = useMemo(() => attempts.filter((a) => a.sentence_id === sentence?.id), [attempts, sentence?.id]);
  const shown = mine.find((a) => a.log_id === viewId) ?? mine[mine.length - 1] ?? null;
  const studentBlob = useStorageBlob(shown?.audio_path);
  const best = useMemo(() => bestBySentence(attempts), [attempts]);
  const recordedCount = sentences ? sentences.filter((s) => attempts.some((a) => a.sentence_id === s.id)).length : 0;
  const allDone = !!sentences && sentences.length > 0 && recordedCount === sentences.length;

  useEffect(() => setViewId(null), [sentence?.id]);

  // Analysis runs in this browser; only the result is stored (PUT /pron/attempts/{log_id}/result).
  const analyze = async (attempt: Attempt, s: Sentence, blob?: Blob) => {
    setAnalyzing((prev) => new Set(prev).add(attempt.log_id));
    try {
      const audioBlob = blob ?? (await getStorageBlob(attempt.audio_path));
      if (!audioBlob) throw new Error('녹음 파일을 찾지 못했어요. 다시 녹음해 주세요.');
      const result = await assess(audioBlob, s.text, s.reference);
      await saveAttemptResult(attempt.log_id, result);
    } catch (e) {
      await saveAttemptResult(attempt.log_id, null, e instanceof Error ? e.message : '분석에 실패했어요.');
    } finally {
      setAnalyzing((prev) => {
        const next = new Set(prev);
        next.delete(attempt.log_id);
        return next;
      });
    }
  };

  const submit = async (blob: Blob, durationSec: number) => {
    if (!sentence || !assignment) return;
    const settings = await getSettings();
    const attempt = await addAttempt({
      assignment_id: assignmentId,
      sentence_id: sentence.id,
      student_id: studentId,
      prompt: sentence.text,
      audio: blob,
      duration_sec: durationSec,
      engine: settings.engine,
    });
    setViewId(attempt.log_id);
    void analyze(attempt, sentence, blob);
  };

  const toggleRecord = async () => {
    if (recorder.recording) {
      const seconds = recorder.elapsed;
      const blob = await recorder.stop();
      if (blob) await submit(blob, seconds);
    } else {
      await recorder.start();
    }
  };

  if (assignment === undefined || sentences === undefined) return <p className="text-sm text-slate-500">불러오는 중…</p>;
  if (!assignment || !sentence) {
    return (
      <Card className="p-6 text-center">
        <p className="font-bold text-slate-700">과제를 찾을 수 없어요.</p>
        <Button className="mt-3" onClick={() => navigate('/s')}>
          과제 목록으로
        </Button>
      </Card>
    );
  }

  const busy = shown ? analyzing.has(shown.log_id) : false;
  const sentenceComments = comments.filter((c) => c.sentence_id === sentence.id);
  const generalComments = comments.filter((c) => c.sentence_id === null);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => navigate('/s')} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="w-4 h-4" /> 과제 목록
        </button>
        <span className={cx('text-xs font-bold px-2.5 py-1 rounded-full border', allDone ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-white text-slate-600 border-slate-200')}>
          {allDone && <CheckCircle2 className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />}
          {recordedCount} / {sentences.length} 문장 녹음{allDone && ' · 과제 완료'}
        </span>
      </div>
      <h2 className="text-lg font-extrabold text-slate-900">{assignment.title}</h2>

      {generalComments.length > 0 && (
        <Card className="p-3 border-indigo-200 bg-indigo-50">
          {generalComments.map((c) => (
            <p key={c.id} className="flex gap-2 text-sm text-indigo-900">
              <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>선생님:</strong> {c.body}
              </span>
            </p>
          ))}
        </Card>
      )}

      {/* sentence strip */}
      <div className="flex gap-1.5 overflow-x-auto custom-scrollbar pb-1">
        {sentences.map((s, i) => {
          const b = best.get(s.id);
          const recorded = attempts.some((a) => a.sentence_id === s.id);
          const tone = scoreTone(b?.result?.scores.overall);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setIndex(i)}
              className={cx(
                'shrink-0 w-9 h-9 rounded-lg text-xs font-bold border transition-colors',
                i === index ? 'ring-2 ring-indigo-500 ring-offset-1' : '',
                b ? cx(tone.bg, tone.text, tone.border) : recorded ? 'bg-slate-100 text-slate-600 border-slate-300' : 'bg-white text-slate-400 border-slate-200',
              )}
              title={b ? `${b.result!.scores.overall}점` : recorded ? '녹음함' : '아직 안 함'}
            >
              {s.ord}
            </button>
          );
        })}
      </div>

      <ModelBanner />

      <Card className="p-5 sm:p-6">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-indigo-600">문장 {sentence.ord}</span>
          <button type="button" onClick={() => setShowKo((v) => !v)} className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <Languages className="w-3.5 h-3.5" /> 해석 {showKo ? '숨기기' : '보기'}
          </button>
        </div>
        <ScoredSentence
          text={sentence.text}
          result={busy ? null : (shown?.result ?? null)}
          nativeBlob={nativeBlob}
          studentBlob={studentBlob}
          reference={sentence.reference}
          onDispute={shown ? (wi) => void addDispute(shown.log_id, wi) : undefined}
          disputedWords={(shown?.disputes ?? []).filter((d) => d.status === 'open' && d.word_index !== null).map((d) => d.word_index!)}
        />
        {showKo && sentence.translation && <p className="mt-3 text-sm text-slate-500">{sentence.translation}</p>}

        <div className="mt-5 pt-5 border-t border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <PlayButton blob={nativeBlob} rate={rate} label="원어민 음원" variant="solid" fallbackText={sentence.text} />
            <div className="flex rounded-xl border border-slate-200 overflow-hidden">
              {RATES.map((r) => (
                <button key={r} type="button" onClick={() => setRate(r)} className={cx('px-2.5 h-10 text-xs font-bold', rate === r ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-50')}>
                  {r}x
                </button>
              ))}
            </div>
            {shown && <PlayButton blob={studentBlob} label="내 녹음" />}
            {!audio && <span className="text-xs text-amber-700">음원 준비 전이라 기기 음성으로 재생돼요.</span>}
          </div>

          <div className="flex flex-col items-center gap-2 py-2">
            <button
              type="button"
              onClick={() => void toggleRecord()}
              className={cx(
                'w-20 h-20 rounded-full flex items-center justify-center text-white shadow-md transition-colors',
                recorder.recording ? 'bg-rose-500 rec-pulse' : 'bg-indigo-600 hover:bg-indigo-700',
              )}
              style={recorder.recording ? { transform: `scale(${1 + recorder.level * 0.15})` } : undefined}
              aria-label={recorder.recording ? '녹음 끝내기' : '녹음 시작'}
            >
              {recorder.recording ? <Square className="w-7 h-7 fill-current" /> : <Mic className="w-8 h-8" />}
            </button>
            <p className="text-sm font-semibold text-slate-600">
              {recorder.recording ? `녹음 중 ${recorder.elapsed.toFixed(1)}초 · 다 읽으면 다시 누르세요` : mine.length ? '다시 녹음하기' : '눌러서 따라 읽기'}
            </p>
            {recorder.error && <p className="text-sm font-semibold text-rose-600 text-center">{recorder.error}</p>}
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void submit(f, 0);
              }}
            />
            <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-slate-700">
              <Upload className="w-3.5 h-3.5" /> 녹음 파일 올리기
            </button>
          </div>
        </div>
      </Card>

      {shown && (
        <Card className="p-5">
          {busy ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-indigo-700">
              <Loader2 className="w-4 h-4 animate-spin" /> 발음을 분석하고 있어요…
            </p>
          ) : shown.result ? (
            <PronunciationReport
              result={shown.result}
              nativeBlob={nativeBlob}
              studentBlob={studentBlob}
              reference={sentence.reference}
            />
          ) : (
            <AnalysisError message={shown.error ?? '이 녹음은 아직 분석되지 않았어요.'} onRetry={() => void analyze(shown, sentence)} />
          )}
        </Card>
      )}

      {sentenceComments.length > 0 && (
        <Card className="p-4 border-indigo-200 bg-indigo-50 space-y-1">
          {sentenceComments.map((c) => (
            <p key={c.id} className="flex gap-2 text-sm text-indigo-900">
              <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>선생님:</strong> {c.body}
              </span>
            </p>
          ))}
        </Card>
      )}

      {mine.length > 1 && (
        <Card className="p-4">
          <p className="text-xs font-bold text-slate-500 mb-2">이 문장의 녹음 기록 ({mine.length}회)</p>
          <div className="flex flex-wrap gap-2">
            {mine.map((a, i) => {
              const tone = scoreTone(shownScore(a.result));
              return (
                <button
                  key={a.log_id}
                  type="button"
                  onClick={() => setViewId(a.log_id)}
                  className={cx('rounded-xl border px-3 py-1.5 text-left', shown?.log_id === a.log_id ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50')}
                >
                  <span className="block text-[11px] text-slate-500">
                    {i + 1}회 · {formatDateTime(a.recorded_at)}
                  </span>
                  <span className={cx('text-sm font-bold', tone.text)}>{a.result ? scoreText(a.result) : analyzing.has(a.log_id) ? '분석 중' : '미분석'}</span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <div className="flex items-center justify-between">
        <Button variant="secondary" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
          <ChevronLeft className="w-4 h-4" /> 이전 문장
        </Button>
        {index < sentences.length - 1 ? (
          <Button onClick={() => setIndex((i) => i + 1)}>
            다음 문장 <ChevronRight className="w-4 h-4" />
          </Button>
        ) : (
          <Button onClick={() => navigate('/s')}>{allDone ? '과제 마치기' : '과제 목록으로'}</Button>
        )}
      </div>
    </div>
  );
}
