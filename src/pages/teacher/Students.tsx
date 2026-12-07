import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { KeyRound, Plus, Trash2, UserPlus } from 'lucide-react';
import { Button, Card, cx, EmptyState, Field, inputClass, scoreTone } from '../../components/ui';
import { createClass, createStudent, deleteStudent, listAttemptsForStudent, listClasses, listStudents, resetStudentPassword } from '../../data/repo';
import { GRADES, type Grade } from '../../data/types';
import { averageScore } from '../../lib/stats';

const NEW_CLASS = '__new__';

export function Students() {
  const classes = useLiveQuery(() => listClasses(), []) ?? [];
  const rows = useLiveQuery(async () => {
    const students = await listStudents();
    return Promise.all(
      students.map(async (s) => {
        const attempts = await listAttemptsForStudent(s.id);
        return { s, recordings: attempts.length, avg: averageScore(attempts) };
      }),
    );
  }, []);
  const [form, setForm] = useState({ name: '', login_id: '', password: '', grade: '중1' as Grade, class_id: '' });
  const [newClassName, setNewClassName] = useState('');
  const [error, setError] = useState('');
  const [resetId, setResetId] = useState<string | null>(null);
  const [newPw, setNewPw] = useState('');

  // Default to the first class once classes load.
  useEffect(() => {
    if (!form.class_id && classes.length) setForm((f) => ({ ...f, class_id: classes[0].id }));
  }, [classes, form.class_id]);

  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? '';
  const creatingClass = form.class_id === NEW_CLASS || classes.length === 0;

  const add = async () => {
    setError('');
    try {
      let class_id = form.class_id;
      if (creatingClass) class_id = (await createClass(newClassName)).id;
      await createStudent({ ...form, class_id });
      setForm({ name: '', login_id: '', password: '', grade: form.grade, class_id });
      setNewClassName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '추가하지 못했습니다.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">학생</h2>
        <p className="text-sm text-slate-500">
          반을 골라 학생을 등록하고, 아이디와 초기 비밀번호를 알려 주세요. 잊어버리면 여기서 다시 설정합니다.
        </p>
      </div>

      <Card className="p-5">
        <div className="grid gap-3 sm:grid-cols-6">
          <Field label="들어갈 반">
            <select className={inputClass} value={creatingClass ? NEW_CLASS : form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW_CLASS}>+ 새 반 만들기</option>
            </select>
          </Field>
          {creatingClass && (
            <Field label="새 반 이름">
              <input className={inputClass} value={newClassName} placeholder="예: 화목 중등반" onChange={(e) => setNewClassName(e.target.value)} />
            </Field>
          )}
          <Field label="이름">
            <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="학년">
            <select className={inputClass} value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value as Grade })}>
              {GRADES.filter((g) => g !== '졸업').map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="아이디" hint="영문 소문자·숫자">
            <input className={inputClass} value={form.login_id} autoCapitalize="none" onChange={(e) => setForm({ ...form, login_id: e.target.value })} />
          </Field>
          <Field label="초기 비밀번호">
            <input className={inputClass} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <Button
              className="w-full"
              onClick={() => void add()}
              disabled={!form.name.trim() || !form.login_id.trim() || form.password.length < 4 || (creatingClass && !newClassName.trim())}
            >
              {creatingClass ? <Plus className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />} 학생 추가
            </Button>
          </div>
        </div>
        {error && <p className="text-sm font-semibold text-rose-600 mt-2">{error}</p>}
      </Card>

      {rows && rows.length === 0 && <EmptyState title="등록된 학생이 없습니다" />}
      {rows && rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2.5 font-semibold">이름</th>
                <th className="px-4 py-2.5 font-semibold">학년</th>
                <th className="px-4 py-2.5 font-semibold">반</th>
                <th className="px-4 py-2.5 font-semibold">아이디</th>
                <th className="px-4 py-2.5 font-semibold text-right">녹음 수</th>
                <th className="px-4 py-2.5 font-semibold text-right">평균 점수</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, recordings, avg }) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{s.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.grade ?? '–'}</td>
                  <td className="px-4 py-2.5 text-slate-600">{s.class_ids.map(className).filter(Boolean).join(', ') || '–'}</td>
                  <td className="px-4 py-2.5 text-slate-600 font-mono text-xs">{s.login_id ?? '계정 없음'}</td>
                  <td className="px-4 py-2.5 text-right text-slate-600">{recordings}</td>
                  <td className={cx('px-4 py-2.5 text-right font-bold', scoreTone(avg).text)}>{avg ?? '–'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      {resetId === s.id ? (
                        <>
                          <input className={`${inputClass} w-32 py-1`} placeholder="새 비밀번호" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                          <Button
                            size="sm"
                            disabled={newPw.length < 4}
                            onClick={async () => {
                              await resetStudentPassword(s.id, newPw);
                              setResetId(null);
                              setNewPw('');
                            }}
                          >
                            저장
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setResetId(null)}>
                            취소
                          </Button>
                        </>
                      ) : (
                        <>
                          {s.login_id && (
                            <Button size="sm" variant="ghost" onClick={() => (setResetId(s.id), setNewPw(''))}>
                              <KeyRound className="w-3.5 h-3.5" /> 비밀번호 재설정
                            </Button>
                          )}
                          <button
                            type="button"
                            title="학생 삭제"
                            onClick={() => confirm(`${s.name} 학생과 모든 녹음을 삭제할까요?`) && void deleteStudent(s.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
