import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Cloud, Cpu, Download, Trash2 } from 'lucide-react';
import { ModelBanner } from '../../components/ModelBanner';
import { Button, Card, cx, Field, inputClass } from '../../components/ui';
import { getSettings, resetAll, saveSettings } from '../../data/repo';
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
