import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Cloud, Cpu, Download, Trash2, Upload, UserPlus } from 'lucide-react';
import { ModelBanner } from '../../components/ModelBanner';
import { Badge, Button, Card, cx, Field, inputClass } from '../../components/ui';
import { createStaff, exportBackup, getSettings, importBackup, listStaff, resetAll, saveSettings } from '../../data/repo';
import { downloadBlob, stamp } from '../../pilot/export';
import { engineStatus, preloadLocalEngine } from '../../engine/client';
import { useStore } from '../../lib/store';

function Choice({ active, onClick, icon, title, body }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; body: string }) {
  return (
    <button type="button" onClick={onClick} className={cx('text-left rounded-xl border p-4 transition-colors', active ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-200 bg-white hover:bg-slate-50')}>
      <p className="flex items-center gap-2 font-bold text-slate-900">
        {icon} {title}
        {active && <CheckCircle2 className="w-4 h-4 text-indigo-600 ml-auto" />}
      </p>
      <p className="text-sm text-slate-600 mt-1">{body}</p>
    </button>
  );
}

export function Settings() {
  const s = useLiveQuery(() => getSettings(), []);
  const engine = useStore(engineStatus);
  const [key, setKey] = useState<string | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  if (!s) return null;
  const azureReady = !!s.azure_key;

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">설정</h2>
        <p className="text-sm text-slate-500">분석 엔진과 음성을 고릅니다. 엔진을 바꿔도 화면과 저장된 기록 형식은 그대로입니다.</p>
      </div>

      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-slate-900">발음 분석 엔진</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            active={s.engine === 'local'}
            onClick={() => void saveSettings({ engine: 'local' })}
            icon={<Cpu className="w-4 h-4 text-indigo-600" />}
            title="오픈소스 (무료)"
            body="브라우저 안에서 음소 인식 모델을 돌립니다. 비용이 없고, 처음 한 번 약 240MB를 내려받습니다. 노트북 권장."
          />
          <Choice
            active={s.engine === 'azure'}
            onClick={() => azureReady && void saveSettings({ engine: 'azure' })}
            icon={<Cloud className="w-4 h-4 text-sky-600" />}
            title="Azure 발음 평가 (유료)"
            body={azureReady ? '녹음을 Azure로 보내 분석합니다. 휴대폰에서도 가볍게 동작합니다.' : '아래에 Azure 키를 저장하면 선택할 수 있습니다.'}
          />
        </div>
        {s.engine === 'local' && (
          <div className="flex items-center gap-3">
            <Button variant="secondary" onClick={() => void preloadLocalEngine().catch(() => {})} disabled={engine.state === 'loading' || engine.state === 'ready'}>
              <Download className="w-4 h-4" />
              {engine.state === 'ready' ? '분석 모델 준비됨' : '분석 모델 미리 받기'}
            </Button>
            <span className="text-xs text-slate-500">미리 받아 두면 첫 녹음 분석이 바로 시작됩니다.</span>
          </div>
        )}
        <ModelBanner />
      </Card>

      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-slate-900">원어민 음원</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            active={s.tts_provider === 'kokoro'}
            onClick={() => void saveSettings({ tts_provider: 'kokoro', tts_voice: 'af_heart' })}
            icon={<Cpu className="w-4 h-4 text-indigo-600" />}
            title="오픈소스 음성 (무료)"
            body="Kokoro 음성 모델로 미국식 발음 음원을 만듭니다. 한 번 만든 음원은 저장되어 다시 쓰입니다."
          />
          <Choice
            active={s.tts_provider === 'azure'}
            onClick={() => azureReady && void saveSettings({ tts_provider: 'azure', tts_voice: 'en-US-JennyNeural' })}
            icon={<Cloud className="w-4 h-4 text-sky-600" />}
            title="Azure 음성 (유료)"
            body={azureReady ? 'Azure Neural 음성으로 음원을 만듭니다.' : '아래에 Azure 키를 저장하면 선택할 수 있습니다.'}
          />
        </div>
        <p className="text-xs text-slate-500">목소리는 각 원문 화면에서 고릅니다. 실제 녹음 파일 업로드는 다음 단계에서 추가됩니다.</p>
      </Card>

      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-slate-900">Azure 연결</h3>
        <p className="text-sm text-slate-600">
          Azure Speech 리소스의 키와 지역을 넣으면 위에서 Azure를 고를 수 있습니다. 이 연결은 아직 실제 키로 검증하지 않았습니다. 데모에서는 키가 이 브라우저에 그대로 저장됩니다.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="키">
              <input className={inputClass} type="password" value={key ?? s.azure_key} onChange={(e) => setKey(e.target.value)} placeholder="Azure Speech key" autoComplete="off" />
            </Field>
          </div>
          <Field label="지역">
            <input className={inputClass} value={region ?? s.azure_region} onChange={(e) => setRegion(e.target.value)} placeholder="koreacentral" />
          </Field>
        </div>
        <Button
          variant="secondary"
          disabled={key === null && region === null}
          onClick={async () => {
            const patch = { azure_key: (key ?? s.azure_key).trim(), azure_region: (region ?? s.azure_region).trim() };
            await saveSettings(patch.azure_key ? patch : { ...patch, engine: 'local', tts_provider: 'kokoro', tts_voice: 'af_heart' });
            setKey(null);
            setRegion(null);
          }}
        >
          저장
        </Button>
      </Card>

      <StaffCard />
      <BackupCard />

      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-slate-900">데모 데이터</h3>
        <p className="text-sm text-slate-600">데모 버전은 모든 원문, 음원, 녹음, 점수를 이 브라우저에만 저장합니다. 다른 기기와는 공유되지 않습니다.</p>
        <Button variant="danger" onClick={() => confirm('모든 데이터를 지우고 처음 상태로 되돌릴까요? 되돌릴 수 없습니다.') && void resetAll()}>
          <Trash2 className="w-4 h-4" /> 전체 초기화
        </Button>
      </Card>
    </div>
  );
}

const ROLE_LABEL: Record<string, string> = { admin: '관리자', teacher: '선생님', viewer: '열람' };

/** Second teacher for the pilot (two raters) — 학원관리 invites staff by e-mail later. */
function StaffCard() {
  const staff = useLiveQuery(() => listStaff(), []) ?? [];
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return (
    <Card className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-900">선생님 계정</h3>
        {!open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <UserPlus className="w-3.5 h-3.5" /> 선생님 추가
          </Button>
        )}
      </div>
      <p className="text-sm text-slate-600">시범 평가에서 두 선생님이 같은 녹음을 따로 채점하려면 선생님마다 계정이 필요합니다.</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {staff.map((s) => (
          <li key={s.user_id} className="py-2 flex items-center gap-2">
            <span className="font-semibold text-slate-800">{s.name}</span>
            <span className="text-slate-500">{s.login}</span>
            <Badge>{ROLE_LABEL[s.role] ?? s.role}</Badge>
          </li>
        ))}
      </ul>
      {open && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="이름">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="박선생" />
            </Field>
            <Field label="아이디">
              <input className={inputClass} value={login} onChange={(e) => setLogin(e.target.value)} placeholder="teacher2" autoComplete="off" />
            </Field>
            <Field label="비밀번호" hint="4자 이상">
              <input className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
          <div className="flex gap-2">
            <Button
              onClick={async () => {
                setError('');
                try {
                  await createStaff({ name, login, password });
                  setOpen(false);
                  setName('');
                  setLogin('');
                  setPassword('');
                } catch (e) {
                  setError(e instanceof Error ? e.message : '만들지 못했습니다.');
                }
              }}
            >
              만들기
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Demo only: carry data between computers (e.g. two laptops in the pilot). */
function BackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  return (
    <Card className="p-5 space-y-3">
      <h3 className="font-bold text-slate-900">데이터 백업 · 다른 컴퓨터와 합치기</h3>
      <p className="text-sm text-slate-600">
        원문, 음원, 학생, 녹음, 점수, 시범 평가 채점을 파일 하나로 내려받습니다. 다른 컴퓨터에서 &lsquo;합치기&rsquo;로 가져오면 그 컴퓨터의 녹음과 채점이 더해집니다. Azure 키는 파일에 넣지 않습니다.
      </p>
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
        <p className="font-bold text-slate-700">컴퓨터 여러 대로 시범 평가할 때</p>
        <p>1. 본 컴퓨터에서 학생·과제를 만든 뒤 백업 내려받기</p>
        <p>2. 다른 컴퓨터에서 그 파일을 &lsquo;덮어쓰기&rsquo;로 가져오기 (같은 학생 계정을 쓰게 됨)</p>
        <p>3. 녹음이 끝나면 각 컴퓨터에서 백업 내려받기 → 본 컴퓨터에서 &lsquo;합치기&rsquo;로 가져오기</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          disabled={!!busy}
          onClick={async () => {
            setBusy('export');
            setError('');
            setMessage('');
            try {
              downloadBlob(await exportBackup(), `발음코치_백업_${stamp()}.json`);
            } catch (e) {
              setError(e instanceof Error ? e.message : '내려받지 못했습니다.');
            } finally {
              setBusy('');
            }
          }}
        >
          <Download className="w-4 h-4" /> {busy === 'export' ? '만드는 중…' : '백업 내려받기'}
        </Button>
        <span className="mx-1 h-6 border-l border-slate-200" />
        <select className={cx(inputClass, 'w-auto')} value={mode} onChange={(e) => setMode(e.target.value as 'merge' | 'replace')}>
          <option value="merge">합치기 (지금 데이터 유지)</option>
          <option value="replace">덮어쓰기 (지금 데이터 지움)</option>
        </select>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (mode === 'replace' && !confirm('이 컴퓨터의 원문·학생·녹음·점수를 모두 지우고 파일 내용으로 바꿉니다. 계속할까요?')) return;
            setBusy('import');
            setError('');
            setMessage('');
            try {
              const r = await importBackup(f, mode);
              if (mode === 'replace') {
                alert(`가져왔습니다 (${r.rows}개 항목). 다시 로그인해 주세요.`);
                location.reload();
                return;
              }
              setMessage(`가져왔습니다: ${r.rows}개 항목${r.skipped ? ` · 겹쳐서 건너뛴 항목 ${r.skipped}개 (따로 만든 같은 아이디 등)` : ''}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : '가져오지 못했습니다.');
            } finally {
              setBusy('');
            }
          }}
        />
        <Button variant="secondary" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          <Upload className="w-4 h-4" /> {busy === 'import' ? '가져오는 중…' : '백업 가져오기'}
        </Button>
      </div>
      {message && <p className="text-sm font-semibold text-emerald-700">{message}</p>}
      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
    </Card>
  );
}
