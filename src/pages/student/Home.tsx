import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, CheckCircle2, ChevronRight, MessageSquare, Target } from 'lucide-react';
import { useAuth } from '../../auth';
import { ModelBanner } from '../../components/ModelBanner';
import { Badge, Card, cx, EmptyState, ProgressBar, scoreTone } from '../../components/ui';
import { assignmentSentences, getText, listAssignmentsForStudent, listAttempts, listAttemptsForStudent, listComments } from '../../data/repo';
import { readable, tipFor } from '../../engine/phonemes';
import { navigate } from '../../lib/router';
import { averageScore, recordedSentenceIds, weakSounds } from '../../lib/stats';
import { formatDate, isPastDue } from '../../lib/text';

export function StudentHome() {
  const { user } = useAuth();
  const rows = useLiveQuery(async () => {
    const assignments = await listAssignmentsForStudent(user!.student_id!);
    return Promise.all(
      assignments.map(async (a) => {
        const [sentences, attempts, text, comments] = await Promise.all([
          assignmentSentences(a),
          listAttempts(a.id, user!.student_id!),
          getText(a.text_id),
          listComments(a.id, user!.student_id!),
        ]);
        const ids = new Set(sentences.map((s) => s.id));
        const done = [...recordedSentenceIds(attempts)].filter((id) => ids.has(id)).length;
        return { a, total: sentences.length, done, avg: averageScore(attempts), textTitle: text?.title ?? '', comments: comments.length };
      }),
    );
  }, [user?.student_id]);
  const weak = useLiveQuery(async () => weakSounds(await listAttemptsForStudent(user!.student_id!), 4), [user?.student_id]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900">{user?.name} 학생, 안녕하세요</h2>
        <p className="text-sm text-slate-500 mt-1">음원을 듣고 따라 읽으면 소리별로 분석해 드려요. 모든 문장을 녹음하면 과제가 완료됩니다.</p>
      </div>

      <ModelBanner />

      <section>
        <h3 className="text-sm font-bold text-slate-500 mb-2">내 과제</h3>
        {rows && rows.length === 0 && <EmptyState title="아직 받은 과제가 없어요" body="선생님이 과제를 내면 여기에 나타납니다." />}
        <div className="grid gap-3 sm:grid-cols-2">
          {rows?.map(({ a, total, done, avg, textTitle, comments }) => {
            const complete = total > 0 && done >= total;
            const overdue = !complete && isPastDue(a.due_on);
            return (
              <button key={a.id} type="button" onClick={() => navigate(`/s/a/${a.id}`)} className="text-left">
                <Card className="p-4 hover:border-indigo-300 hover:shadow-sm transition-all h-full">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{a.title}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {textTitle} · {a.from_ord}~{a.to_ord}번 문장
                      </p>
                    </div>
                    {complete ? (
                      <Badge tone="emerald">
                        <CheckCircle2 className="w-3 h-3" /> 완료
                      </Badge>
                    ) : (
                      <Badge tone={overdue ? 'rose' : 'indigo'}>{overdue ? '기한 지남' : done > 0 ? '진행 중' : '시작 전'}</Badge>
                    )}
                  </div>
                  <ProgressBar value={total ? done / total : 0} className="mt-3" />
                  <div className="flex items-center justify-between mt-2 text-xs text-slate-500">
                    <span>
                      {done} / {total} 문장 녹음
                    </span>
                    <span className="flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" /> {formatDate(a.due_on)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-3">
                    <span className="flex items-center gap-2 text-xs text-slate-500">
                      {avg !== null && (
                        <span>
                          평균 <strong className={cx('text-sm', scoreTone(avg).text)}>{avg}점</strong>
                        </span>
                      )}
                      {comments > 0 && (
                        <span className="flex items-center gap-1 text-indigo-600 font-semibold">
                          <MessageSquare className="w-3.5 h-3.5" /> 선생님 코멘트 {comments}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center text-sm font-bold text-indigo-600">
                      {complete ? '다시 연습' : done > 0 ? '이어서 하기' : '시작하기'} <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-bold text-slate-500 mb-2 flex items-center gap-1.5">
          <Target className="w-4 h-4" /> 내가 자주 놓치는 소리
        </h3>
        {weak && weak.length === 0 ? (
          <Card className="p-4 text-sm text-slate-500">녹음을 분석하면 자주 놓치는 소리가 여기에 모입니다.</Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {weak?.map((w) => {
              const tip = tipFor(w.ipa, w.heard);
              return (
                <Card key={`${w.ipa}${w.heard}`} className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center justify-center">{w.ipa}</span>
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 text-sm">
                        {tip.label}
                        {w.heard && <span className="ml-1 text-rose-600 font-semibold">→ {readable(w.heard)}처럼 들림</span>}
                      </p>
                      <p className="text-xs text-slate-500">
                        {w.count}번 놓침 · {w.words.join(', ')}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600 mt-2">{tip.body}</p>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
