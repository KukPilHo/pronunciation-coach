import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Card, cx, EmptyState, Field, inputClass, ProgressBar } from '../../components/ui';
import { assignmentSentences, createAssignment, deleteAssignment, listAssignments, listAttemptsForAssignment, listClasses, listSentences, listStudents, listTexts } from '../../data/repo';
import { navigate } from '../../lib/router';
import { formatDate } from '../../lib/text';

export function Assignments() {
  const texts = useLiveQuery(() => listTexts(), []) ?? [];
  const students = useLiveQuery(() => listStudents(), []) ?? [];
  const classes = useLiveQuery(() => listClasses(), []) ?? [];
  /** '' = pick students one by one */
  const [classId, setClassId] = useState('');
  const [open, setOpen] = useState(false);
  const [textId, setTextId] = useState('');
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(1);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const sentences = useLiveQuery(async () => (textId ? listSentences(textId) : []), [textId]) ?? [];
  useEffect(() => {
    setFrom(1);
    setTo(sentences.length || 1);
  }, [textId, sentences.length]);

  const rows = useLiveQuery(async () => {
    const all = await listAssignments();
    return Promise.all(
      all.map(async (a) => {
        const [ss, attempts] = await Promise.all([assignmentSentences(a), listAttemptsForAssignment(a.id)]);
        const ids = new Set(ss.map((s) => s.id));
        const perStudent = new Map<string, Set<string>>();
        for (const at of attempts) {
          if (!ids.has(at.sentence_id)) continue;
          if (!perStudent.has(at.student_id)) perStudent.set(at.student_id, new Set());
          perStudent.get(at.student_id)!.add(at.sentence_id);
        }
        const completed = a.student_ids.filter((id) => (perStudent.get(id)?.size ?? 0) >= ss.length && ss.length > 0).length;
        const started = a.student_ids.filter((id) => (perStudent.get(id)?.size ?? 0) > 0).length;
        const noAudio = ss.filter((s) => !s.audio_id).length;
        return { a, total: ss.length, completed, started, noAudio };
      }),
    );
  }, []);

  const start = () => {
    setOpen(true);
    setTextId(texts[0]?.id ?? '');
    setTitle('');
    setDue('');
    pickClass(classes[0]?.id ?? '');
  };

  /** Choosing a class selects its current members (they can still be adjusted). */
  const pickClass = (id: string) => {
    setClassId(id);
    setPicked(new Set(id ? students.filter((s) => s.class_ids.includes(id)).map((s) => s.id) : students.map((s) => s.id)));
  };

  const save = async () => {
    const text = texts.find((t) => t.id === textId);
    if (!text) return;
    await createAssignment({
      text_id: textId,
      class_id: classId || null,
      title: title.trim() || `${text.title} (${from}~${to}번 문장)`,
      from_ord: from,
      to_ord: to,
      student_ids: [...picked],
      due_on: due || null,
    });
    setOpen(false);
  };

  const count = Math.max(0, Math.abs(to - from) + 1);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">과제</h2>
          <p className="text-sm text-slate-500">원문의 문장 범위를 골라 학생에게 배정합니다. 모든 문장을 녹음하면 완료로 처리됩니다.</p>
        </div>
        {!open && (
          <Button onClick={start} disabled={texts.length === 0 || students.length === 0}>
            <Plus className="w-4 h-4" /> 새 과제
          </Button>
        )}
      </div>

      {open && (
        <Card className="p-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="원문">
              <select className={inputClass} value={textId} onChange={(e) => setTextId(e.target.value)}>
                {texts.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="과제 이름" hint="비워 두면 원문 제목과 범위로 자동 지정됩니다.">
              <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 3주차 1회" />
            </Field>
            <Field label={`문장 범위 (전체 ${sentences.length}문장 중 ${count}문장)`}>
              <div className="flex items-center gap-2">
                <input className={inputClass} type="number" min={1} max={sentences.length} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
                <span className="text-slate-400">~</span>
                <input className={inputClass} type="number" min={1} max={sentences.length} value={to} onChange={(e) => setTo(Number(e.target.value))} />
              </div>
            </Field>
            <Field label="마감일">
              <input className={inputClass} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
          </div>
          <div>
            <Field label="대상 반">
              <select className={`${inputClass} sm:max-w-xs mb-3`} value={classId} onChange={(e) => pickClass(e.target.value)}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="">반 없이 학생 직접 고르기</option>
              </select>
            </Field>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-600">
                대상 학생 ({picked.size}/{students.length})
              </span>
              <button type="button" className="text-xs font-semibold text-indigo-600" onClick={() => setPicked(picked.size === students.length ? new Set() : new Set(students.map((s) => s.id)))}>
                {picked.size === students.length ? '전체 해제' : '전체 선택'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {students.map((s) => {
                const on = picked.has(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      const next = new Set(picked);
                      if (on) next.delete(s.id);
                      else next.add(s.id);
                      setPicked(next);
                    }}
                    className={cx('px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors', on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300')}
                  >
                    {s.name} <span className={cx('text-xs font-medium', on ? 'text-indigo-200' : 'text-slate-400')}>{s.grade}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button onClick={() => void save()} disabled={!textId || picked.size === 0 || count === 0}>
              과제 내기
            </Button>
          </div>
        </Card>
      )}

      {rows && rows.length === 0 && !open && <EmptyState title="낸 과제가 없습니다" body={texts.length === 0 ? '먼저 원문을 등록하세요.' : '새 과제를 만들어 학생에게 배정하세요.'} />}
      <div className="space-y-3">
        {rows?.map(({ a, total, completed, started, noAudio }) => (
          <Card key={a.id} className="p-4">
            <div className="flex items-start gap-3">
              <button type="button" className="flex-1 min-w-0 text-left" onClick={() => navigate(`/t/results/${a.id}`)}>
                <p className="font-bold text-slate-900 truncate">{a.title}</p>
                <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
                  <span>
                    {a.from_ord}~{a.to_ord}번 · {total}문장
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarDays className="w-3.5 h-3.5" /> {formatDate(a.due_on)}
                  </span>
                  {noAudio > 0 && <Badge tone="amber">음원 없는 문장 {noAudio}개</Badge>}
                </p>
                <ProgressBar value={a.student_ids.length ? completed / a.student_ids.length : 0} className="mt-3" />
                <p className="text-xs text-slate-500 mt-1.5">
                  완료 <strong className="text-slate-800">{completed}</strong> / {a.student_ids.length}명 · 진행 중 {started - completed}명 · 시작 전 {a.student_ids.length - started}명
                </p>
              </button>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <Button size="sm" variant="secondary" onClick={() => navigate(`/t/results/${a.id}`)}>
                  결과 보기 <ChevronRight className="w-3.5 h-3.5" />
                </Button>
                <button type="button" title="과제 삭제" onClick={() => confirm('이 과제와 제출된 녹음을 모두 삭제할까요?') && void deleteAssignment(a.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
