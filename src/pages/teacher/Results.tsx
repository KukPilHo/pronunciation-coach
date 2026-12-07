import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, CheckCircle2, ChevronRight, MessageSquare, Send, Trash2 } from 'lucide-react';
import { PlayButton } from '../../components/Audio';
import { PronunciationReport, ScoredSentence } from '../../components/Result';
import { Badge, Button, Card, cx, EmptyState, inputClass, ProgressBar, scoreTone } from '../../components/ui';
import {
  addComment,
  assignmentSentences,
  deleteComment,
  getAssignment,
  getStudent,
  listAssignments,
  listAttempts,
  listAttemptsForAssignment,
  listComments,
  listStudents,
} from '../../data/repo';
import { useSentenceAudio, useStorageBlob } from '../../data/hooks';
import type { Attempt, PronComment as Comment, PronSentence as Sentence } from '../../data/types';
import { readable } from '../../engine/phonemes';
import { navigate } from '../../lib/router';
import { averageScore, bestBySentence, weakSounds, type WeakSound } from '../../lib/stats';
import { formatDate, formatDateTime } from '../../lib/text';

function WeakChips({ sounds }: { sounds: WeakSound[] }) {
  if (!sounds.length) return <span className="text-xs text-slate-400">–</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {sounds.map((w) => (
        <span key={`${w.ipa}${w.heard}`} className="text-xs font-semibold rounded-full border border-rose-200 bg-rose-50 text-rose-700 px-2 py-0.5 whitespace-nowrap" title={w.words.join(', ')}>
          {w.ipa}
          {w.heard && <span className="font-medium"> → {w.heard}</span>} <span className="font-medium text-rose-400">×{w.count}</span>
        </span>
      ))}
    </div>
  );
}

function AssignmentPicker() {
  const assignments = useLiveQuery(() => listAssignments(), []);
  if (assignments && assignments.length === 0) return <EmptyState title="과제가 없습니다" body="과제를 내면 학생별 결과를 여기서 볼 수 있습니다." />;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">결과</h2>
        <p className="text-sm text-slate-500">과제를 골라 학생별 점수, 녹음, 자주 놓치는 소리를 확인하세요.</p>
      </div>
      <div className="space-y-2">
        {assignments?.map((a) => (
          <button key={a.id} type="button" className="w-full text-left" onClick={() => navigate(`/t/results/${a.id}`)}>
            <Card className="p-4 flex items-center gap-3 hover:border-indigo-300 transition-colors">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-slate-900 truncate">{a.title}</p>
                <p className="text-xs text-slate-500">
                  학생 {a.student_ids.length}명 · 마감 {formatDate(a.due_on)}
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}

function Overview({ assignmentId }: { assignmentId: string }) {
  const data = useLiveQuery(async () => {
    const a = await getAssignment(assignmentId);
    if (!a) return null;
    const [sentences, attempts, students] = await Promise.all([assignmentSentences(a), listAttemptsForAssignment(a.id), listStudents()]);
    const rows = await Promise.all(
      students
        .filter((s) => a.student_ids.includes(s.id))
        .map(async (s) => {
          const mine = attempts.filter((x) => x.student_id === s.id);
          const comments = await listComments(a.id, s.id);
          return {
            s,
            done: new Set(mine.map((x) => x.sentence_id)).size,
            recordings: mine.length,
            avg: averageScore(mine),
            weak: weakSounds(mine, 3),
            comments: comments.length,
            last: mine.length ? mine[mine.length - 1].recorded_at : null,
          };
        }),
    );
    return { a, total: sentences.length, rows, classWeak: weakSounds(attempts, 6) };
  }, [assignmentId]);

  if (data === undefined) return <p className="text-sm text-slate-500">불러오는 중…</p>;
  if (!data) return <p className="text-sm text-slate-500">과제를 찾을 수 없습니다.</p>;
  const { a, total, rows, classWeak } = data;
  const scored = rows.filter((r) => r.avg !== null);
  const classAvg = scored.length ? Math.round(scored.reduce((x, r) => x + r.avg!, 0) / scored.length) : null;

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate('/t/results')} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
        <ArrowLeft className="w-4 h-4" /> 과제 선택
      </button>
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">{a.title}</h2>
        <p className="text-sm text-slate-500">
          {total}문장 · 마감 {formatDate(a.due_on)}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">완료한 학생</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">
            {rows.filter((r) => total > 0 && r.done >= total).length}
            <span className="text-base font-semibold text-slate-400"> / {rows.length}명</span>
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">반 평균 점수</p>
          <p className={cx('text-2xl font-extrabold mt-1', scoreTone(classAvg).text)}>{classAvg ?? '–'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 mb-1.5">반 전체가 자주 놓치는 소리</p>
          <WeakChips sounds={classWeak} />
        </Card>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
              <th className="px-4 py-2.5 font-semibold">학생</th>
              <th className="px-4 py-2.5 font-semibold w-48">진행</th>
              <th className="px-4 py-2.5 font-semibold text-right">평균</th>
              <th className="px-4 py-2.5 font-semibold">자주 놓치는 소리</th>
              <th className="px-4 py-2.5 font-semibold">최근 녹음</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const complete = total > 0 && r.done >= total;
              return (
                <tr key={r.s.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50 cursor-pointer" onClick={() => navigate(`/t/results/${a.id}/${r.s.id}`)}>
                  <td className="px-4 py-3">
                    <span className="font-semibold text-slate-800">{r.s.name}</span>
                    <span className="ml-1.5 text-xs text-slate-400">{r.s.grade}</span>
                    {r.comments > 0 && <MessageSquare className="inline w-3.5 h-3.5 ml-1.5 text-indigo-500" />}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar value={total ? r.done / total : 0} className="flex-1" />
                      <span className="text-xs text-slate-500 whitespace-nowrap">
                        {r.done}/{total}
                      </span>
                      {complete && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                    </div>
                  </td>
                  <td className={cx('px-4 py-3 text-right font-bold', scoreTone(r.avg).text)}>{r.avg ?? '–'}</td>
                  <td className="px-4 py-3">
                    <WeakChips sounds={r.weak} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{r.last ? `${formatDateTime(r.last)} · ${r.recordings}회` : '아직 없음'}</td>
                  <td className="px-4 py-3 text-right">
                    <ChevronRight className="w-4 h-4 text-slate-300 inline" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function CommentBox({ assignmentId, studentId, sentenceId, comments, placeholder }: { assignmentId: string; studentId: string; sentenceId: string | null; comments: Comment[]; placeholder: string }) {
  const [body, setBody] = useState('');
  const send = async () => {
    if (!body.trim()) return;
    await addComment({ assignment_id: assignmentId, student_id: studentId, sentence_id: sentenceId, body: body.trim() });
    setBody('');
  };
  return (
    <div className="space-y-1.5">
      {comments.map((c) => (
        <div key={c.id} className="flex items-start gap-2 rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2 text-sm text-indigo-900">
          <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{c.body}</span>
          <span className="text-[11px] text-indigo-400 whitespace-nowrap">{formatDateTime(c.created_at)}</span>
          <button type="button" title="코멘트 삭제" onClick={() => void deleteComment(c.id)} className="text-indigo-300 hover:text-rose-500">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-2">
        <input className={inputClass} value={body} placeholder={placeholder} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void send()} />
        <Button variant="secondary" onClick={() => void send()} disabled={!body.trim()}>
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

function SentenceResult({ sentence, attempts, comments, assignmentId, studentId }: { sentence: Sentence; attempts: Attempt[]; comments: Comment[]; assignmentId: string; studentId: string }) {
  const { blob: nativeBlob } = useSentenceAudio(sentence);
  const best = useMemo(() => [...attempts].filter((a) => a.result).sort((a, b) => b.result!.scores.overall - a.result!.scores.overall)[0], [attempts]);
  const [viewId, setViewId] = useState<string | null>(null);
  const shown = attempts.find((a) => a.log_id === viewId) ?? best ?? attempts[attempts.length - 1] ?? null;
  const studentBlob = useStorageBlob(shown?.audio_path);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">{sentence.ord}</span>
        <div className="flex-1 min-w-0">
          <ScoredSentence
            text={sentence.text}
            result={shown?.result ?? null}
            size="md"
            nativeBlob={nativeBlob}
            studentBlob={studentBlob}
            reference={sentence.reference}
          />
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          <PlayButton blob={nativeBlob} size="sm" label="원어민" />
          {shown && <PlayButton blob={studentBlob} size="sm" label="학생" variant="solid" />}
        </div>
      </div>

      {attempts.length === 0 ? (
        <p className="text-sm text-slate-400 pl-10">아직 녹음하지 않았습니다.</p>
      ) : (
        <div className="pl-10 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {attempts.map((a, i) => (
              <button
                key={a.log_id}
                type="button"
                onClick={() => setViewId(a.log_id)}
                className={cx('rounded-lg border px-2.5 py-1 text-xs font-semibold', shown?.log_id === a.log_id ? 'border-indigo-400 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}
              >
                {i + 1}회 · <span className={scoreTone(a.result?.scores.overall).text}>{a.result ? `${a.result.scores.overall}점` : '미분석'}</span>
                <span className="ml-1 font-medium text-slate-400">{formatDateTime(a.recorded_at)}</span>
              </button>
            ))}
          </div>
          {shown?.result && (
            <PronunciationReport
              result={shown.result}
              nativeBlob={nativeBlob}
              studentBlob={studentBlob}
              reference={sentence.reference}
              compact
            />
          )}
          {shown && !shown.result && <p className="text-sm text-slate-500">{shown.error ?? '이 녹음은 아직 분석되지 않았습니다.'}</p>}
        </div>
      )}
      <div className="pl-10">
        <CommentBox assignmentId={assignmentId} studentId={studentId} sentenceId={sentence.id} comments={comments} placeholder="이 문장에 코멘트 남기기" />
      </div>
    </Card>
  );
}

function StudentDetail({ assignmentId, studentId }: { assignmentId: string; studentId: string }) {
  const data = useLiveQuery(async () => {
    const a = await getAssignment(assignmentId);
    const student = await getStudent(studentId);
    if (!a || !student) return null;
    const [sentences, attempts, comments] = await Promise.all([assignmentSentences(a), listAttempts(a.id, studentId), listComments(a.id, studentId)]);
    return { a, student, sentences, attempts, comments };
  }, [assignmentId, studentId]);

  if (data === undefined) return <p className="text-sm text-slate-500">불러오는 중…</p>;
  if (!data) return <p className="text-sm text-slate-500">결과를 찾을 수 없습니다.</p>;
  const { a, student, sentences, attempts, comments } = data;
  const best = bestBySentence(attempts);
  const done = new Set(attempts.map((x) => x.sentence_id)).size;
  const avg = averageScore(attempts);
  const dims = (['accuracy', 'fluency', 'completeness', 'prosody'] as const).map((k) => {
    const vals = [...best.values()].map((x) => x.result!.scores[k]).filter((v): v is number => v !== null);
    return vals.length ? Math.round(vals.reduce((p, c) => p + c, 0) / vals.length) : null;
  });

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate(`/t/results/${assignmentId}`)} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
        <ArrowLeft className="w-4 h-4" /> {a.title}
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-extrabold text-slate-900">{student.name}</h2>
        <Badge>{student.grade}</Badge>
        {sentences.length > 0 && done >= sentences.length ? <Badge tone="emerald">과제 완료</Badge> : <Badge tone="amber">{done}/{sentences.length} 문장</Badge>}
      </div>

      <div className="grid gap-3 sm:grid-cols-5">
        {[
          ['종합 평균', avg],
          ['정확도', dims[0]],
          ['유창성', dims[1]],
          ['완성도', dims[2]],
          ['강세·리듬', dims[3]],
        ].map(([label, v]) => (
          <Card key={label as string} className="p-3">
            <p className="text-xs font-semibold text-slate-500">{label}</p>
            <p className={cx('text-2xl font-extrabold', scoreTone(v as number | null).text)}>{(v as number | null) ?? '–'}</p>
          </Card>
        ))}
      </div>

      <Card className="p-4 space-y-3">
        <div>
          <p className="text-xs font-semibold text-slate-500 mb-1.5">자주 놓치는 소리</p>
          <div className="flex flex-wrap gap-2">
            {weakSounds(attempts, 6).map((w) => (
              <span key={`${w.ipa}${w.heard}`} className="text-sm rounded-xl border border-rose-200 bg-rose-50 text-rose-800 px-2.5 py-1">
                <strong>{w.ipa}</strong> ({readable(w.ipa)}){w.heard && ` → ${w.heard}`} · {w.count}회 <span className="text-rose-500">{w.words.join(', ')}</span>
              </span>
            ))}
            {weakSounds(attempts, 1).length === 0 && (
              <span className="text-sm text-slate-400">{attempts.some((a) => a.result) ? '놓친 소리가 없어요.' : '분석된 녹음이 없습니다.'}</span>
            )}
          </div>
        </div>
        <div>
          <p className="text-xs font-semibold text-slate-500 mb-1.5">과제 전체 코멘트</p>
          <CommentBox assignmentId={assignmentId} studentId={studentId} sentenceId={null} comments={comments.filter((c) => c.sentence_id === null)} placeholder="학생에게 전할 말을 적어 주세요" />
        </div>
      </Card>

      <div className="space-y-3">
        {sentences.map((s) => (
          <SentenceResult
            key={s.id}
            sentence={s}
            attempts={attempts.filter((x) => x.sentence_id === s.id)}
            comments={comments.filter((c) => c.sentence_id === s.id)}
            assignmentId={assignmentId}
            studentId={studentId}
          />
        ))}
      </div>
    </div>
  );
}

export function Results({ assignmentId, studentId }: { assignmentId?: string; studentId?: string }) {
  if (assignmentId && studentId) return <StudentDetail assignmentId={assignmentId} studentId={studentId} />;
  if (assignmentId) return <Overview assignmentId={assignmentId} />;
  return <AssignmentPicker />;
}
