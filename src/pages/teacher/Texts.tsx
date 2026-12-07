import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, ChevronRight, FileUp, Plus, Volume2 } from 'lucide-react';
import { useAuth } from '../../auth';
import { Badge, Button, Card, EmptyState, Field, inputClass } from '../../components/ui';
import { createText, listSentences, listTexts } from '../../data/repo';
import { navigate } from '../../lib/router';
import { formatDateTime, splitSentences, wordCount } from '../../lib/text';

export function Texts() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const texts = useLiveQuery(async () => {
    const all = await listTexts();
    return Promise.all(
      all.map(async (t) => {
        const s = await listSentences(t.id);
        return { t, total: s.length, withAudio: s.filter((x) => x.audioId).length };
      }),
    );
  }, []);

  const preview = splitSentences(body);

  const save = async () => {
    setError('');
    try {
      const text = await createText(title || '제목 없는 원문', body, user!.id);
      setOpen(false);
      setTitle('');
      setBody('');
      navigate(`/t/texts/${text.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">원문</h2>
          <p className="text-sm text-slate-500">영어 원문을 올리면 문장으로 나누고, 문장마다 원어민 음원을 만듭니다.</p>
        </div>
        {!open && (
          <Button onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> 새 원문
          </Button>
        )}
      </div>

      {open && (
        <Card className="p-5 space-y-4">
          <Field label="제목">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: Charlotte's Web – Chapter 1" />
          </Field>
          <Field label="영어 원문" hint="붙여넣거나 .txt 파일을 올리세요. 문장은 저장 후에도 고치거나 합칠 수 있습니다.">
            <textarea className={`${inputClass} h-56 font-mono`} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste the English text here..." />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".txt,text/plain"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                setBody(await f.text());
                if (!title) setTitle(f.name.replace(/\.txt$/i, ''));
              }}
            />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <FileUp className="w-4 h-4" /> .txt 파일 올리기
            </Button>
            <span className="text-sm text-slate-500">
              문장 <strong className="text-slate-800">{preview.length}</strong>개 · 단어 <strong className="text-slate-800">{wordCount(body)}</strong>개
            </span>
            <span className="flex-1" />
            <Button variant="ghost" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button onClick={() => void save()} disabled={preview.length === 0}>
              저장하고 문장 확인
            </Button>
          </div>
          {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
        </Card>
      )}

      {texts && texts.length === 0 && !open && <EmptyState title="등록된 원문이 없습니다" body="새 원문을 올려 시작하세요." />}
      <div className="grid gap-3 sm:grid-cols-2">
        {texts?.map(({ t, total, withAudio }) => (
          <button key={t.id} type="button" onClick={() => navigate(`/t/texts/${t.id}`)} className="text-left">
            <Card className="p-4 hover:border-indigo-300 hover:shadow-sm transition-all">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-900 truncate">{t.title}</p>
                  <p className="text-xs text-slate-500">
                    문장 {total}개 · {formatDateTime(t.createdAt)} 등록
                  </p>
                  <div className="mt-2">
                    <Badge tone={withAudio === total ? 'emerald' : withAudio > 0 ? 'amber' : 'rose'}>
                      <Volume2 className="w-3 h-3" /> 음원 {withAudio}/{total}
                    </Badge>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-300 shrink-0" />
              </div>
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}
