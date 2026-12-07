import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Languages, Loader2, Merge, RefreshCw, Trash2, Volume2, X } from 'lucide-react';
import { PlayButton } from '../../components/Audio';
import { ModelBanner } from '../../components/ModelBanner';
import { Badge, Button, Card, inputClass, ProgressBar } from '../../components/ui';
import { deleteSentence, deleteText, getAudio, getSettings, getText, listSentences, mergeWithNext, saveSettings, updateSentence } from '../../data/repo';
import type { Sentence } from '../../data/types';
import { navigate } from '../../lib/router';
import { translateToKorean, translatorAvailable } from '../../lib/translate';
import { AZURE_VOICES, generateSentenceAudio, KOKORO_VOICES } from '../../tts/client';

function SentenceRow({ s, isLast, busy, onRegenerate }: { s: Sentence; isLast: boolean; busy: boolean; onRegenerate: () => void }) {
  const audio = useLiveQuery(async () => (s.audioId ? ((await getAudio(s.audioId)) ?? null) : null), [s.audioId]);
  const [text, setText] = useState(s.text);
  const [ko, setKo] = useState(s.translation);
  useEffect(() => setText(s.text), [s.text]);
  useEffect(() => setKo(s.translation), [s.translation]);

  return (
    <div className="flex gap-3 py-3 border-b border-slate-100 last:border-0">
      <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0 mt-1">{s.order}</span>
      <div className="flex-1 min-w-0 space-y-1.5">
        <textarea
          className={`${inputClass} font-semibold resize-none`}
          rows={Math.max(1, Math.ceil(text.length / 70))}
          value={text}
          onChange={(e) => setText(e.target.value)}
          title="문장 안에서 Enter를 치고 바깥을 누르면 그 자리에서 둘로 나뉩니다."
          onBlur={() => text.trim() && text.trim() !== s.text && void updateSentence(s.id, { text })}
        />
        <input
          className={`${inputClass} text-slate-600`}
          value={ko}
          placeholder="한국어 해석"
          onChange={(e) => setKo(e.target.value)}
          onBlur={() => ko !== s.translation && void updateSentence(s.id, { translation: ko })}
        />
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        {busy ? (
          <span className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> 생성 중
          </span>
        ) : audio ? (
          <PlayButton blob={audio.blob} size="sm" label={`${audio.durationSec.toFixed(1)}초`} />
        ) : (
          <Badge tone="rose">음원 없음</Badge>
        )}
        <div className="flex gap-0.5">
          <button type="button" title="이 문장 음원 다시 만들기" onClick={onRegenerate} disabled={busy} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {!isLast && (
            <button type="button" title="다음 문장과 합치기" onClick={() => void mergeWithNext(s.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50">
              <Merge className="w-3.5 h-3.5" />
            </button>
          )}
          <button type="button" title="문장 삭제" onClick={() => confirm(`${s.order}번 문장을 삭제할까요?`) && void deleteSentence(s.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function TextDetail({ textId }: { textId: string }) {
  const text = useLiveQuery(() => getText(textId), [textId]);
  const sentences = useLiveQuery(() => listSentences(textId), [textId]);
  const settings = useLiveQuery(() => getSettings(), []);
  const [job, setJob] = useState<{ done: number; total: number; current: string | null } | null>(null);
  const [error, setError] = useState('');
  const [canTranslate, setCanTranslate] = useState(false);
  const [translating, setTranslating] = useState<string | null>(null);
  const cancel = useRef(false);

  useEffect(() => {
    void translatorAvailable().then(setCanTranslate);
  }, []);

  const run = async (targets: Sentence[]) => {
    if (!targets.length || job) return;
    cancel.current = false;
    setError('');
    setJob({ done: 0, total: targets.length, current: targets[0].id });
    try {
      for (let i = 0; i < targets.length; i++) {
        if (cancel.current) break;
        setJob({ done: i, total: targets.length, current: targets[i].id });
        await generateSentenceAudio(targets[i]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '음원을 만들지 못했습니다.');
    } finally {
      setJob(null);
    }
  };

  const translateAll = async () => {
    if (!sentences) return;
    setError('');
    try {
      const empty = sentences.filter((s) => !s.translation.trim());
      for (let i = 0; i < empty.length; i++) {
        setTranslating(`${i + 1}/${empty.length}`);
        const ko = await translateToKorean(empty[i].text);
        await updateSentence(empty[i].id, { translation: ko });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '번역하지 못했습니다.');
    } finally {
      setTranslating(null);
    }
  };

  if (text === undefined || sentences === undefined || !settings) return <p className="text-sm text-slate-500">불러오는 중…</p>;
  if (!text) return <p className="text-sm text-slate-500">원문을 찾을 수 없습니다.</p>;

  const missing = sentences.filter((s) => !s.audioId);
  const noKo = sentences.filter((s) => !s.translation.trim()).length;
  const voices = settings.ttsProvider === 'azure' ? AZURE_VOICES : KOKORO_VOICES;

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate('/t/texts')} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
        <ArrowLeft className="w-4 h-4" /> 원문 목록
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">{text.title}</h2>
          <p className="text-sm text-slate-500">
            문장 {sentences.length}개 · 음원 {sentences.length - missing.length}/{sentences.length} · 해석 {sentences.length - noKo}/{sentences.length}
          </p>
        </div>
        <Button
          variant="danger"
          size="sm"
          onClick={async () => {
            if (!confirm('이 원문과 관련 과제·녹음을 모두 삭제할까요? 되돌릴 수 없습니다.')) return;
            await deleteText(textId);
            navigate('/t/texts');
          }}
        >
          <Trash2 className="w-3.5 h-3.5" /> 원문 삭제
        </Button>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Volume2 className="w-4 h-4 text-indigo-600" />
          <select
            className={`${inputClass} max-w-56`}
            value={voices.some((v) => v.id === settings.ttsVoice) ? settings.ttsVoice : voices[0].id}
            onChange={(e) => void saveSettings({ ttsVoice: e.target.value })}
            disabled={!!job}
          >
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
          {job ? (
            <Button variant="secondary" onClick={() => (cancel.current = true)}>
              <X className="w-4 h-4" /> 중단
            </Button>
          ) : (
            <>
              <Button onClick={() => void run(missing)} disabled={missing.length === 0}>
                {missing.length ? `음원 만들기 (${missing.length}문장)` : '음원 준비 완료'}
              </Button>
              {missing.length < sentences.length && (
                <Button variant="ghost" onClick={() => confirm('모든 문장의 음원을 선택한 목소리로 다시 만들까요?') && void run(sentences)}>
                  전체 다시 만들기
                </Button>
              )}
            </>
          )}
          <span className="flex-1" />
          <Button
            variant="secondary"
            onClick={() => void translateAll()}
            disabled={!canTranslate || !!translating || noKo === 0}
            title={canTranslate ? '' : '데스크톱 Chrome 138 이상에서 사용할 수 있습니다. 그 외에는 해석을 직접 입력하세요.'}
          >
            <Languages className="w-4 h-4" />
            {translating ? `번역 중 ${translating}` : `빈 해석 자동 번역${noKo ? ` (${noKo})` : ''}`}
          </Button>
        </div>
        {job && (
          <div className="mt-3">
            <ProgressBar value={job.done / job.total} />
            <p className="text-xs text-slate-500 mt-1">
              {job.done} / {job.total} 문장 완료 · 이 창을 열어 두세요.
            </p>
          </div>
        )}
        {!canTranslate && noKo > 0 && <p className="text-xs text-slate-400 mt-2">이 브라우저는 내장 번역을 지원하지 않아, 해석은 직접 입력해야 합니다.</p>}
        {error && <p className="text-sm font-semibold text-rose-600 mt-2">{error}</p>}
      </Card>

      <ModelBanner />
      <p className="text-xs text-slate-500">
        문장을 고치면 그 문장의 음원은 지워지고 다시 만들어야 합니다. 문장 안에서 Enter를 치면 그 자리에서 나뉘고, 합치기 버튼으로 다음 문장과 붙일 수 있습니다.
      </p>

      <Card className="px-4">
        {sentences.map((s, i) => (
          <SentenceRow key={s.id} s={s} isLast={i === sentences.length - 1} busy={job?.current === s.id} onRegenerate={() => void run([s])} />
        ))}
      </Card>
    </div>
  );
}
