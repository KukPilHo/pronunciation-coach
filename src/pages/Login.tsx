import { useState, type FormEvent } from 'react';
import { GraduationCap, Mic, UserRound } from 'lucide-react';
import { useAuth } from '../auth';
import { Button, Card, Field, inputClass } from '../components/ui';
import { DEMO_ACCOUNTS } from '../data/seed';

export function Login() {
  const { login } = useAuth();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (id: string, pw: string) => {
    setBusy(true);
    setError('');
    const ok = await login(id, pw);
    setBusy(false);
    if (!ok) setError('아이디 또는 비밀번호가 맞지 않습니다.');
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(loginId, password);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-700 flex items-center justify-center text-white shadow-sm">
            <Mic className="w-7 h-7" />
          </div>
          <h1 className="mt-3 text-2xl font-extrabold text-slate-900 tracking-tight">대치써밋 발음 코치</h1>
          <p className="text-sm text-slate-500 mt-1">원어민 음원을 듣고 따라 읽으면, 소리 하나하나를 분석해 드려요.</p>
        </div>
        <Card className="p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="아이디">
              <input className={inputClass} value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" autoCapitalize="none" />
            </Field>
            <Field label="비밀번호">
              <input className={inputClass} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy || !loginId || !password}>
              로그인
            </Button>
          </form>
        </Card>
        <Card className="p-4 mt-4">
          <p className="text-xs font-bold text-slate-500 mb-2">데모 계정으로 바로 들어가기</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.loginId}
                type="button"
                disabled={busy}
                onClick={() => void submit(a.loginId, a.password)}
                className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left hover:border-indigo-300 hover:bg-indigo-50 transition-colors"
              >
                {a.role === 'teacher' ? <GraduationCap className="w-4 h-4 text-indigo-600 shrink-0" /> : <UserRound className="w-4 h-4 text-slate-500 shrink-0" />}
                <span className="text-sm font-semibold text-slate-800 truncate">
                  {a.name}
                  <span className="ml-1 text-xs font-medium text-slate-400">{a.role === 'teacher' ? '선생님' : a.grade}</span>
                </span>
              </button>
            ))}
          </div>
        </Card>
        <p className="text-center text-xs text-slate-400 mt-4">데모 버전 · 모든 데이터는 이 브라우저에만 저장됩니다.</p>
      </div>
    </div>
  );
}
