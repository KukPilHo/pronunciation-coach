import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { KeyRound, Trash2, UserPlus } from 'lucide-react';
import { Button, Card, cx, EmptyState, Field, inputClass, scoreTone } from '../../components/ui';
import { createStudent, deleteStudent, listAttemptsForStudent, listStudents, updateUser } from '../../data/repo';
import { averageScore } from '../../lib/stats';

const GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'];

export function Students() {
  const rows = useLiveQuery(async () => {
    const students = await listStudents();
    return Promise.all(
      students.map(async (s) => {
        const attempts = await listAttemptsForStudent(s.id);
        return { s, recordings: attempts.length, avg: averageScore(attempts) };
      }),
    );
  }, []);
  const [form, setForm] = useState({ name: '', loginId: '', password: '', grade: '중1' });
  const [error, setError] = useState('');
  const [resetId, setResetId] = useState<string | null>(null);
  const [newPw, setNewPw] = useState('');

  const add = async () => {
    setError('');
    try {
      await createStudent(form);
      setForm({ name: '', loginId: '', password: '', grade: form.grade });
    } catch (e) {
      setError(e instanceof Error ? e.message : '추가하지 못했습니다.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">학생</h2>
        <p className="text-sm text-slate-500">아이디와 초기 비밀번호를 만들어 학생에게 알려 주세요. 잊어버리면 여기서 다시 설정합니다.</p>
      </div>

      <Card className="p-5">
        <div className="grid gap-3 sm:grid-cols-5">
          <Field label="이름">
            <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="학년">
            <select className={inputClass} value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })}>
              {GRADES.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="아이디">
            <input className={inputClass} value={form.loginId} autoCapitalize="none" onChange={(e) => setForm({ ...form, loginId: e.target.value })} />
          </Field>
          <Field label="초기 비밀번호">
            <input className={inputClass} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <Button className="w-full" onClick={() => void add()} disabled={!form.name.trim() || !form.loginId.trim() || form.password.length < 4}>
              <UserPlus className="w-4 h-4" /> 학생 추가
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
                  <td className="px-4 py-2.5 text-slate-600">{s.grade}</td>
                  <td className="px-4 py-2.5 text-slate-600 font-mono text-xs">{s.loginId}</td>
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
                              await updateUser(s.id, { password: newPw });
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
                          <Button size="sm" variant="ghost" onClick={() => (setResetId(s.id), setNewPw(''))}>
                            <KeyRound className="w-3.5 h-3.5" /> 비밀번호 재설정
                          </Button>
                          <button type="button" title="학생 삭제" onClick={() => confirm(`${s.name} 학생과 모든 녹음을 삭제할까요?`) && void deleteStudent(s.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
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
