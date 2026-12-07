import { Loader2 } from 'lucide-react';
import { samplePrep } from '../data/prepare';
import { engineStatus } from '../engine/client';
import { useStore } from '../lib/store';
import { ttsStatus } from '../tts/client';
import { ProgressBar } from './ui';

function Row({ title, progress, note = '처음 한 번만 내려받고, 이후에는 이 브라우저에 저장된 것을 씁니다.' }: { title: string; progress: number; note?: string }) {
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
        <Loader2 className="w-4 h-4 animate-spin" />
        {title}
        <span className="ml-auto font-bold">{Math.round(progress * 100)}%</span>
      </div>
      <ProgressBar value={progress} className="mt-2 bg-indigo-100" />
      <p className="text-xs text-indigo-700 mt-1.5">{note}</p>
    </div>
  );
}

/** Shows first-time download progress for the in-browser models. */
export function ModelBanner() {
  const engine = useStore(engineStatus);
  const tts = useStore(ttsStatus);
  const prep = useStore(samplePrep);
  const modelsReady = engine.state !== 'loading' && tts.state !== 'loading';
  return (
    <div className="space-y-2">
      {prep.running && modelsReady && (
        <Row title={`샘플 원문의 원어민 음원을 만드는 중 (${prep.done}/${prep.total})`} progress={prep.total ? prep.done / prep.total : 0} note="완료되면 원어민 음원으로 바로 연습할 수 있어요. 이 창을 열어 두세요." />
      )}
      {engine.state === 'loading' && <Row title="발음 분석 엔진을 준비하는 중 (약 240MB)" progress={engine.progress} />}
      {tts.state === 'loading' && <Row title="원어민 음성 엔진을 준비하는 중 (약 90MB)" progress={tts.progress} />}
      {engine.state === 'error' && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          발음 분석 엔진을 불러오지 못했습니다. {engine.error} 다시 녹음하면 자동으로 다시 시도합니다.
        </p>
      )}
      {tts.state === 'error' && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          음성 엔진을 불러오지 못했습니다. {tts.error}
        </p>
      )}
    </div>
  );
}
