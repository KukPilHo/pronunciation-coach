// 시범 평가: teachers rate recordings blind, then the engine is compared with
// their ears (docs/pilot-protocol.md). Ratings never change students' scores.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Download, Ear, EyeOff, FlaskConical, Pause, Play, SkipForward, Trash2 } from 'lucide-react';
import { PlayButton } from '../../components/Audio';
import { PriorityBadge } from '../../components/Priority';
import { WORD_RE } from '../../components/Result';
import { Badge, Button, Card, cx, EmptyState, inputClass, ProgressBar } from '../../components/ui';
import { useSentenceAudio, useStorageBlob } from '../../data/hooks';
import { preparePilotAudio } from '../../data/prepare';
import {
  createAssignment,
  createText,
  currentUserId,
  deleteMyRating,
  listAssignments,
  listClasses,
  listSentences,
  listStudents,
  listTexts,
  saveRating,
} from '../../data/repo';
import type { RatingWordKind } from '../../data/types';
import { useObjectUrl } from '../../lib/audio';
import { navigate } from '../../lib/router';
import { analyzePilot, CURRENT_CUTS, RATING_KIND_LABEL, TEACHER_SCALE, type Agreement, type GapCase, type PilotItem, type PilotReport, type WordCase } from '../../pilot/analysis';
import { latestPerSentence, loadPilot, shuffleFor } from '../../pilot/data';
import { downloadBlob, recordingsCsv, stamp, wordsCsv } from '../../pilot/export';
import { PILOT_ASSIGNMENT_TITLE, PILOT_SET, PILOT_TARGETS, PILOT_TITLE } from '../../pilot/set';

/** Pilot targets (docs/pilot-protocol.md §5). */
const TARGET = { qwk: 0.6, qwkGood: 0.7, humanGap: 0.1, smd: 0.15, p1Precision: 0.8, precision: 0.7, minPairs: 30, goalPairs: 100, minDouble: 15, goalDouble: 30, minFlags: 20 };

const pct = (x: number | null | undefined) => (x === null || x === undefined || Number.isNaN(x) ? '–' : `${Math.round(x * 100)}%`);
const num = (x: number | null | undefined, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? '–' : x.toFixed(d));

// ───────────── scope ('' = every assignment, 'auto' = the pilot assignment if there is one)
const SCOPE_KEY = 'pc.pilot.scope';
function useScope(): [string, (v: string) => void] {
  const [raw, setRaw] = useState(() => localStorage.getItem(SCOPE_KEY) ?? 'auto');
  const base = useLiveQuery(async () => {
    const [texts, assignments] = await Promise.all([listTexts(), listAssignments()]);
    const text = texts.find((t) => t.title === PILOT_TITLE) ?? null;
    return { pilot: text ? (assignments.find((a) => a.text_id === text.id) ?? null) : null, ids: new Set(assignments.map((a) => a.id)) };
  }, []);
  const resolved = raw === 'auto' || (raw && base && !base.ids.has(raw)) ? (base?.pilot?.id ?? '') : raw;
  return [
    resolved,
    (v: string) => {
      localStorage.setItem(SCOPE_KEY, v);
      setRaw(v);
    },
  ];
}

export function Pilot({ sub, logId }: { sub?: string; logId?: string }) {
  if (sub === 'rate') return <RateScreen key={logId ?? 'queue'} logId={logId} />;
  return <PilotHome />;
}

// ───────────── home: setup steps + report
function PilotHome() {
  const [scope, setScope] = useScope();
  const data = useLiveQuery(() => loadPilot(scope), [scope]);
  const report = useMemo(() => (data ? analyzePilot(data.items) : null), [data]);
  const me = currentUserId();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-indigo-600" /> 시범 평가
        </h2>
        <p className="text-sm text-slate-500">
          선생님이 엔진 결과를 보지 않고 녹음을 들은 뒤 판단하면, 엔진 판정과 비교해 엔진을 어디까지 믿어도 되는지 확인합니다. 선생님 채점은 학생 점수를 바꾸지 않습니다.
        </p>
      </div>

      <Setup />

      <Card className="p-4 flex flex-wrap items-center gap-3">
        <span className="text-sm font-bold text-slate-700">비교할 녹음</span>
        <select className={cx(inputClass, 'w-auto min-w-64')} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">모든 과제</option>
          {data?.assignments.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
        {data && report && (
          <span className="text-sm text-slate-500">
            분석된 녹음 {report.counts.recordings}개 · 학생 {report.counts.students}명 · 채점된 녹음 {report.counts.ratedRecordings}개
          </span>
        )}
        <div className="ml-auto flex gap-2">
          <Button onClick={() => navigate('/t/pilot/rate')} disabled={!data?.items.length}>
            <Ear className="w-4 h-4" /> 채점하기
          </Button>
        </div>
      </Card>

      {data && report && <RaterProgress report={report} data={data} me={me} />}

      {report && report.counts.usableRatings > 0 ? (
        <Report report={report} data={data!} />
      ) : (
        data && (
          <EmptyState
            title="아직 비교할 채점이 없어요"
            body={data.items.length ? '채점하기를 눌러 녹음을 들어 보세요. 한 개만 채점해도 결과 화면이 나타납니다.' : '학생이 녹음을 하면 여기에서 채점할 수 있어요.'}
          />
        )
      )}
    </div>
  );
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span
        className={cx(
          'w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-sm font-bold',
          done ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600',
        )}
      >
        {done ? <CheckCircle2 className="w-4 h-4" /> : n}
      </span>
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className="font-bold text-slate-900">{title}</p>
        {children}
      </div>
    </div>
  );
}

function Setup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [classId, setClassId] = useState('');
  const [showSet, setShowSet] = useState(false);
  const s = useLiveQuery(async () => {
    const [texts, assignments, students, classes] = await Promise.all([listTexts(), listAssignments(), listStudents(), listClasses()]);
    const text = texts.find((t) => t.title === PILOT_TITLE) ?? null;
    const sentences = text ? await listSentences(text.id) : [];
    const assignment = text ? (assignments.find((a) => a.text_id === text.id) ?? null) : null;
    return { text, sentences, assignment, students, classes };
  }, []);
  const progress = useLiveQuery(async () => (s?.assignment ? loadPilot(s.assignment.id) : null), [s?.assignment?.id]);
  if (!s) return null;

  const withAudio = s.sentences.filter((x) => x.audio_id).length;
  const perStudent = new Map<string, Set<string>>();
  for (const it of progress?.items ?? []) {
    if (!perStudent.has(it.attempt.student_id)) perStudent.set(it.attempt.student_id, new Set());
    perStudent.get(it.attempt.student_id)!.add(it.attempt.sentence_id);
  }
  const total = s.sentences.length;
  const finished = s.assignment ? s.assignment.student_ids.filter((id) => (perStudent.get(id)?.size ?? 0) >= total).length : 0;
  const started = s.assignment ? s.assignment.student_ids.filter((id) => (perStudent.get(id)?.size ?? 0) > 0).length : 0;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-900">준비</h3>
        <a href="#/t/settings" className="text-xs font-semibold text-indigo-600 hover:underline">
          선생님 계정 추가 · 컴퓨터 간 데이터 합치기 → 설정
        </a>
      </div>

      <Step n={1} done={!!s.text} title="시범 평가 문장 세트 (20문장)">
        {s.text ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>
              {total}문장 · 원어민 음원 {withAudio}/{total}
            </span>
            {withAudio < total && <Badge tone="amber">음원 준비 중</Badge>}
            <Button size="sm" variant="ghost" onClick={() => setShowSet((v) => !v)}>
              <ChevronDown className={cx('w-3.5 h-3.5 transition-transform', showSet && 'rotate-180')} /> 문장과 점검 목표 보기
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">
              한국 학생이 자주 틀리는 소리(v·f·r·er·w, 모음 넣기, 받침 콧소리 등)를 골고루 넣은 20문장입니다. 1~10번 기본, 11~15번 중급, 16~20번 고급입니다. 원어민 음원은 미리 만들어 두어 바로 쓸 수 있어요.
            </p>
            <Button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await createText(PILOT_TITLE, PILOT_SET.map((x) => x.text).join('\n'), PILOT_SET.map((x) => x.ko));
                  void preparePilotAudio();
                })
              }
            >
              시범 평가 세트 만들기
            </Button>
          </div>
        )}
        {showSet && (
          <ol className="mt-2 space-y-1 text-sm">
            {PILOT_SET.map((x, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                <span className="w-6 text-right text-xs font-bold text-slate-400">{i + 1}</span>
                <span className="font-semibold text-slate-800">{x.text}</span>
                <span className="text-xs text-slate-500">
                  {x.part} · {x.targets.map((t) => PILOT_TARGETS[t]).join(', ')}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Step>

      <Step n={2} done={!!s.assignment} title="학생에게 과제 배정">
        {s.assignment ? (
          <p className="text-sm text-slate-600">
            학생 {s.assignment.student_ids.length}명에게 배정됨.{' '}
            <button type="button" className="font-semibold text-indigo-600 hover:underline" onClick={() => navigate(`/t/results/${s.assignment!.id}`)}>
              과제 결과 보기
            </button>
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select className={cx(inputClass, 'w-auto')} value={classId} onChange={(e) => setClassId(e.target.value)} disabled={!s.text}>
              <option value="">모든 학생 ({s.students.length}명)</option>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({s.students.filter((x) => x.class_ids.includes(c.id)).length}명)
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={busy || !s.text}
              onClick={() =>
                run(async () => {
                  await createAssignment({
                    text_id: s.text!.id,
                    class_id: classId || null,
                    title: PILOT_ASSIGNMENT_TITLE,
                    from_ord: 1,
                    to_ord: total,
                    student_ids: (classId ? s.students.filter((x) => x.class_ids.includes(classId)) : s.students).map((x) => x.id),
                    due_on: null,
                  });
                })
              }
            >
              시범 평가 과제 만들기
            </Button>
          </div>
        )}
      </Step>

      <Step n={3} done={!!s.assignment && finished === s.assignment.student_ids.length && finished > 0} title="학생 녹음">
        {s.assignment ? (
          <div className="space-y-1.5 max-w-md">
            <p className="text-sm text-slate-600">
              다 읽은 학생 {finished}명 · 읽는 중 {started - finished}명 · 아직 {s.assignment.student_ids.length - started}명 · 분석된 녹음 {progress?.items.length ?? 0}개
            </p>
            <ProgressBar value={s.assignment.student_ids.length ? finished / s.assignment.student_ids.length : 0} />
            <p className="text-xs text-slate-500">조용한 곳에서 이어폰 마이크로, 문장마다 한 번에 읽게 해 주세요. 초등 저학년은 1~10번만 읽어도 됩니다.</p>
          </div>
        ) : (
          <p className="text-sm text-slate-400">과제를 만들면 진행 상황이 보입니다.</p>
        )}
      </Step>

      <Step n={4} done={false} title="선생님 채점 → 아래에서 결과 비교">
        <p className="text-sm text-slate-600">
          선생님 두 분이 같은 녹음을 따로 들으면, 선생님끼리 얼마나 같은지도 함께 볼 수 있어 엔진을 공정하게 평가할 수 있어요. 녹음 하나에 15~20초 정도 걸립니다.
        </p>
      </Step>
      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
    </Card>
  );
}

function RaterProgress({ report, data, me }: { report: PilotReport; data: { items: PilotItem[]; staff: { user_id: string; name: string }[] }; me: string }) {
  const queueTotal = latestPerSentence(data.items).length;
  const raters = data.staff.filter((s) => (report.counts.byRater.get(s.user_id) ?? 0) > 0 || s.user_id === me);
  if (!queueTotal) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {raters.map((s) => {
        const n = report.counts.byRater.get(s.user_id) ?? 0;
        return (
          <Card key={s.user_id} className="p-4 space-y-2">
            <div className="flex items-baseline justify-between">
              <p className="font-bold text-slate-900">
                {s.name}
                {s.user_id === me && <span className="ml-1 text-xs font-semibold text-indigo-600">나</span>}
              </p>
              <p className="text-sm font-semibold text-slate-600">
                {n} / {queueTotal}
              </p>
            </div>
            <ProgressBar value={n / queueTotal} />
          </Card>
        );
      })}
    </div>
  );
}

// ───────────── report
type Status = 'pass' | 'fail' | 'wait';
function Criterion({ title, value, target, status, note }: { title: string; value: string; target: string; status: Status; note?: string }) {
  const tone = status === 'pass' ? 'border-emerald-200 bg-emerald-50' : status === 'fail' ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50';
  return (
    <div className={cx('rounded-xl border p-3.5 space-y-1', tone)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-800">{title}</p>
        {status === 'pass' ? <Badge tone="emerald">통과</Badge> : status === 'fail' ? <Badge tone="rose">미달</Badge> : <Badge>표본 부족</Badge>}
      </div>
      <p className="text-2xl font-extrabold text-slate-900">{value}</p>
      <p className="text-xs text-slate-500">목표 {target}</p>
      {note && <p className="text-xs text-slate-600">{note}</p>}
    </div>
  );
}

function Report({ report, data }: { report: PilotReport; data: Awaited<ReturnType<typeof loadPilot>> }) {
  const { sentence, words, counts, quality } = report;
  const e = sentence.engine;
  const h = sentence.human;
  const p1 = words.byPriority.find((p) => p.priority === 1)!;
  const enough = e.n >= TARGET.minPairs;
  const humanReady = !!h && h.n >= TARGET.minDouble;
  const smdNote =
    e.meanDiff === null ? undefined : Math.abs(e.meanDiff) < 0.05 ? '엔진과 선생님의 평균 등급이 거의 같아요.' : e.meanDiff > 0 ? `엔진이 평균 ${num(e.meanDiff, 1)}단계 더 후하게 줘요.` : `엔진이 평균 ${num(-e.meanDiff, 1)}단계 더 엄격하게 줘요.`;

  return (
    <div className="space-y-5">
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-bold text-slate-900">판정 요약</h3>
          <p className="text-xs text-slate-500">
            쓸 수 있는 채점 {counts.usableRatings}개 (목표 {TARGET.goalPairs}개 이상) · 두 선생님이 함께 들은 녹음 {counts.doubleRated}개 (목표 {TARGET.goalDouble}개 이상)
            {counts.medianSeconds !== null && ` · 녹음 하나 채점에 보통 ${counts.medianSeconds}초`}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Criterion
            title="문장 등급 일치 (가중 카파)"
            value={num(e.qwk)}
            target={`${TARGET.qwk} 이상 (우수 ${TARGET.qwkGood})`}
            status={!enough || e.qwk === null ? 'wait' : e.qwk >= TARGET.qwk ? 'pass' : 'fail'}
            note={`같은 등급 ${pct(e.exact)} · 한 단계 안 ${pct(e.adjacent)}`}
          />
          <Criterion
            title="선생님끼리 일치와의 차이"
            value={humanReady && e.qwk !== null && h!.qwk !== null ? num(h!.qwk - e.qwk) : '–'}
            target={`${TARGET.humanGap} 이하`}
            status={!humanReady || !enough || e.qwk === null || h!.qwk === null ? 'wait' : h!.qwk - e.qwk <= TARGET.humanGap ? 'pass' : 'fail'}
            note={h ? `선생님끼리 가중 카파 ${num(h.qwk)} (녹음 ${h.n}개)` : '두 번째 선생님이 같은 녹음을 채점하면 계산됩니다.'}
          />
          <Criterion
            title="점수 치우침"
            value={num(e.smd)}
            target={`±${TARGET.smd} 이내`}
            status={!enough || e.smd === null ? 'wait' : Math.abs(e.smd) <= TARGET.smd ? 'pass' : 'fail'}
            note={smdNote}
          />
          <Criterion
            title="1단계(알아듣기에 영향 큼) 지적 정확도"
            value={pct(p1.flagged ? p1.agreed / p1.flagged : null)}
            target={`${pct(TARGET.p1Precision)} 이상`}
            status={p1.flagged < TARGET.minFlags ? 'wait' : p1.agreed / p1.flagged >= TARGET.p1Precision ? 'pass' : 'fail'}
            note={`엔진이 확실하다고 한 1단계 지적 ${p1.flagged}개 중 선생님도 틀렸다고 한 것 ${p1.agreed}개`}
          />
          <Criterion
            title="확실한 지적 전체 정확도"
            value={pct(words.precision)}
            target={`${pct(TARGET.precision)} 이상`}
            status={words.tp + words.fp < TARGET.minFlags || words.precision === null ? 'wait' : words.precision >= TARGET.precision ? 'pass' : 'fail'}
            note={`엔진 지적 ${words.tp + words.fp}개 중 ${words.tp}개 일치`}
          />
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-1">
            <p className="text-sm font-bold text-slate-800">참고: 선생님이 틀렸다고 한 단어를 엔진이 잡은 비율</p>
            <p className="text-2xl font-extrabold text-slate-900">{pct(words.recall)}</p>
            <p className="text-xs text-slate-500">
              엔진은 확실한 것만 말하도록 만들어 이 값은 낮을 수 있어요. 지적 정확도가 목표를 넘은 뒤에 높여 갑니다.
            </p>
          </div>
        </div>
        {counts.engineVersions.length > 1 && (
          <p className="text-xs font-semibold text-amber-700">
            서로 다른 엔진 버전의 결과가 섞여 있어요 ({counts.engineVersions.join(', ')}). 시범 평가 중에는 엔진을 바꾸지 않는 것이 좋습니다.
          </p>
        )}
      </Card>

      <SentenceSection report={report} />
      <WordSection report={report} />

      <Card className="p-5 space-y-2">
        <h3 className="font-bold text-slate-900">녹음 상태</h3>
        <p className="text-sm text-slate-600">
          채점 {quality.n}개 중 선생님이 &lsquo;평가할 수 없음&rsquo;으로 고른 것 {quality.teacherUnusable}개, 엔진이 &lsquo;녹음 상태 나쁨&rsquo;으로 본 것 {quality.enginePoor}개, 둘 다인 것{' '}
          {quality.both}개.
        </p>
        <p className="text-xs text-slate-500">
          엔진이 녹음 상태가 나쁘다고 본 녹음은 점수를 보류하므로 문장 일치도 계산에서 뺐어요. 엔진만 나쁘다고 한 녹음이 많으면 녹음 품질 기준이 너무 엄격한 것이고, 선생님만 고른 녹음이 많으면 너무 느슨한 것입니다.
        </p>
      </Card>

      <Cases report={report} names={new Map(data.staff.map((x) => [x.user_id, x.name]))} />

      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-slate-900">내보내기</h3>
        <p className="text-sm text-slate-600">엑셀에서 열 수 있는 CSV 파일입니다. 녹음 파일까지 옮기려면 설정의 &lsquo;데이터 백업&rsquo;을 쓰세요.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => downloadBlob(recordingsCsv(data.items, data.assignments, data.staff), `시범평가_녹음별_${stamp()}.csv`)}>
            <Download className="w-4 h-4" /> 녹음별 CSV
          </Button>
          <Button variant="secondary" onClick={() => downloadBlob(wordsCsv(data.items, data.staff), `시범평가_단어별_${stamp()}.csv`)}>
            <Download className="w-4 h-4" /> 단어별 CSV
          </Button>
        </div>
      </Card>
    </div>
  );
}

function AgreementRow({ label, a }: { label: string; a: Agreement | null }) {
  return (
    <tr className="border-t border-slate-100">
      <td className="py-2 pr-3 font-semibold text-slate-700">{label}</td>
      <td className="py-2 px-2 text-right">{a?.n ?? 0}</td>
      <td className="py-2 px-2 text-right">{num(a?.spearman)}</td>
      <td className="py-2 px-2 text-right font-bold">{num(a?.qwk)}</td>
      <td className="py-2 px-2 text-right">{pct(a?.exact)}</td>
      <td className="py-2 px-2 text-right">{pct(a?.adjacent)}</td>
      <td className="py-2 pl-2 text-right">{a?.meanDiff === null || a?.meanDiff === undefined ? '–' : (a.meanDiff > 0 ? '+' : '') + a.meanDiff.toFixed(2)}</td>
    </tr>
  );
}

function SentenceSection({ report }: { report: PilotReport }) {
  const { engine, human, byTeacher, suggested } = report.sentence;
  const cutLabel = (cuts: number[]) => `A ${cuts[3]}+ · B ${cuts[2]}+ · C ${cuts[1]}+ · D ${cuts[0]}+`;
  return (
    <Card className="p-5 space-y-4">
      <div>
        <h3 className="font-bold text-slate-900">문장 점수: 엔진 등급 vs 선생님 판단</h3>
        <p className="text-xs text-slate-500">엔진 등급 A~E를 선생님 척도 5~1로 바꿔 비교합니다. 평균 차이가 +이면 앞쪽이 더 후합니다.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="text-left font-semibold pb-1">비교</th>
              <th className="text-right font-semibold pb-1 px-2">채점 수</th>
              <th className="text-right font-semibold pb-1 px-2">순위 상관</th>
              <th className="text-right font-semibold pb-1 px-2">가중 카파</th>
              <th className="text-right font-semibold pb-1 px-2">같은 등급</th>
              <th className="text-right font-semibold pb-1 px-2">한 단계 안</th>
              <th className="text-right font-semibold pb-1 pl-2">평균 차이</th>
            </tr>
          </thead>
          <tbody>
            <AgreementRow label="엔진 ↔ 선생님" a={engine} />
            <AgreementRow label="선생님 ↔ 선생님" a={human} />
          </tbody>
        </table>
      </div>

      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-slate-700">선생님 판단별 엔진 점수 분포</p>
        {byTeacher.map((row) => {
          const scale = TEACHER_SCALE.find((t) => t.value === row.level)!;
          return (
            <div key={row.level} className="flex items-center gap-3">
              <span className="w-44 shrink-0 text-xs font-semibold text-slate-600 truncate" title={scale.label}>
                {row.level} · {scale.label}
              </span>
              <div className="relative flex-1 h-6 rounded-md bg-slate-50 border border-slate-100">
                {CURRENT_CUTS.map((c) => (
                  <span key={c} className="absolute top-0 bottom-0 border-l border-dashed border-slate-300" style={{ left: `${c}%` }} />
                ))}
                {row.scores.map((s, i) => (
                  <span
                    key={i}
                    className="absolute w-2 h-2 rounded-full bg-indigo-500/60 -translate-x-1/2"
                    style={{ left: `${s}%`, top: `${4 + ((i * 7) % 12)}px` }}
                    title={`${s}점`}
                  />
                ))}
                {row.mean !== null && <span className="absolute top-0 bottom-0 w-0.5 bg-slate-900" style={{ left: `${row.mean}%` }} title={`평균 ${row.mean}점`} />}
              </div>
              <span className="w-24 shrink-0 text-right text-xs text-slate-500">{row.n ? `${row.n}개 · 평균 ${row.mean}` : '–'}</span>
            </div>
          );
        })}
        <div className="flex items-center gap-3">
          <span className="w-44 shrink-0" />
          <div className="relative flex-1 h-4 text-[10px] text-slate-400">
            {[0, ...CURRENT_CUTS, 100].map((c) => (
              <span key={c} className="absolute -translate-x-1/2" style={{ left: `${c}%` }}>
                {c}
              </span>
            ))}
          </div>
          <span className="w-24 shrink-0" />
        </div>
        <p className="text-xs text-slate-500">점선은 지금의 등급 경계(D 45 · C 65 · B 80 · A 90), 검은 선은 평균입니다. 위 줄로 갈수록 점이 오른쪽에 모여 있으면 엔진이 선생님과 같은 방향으로 점수를 줍니다.</p>
      </div>

      {suggested ? (
        <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3.5 text-sm text-indigo-900 space-y-1">
          <p className="font-bold">이 데이터에 가장 잘 맞는 등급 경계</p>
          <p>
            지금 {cutLabel(CURRENT_CUTS)} (같은 등급 {pct(engine.exact)}, 가중 카파 {num(engine.qwk)}) → 제안 {cutLabel(suggested.cuts)} (같은 등급 {pct(suggested.exact)}, 가중 카파{' '}
            {num(suggested.qwk)})
          </p>
          <p className="text-xs text-indigo-700">채점이 적을수록 제안이 들쭉날쭉합니다. 100개 이상 모인 뒤에 적용을 검토하세요. 적용은 개발 쪽에서 levels.ts를 바꾸는 방식입니다.</p>
        </div>
      ) : (
        <p className="text-xs text-slate-500">채점이 30개 이상 모이면 데이터에 맞는 등급 경계를 제안합니다.</p>
      )}
    </Card>
  );
}

function WordSection({ report }: { report: PilotReport }) {
  const w = report.words;
  const [all, setAll] = useState(false);
  const issues = all ? w.byIssue : w.byIssue.slice(0, 10);
  return (
    <Card className="p-5 space-y-4">
      <div>
        <h3 className="font-bold text-slate-900">단어 지적: 엔진이 &lsquo;확실하다&rsquo;고 한 지적 vs 선생님이 틀렸다고 들은 단어</h3>
        <p className="text-xs text-slate-500">학생에게 잘못된 지적을 주면 오히려 배우는 데 방해가 되므로, 지적 정확도를 가장 중요하게 봅니다.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="지적 정확도" value={pct(w.precision)} sub={`${w.tp} / ${w.tp + w.fp}`} />
        <Stat label="잡아낸 비율" value={pct(w.recall)} sub={`${w.tp} / ${w.tp + w.fn}`} />
        <Stat label="엔진 ↔ 선생님 카파" value={num(w.kappa)} sub={`단어 ${w.words}개`} />
        <Stat label="선생님 ↔ 선생님 카파" value={num(w.human?.kappa)} sub={w.human ? `둘 다 틀림 ${w.human.bothWrong} · 한 명만 ${w.human.oneWrong}` : '두 번째 채점 필요'} />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="text-left font-semibold pb-1">엔진 지적</th>
              <th className="text-right font-semibold pb-1 px-2">엔진 지적 수</th>
              <th className="text-right font-semibold pb-1 px-2">선생님도 틀림</th>
              <th className="text-left font-semibold pb-1 pl-3 w-48">정확도</th>
            </tr>
          </thead>
          <tbody>
            {w.byPriority.map((p) => (
              <PrecisionRow key={p.priority} label={<PriorityBadge priority={p.priority} />} flagged={p.flagged} agreed={p.agreed} strong />
            ))}
            {issues.map((i) => (
              <PrecisionRow key={i.key} label={<span className="text-slate-700">{i.title}</span>} flagged={i.flagged} agreed={i.agreed} />
            ))}
          </tbody>
        </table>
        {w.byIssue.length > 10 && (
          <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>
            {all ? '접기' : `지적 종류 ${w.byIssue.length - 10}개 더 보기`}
          </Button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 text-sm">
        <div className="rounded-xl border border-slate-200 p-3.5">
          <p className="font-bold text-slate-800">&lsquo;확실하지 않음&rsquo;으로 뺀 단어</p>
          <p className="text-slate-600 mt-1">
            {w.uncertain.n}개 중 선생님이 틀렸다고 한 것 {w.uncertain.markedWrong}개 ({pct(w.uncertain.n ? w.uncertain.markedWrong / w.uncertain.n : null)})
          </p>
          <p className="text-xs text-slate-500 mt-1">이 비율이 낮으면 점수에서 뺀 판단이 맞은 것이고, 높으면 엔진이 너무 조심스러운 것입니다.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3.5">
          <p className="font-bold text-slate-800">틀린 종류까지 일치</p>
          <p className="text-slate-600 mt-1">
            선생님이 종류를 고른 {w.kindMatch.n}개 중 엔진과 같은 종류 {w.kindMatch.same}개 ({pct(w.kindMatch.n ? w.kindMatch.same / w.kindMatch.n : null)})
          </p>
          <p className="text-xs text-slate-500 mt-1">단어는 맞게 잡았어도 이유(소리·모음 넣기·빠뜨림·강세)가 다르면 학생에게 엉뚱한 연습을 시킬 수 있어요.</p>
        </div>
      </div>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <p className="text-xl font-extrabold text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function PrecisionRow({ label, flagged, agreed, strong }: { label: React.ReactNode; flagged: number; agreed: number; strong?: boolean }) {
  const p = flagged ? agreed / flagged : null;
  return (
    <tr className={cx('border-t border-slate-100', strong && 'bg-slate-50/60')}>
      <td className="py-1.5 pr-3">{label}</td>
      <td className="py-1.5 px-2 text-right">{flagged}</td>
      <td className="py-1.5 px-2 text-right">{agreed}</td>
      <td className="py-1.5 pl-3">
        <div className="flex items-center gap-2">
          <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
            <div className={cx('h-full rounded-full', p === null ? '' : p >= 0.8 ? 'bg-emerald-500' : p >= 0.6 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${(p ?? 0) * 100}%` }} />
          </div>
          <span className="w-10 text-right text-xs font-semibold text-slate-600">{pct(p)}</span>
        </div>
      </td>
    </tr>
  );
}

function SentenceWords({ item, highlight }: { item: PilotItem; highlight: number }) {
  return (
    <span className="text-sm text-slate-700">
      {item.result.words.map((w, i) => (
        <span key={i}>
          {i > 0 && ' '}
          <span className={cx(i === highlight && 'rounded bg-amber-100 px-1 font-bold text-slate-900 ring-1 ring-amber-300')}>{w.text}</span>
        </span>
      ))}
    </span>
  );
}

function CaseShell({ item, children }: { item: PilotItem; children: React.ReactNode }) {
  const blob = useStorageBlob(item.attempt.audio_path);
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-2.5">
      <PlayButton blob={blob} size="sm" />
      <div className="flex-1 min-w-0 space-y-0.5">{children}</div>
      <span className="text-xs text-slate-400">
        {item.student?.name ?? ''} · {item.sentence ? `${item.sentence.ord}번` : ''}
      </span>
      <Button size="sm" variant="ghost" onClick={() => navigate(`/t/pilot/rate/${item.attempt.log_id}`)}>
        내 채점 열기
      </Button>
    </div>
  );
}

/** "박선생" for one teacher, "선생님 2명 모두" when every rater agreed. */
const whoSaid = (names: Map<string, string>, rater: string, raters: number) => (raters > 1 ? `선생님 ${raters}명 모두` : (names.get(rater) ?? '선생님'));

function WordCaseRow({ c, miss, names }: { c: WordCase; miss?: boolean; names: Map<string, string> }) {
  const sure = c.issues.filter((i) => !i.uncertain);
  return (
    <CaseShell item={c.item}>
      <SentenceWords item={c.item} highlight={c.word_index} />
      <p className="text-xs text-slate-500">
        {miss ? (
          <>
            {whoSaid(names, c.rating.rater_id, c.raters)}: 틀림{c.teacherKind && ` (${RATING_KIND_LABEL[c.teacherKind]})`} · 엔진:{' '}
            {c.issues.length ? `확실하지 않음 – ${c.issues.map((i) => i.title).join(', ')}` : '지적 없음'} · 단어 점수 {c.item.result.words[c.word_index]?.score}
          </>
        ) : (
          <>
            엔진: {sure.map((i) => `P${i.priority} ${i.title}`).join(', ')} · {whoSaid(names, c.rating.rater_id, c.raters)}: 맞게 들림
          </>
        )}
      </p>
    </CaseShell>
  );
}

function GapRow({ g, names }: { g: GapCase; names: Map<string, string> }) {
  return (
    <CaseShell item={g.item}>
      <p className="text-sm text-slate-700">{g.item.sentence?.text}</p>
      <p className="text-xs text-slate-500">
        엔진 {g.engineScore}점(척도 {g.engineLevel}) · {names.get(g.rating.rater_id) ?? '선생님'} {g.teacher} ({TEACHER_SCALE.find((t) => t.value === g.teacher)?.label})
      </p>
    </CaseShell>
  );
}

function Cases({ report, names }: { report: PilotReport; names: Map<string, string> }) {
  const [tab, setTab] = useState<'fa' | 'miss' | 'gap'>('fa');
  const [limit, setLimit] = useState(8);
  const { falseAlarms, misses, gaps } = report.cases;
  const tabs = [
    { id: 'fa' as const, label: '엔진이 잘못 지적', n: falseAlarms.length },
    { id: 'miss' as const, label: '엔진이 놓침', n: misses.length },
    { id: 'gap' as const, label: '등급 차이 2단계 이상', n: gaps.length },
  ];
  const list = tab === 'fa' ? falseAlarms : tab === 'miss' ? misses : gaps;
  return (
    <Card className="p-5 space-y-3">
      <div>
        <h3 className="font-bold text-slate-900">다시 들어볼 사례</h3>
        <p className="text-xs text-slate-500">엔진 기준을 고칠 때 근거가 되는 녹음입니다. 1단계 지적부터 보여 줍니다.</p>
      </div>
      <div className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setLimit(8);
            }}
            className={cx('px-3 py-1.5 rounded-lg text-sm font-semibold', tab === t.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
          >
            {t.label} {t.n}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-slate-400 py-3">해당하는 녹음이 없어요.</p>
      ) : (
        <div>
          {tab === 'gap'
            ? gaps.slice(0, limit).map((g) => <GapRow key={g.item.attempt.log_id} g={g} names={names} />)
            : (list as WordCase[]).slice(0, limit).map((c) => <WordCaseRow key={`${c.item.attempt.log_id}:${c.word_index}`} c={c} miss={tab === 'miss'} names={names} />)}
          {list.length > limit && (
            <Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + 8)}>
              <ChevronRight className="w-3.5 h-3.5" /> 더 보기 ({list.length - limit}개 남음)
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

// ───────────── blind rating
function RateScreen({ logId }: { logId?: string }) {
  const [scope] = useScope();
  const data = useLiveQuery(() => loadPilot(scope), [scope]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [hideNames, setHideNames] = useState(true);
  const [autoplay, setAutoplay] = useState(false);
  const me = currentUserId();

  const queue = useMemo(
    () => (data ? shuffleFor(me, latestPerSentence(data.items)).filter((it) => !it.ratings.some((r) => r.rater_id === me)) : []),
    [data, me],
  );
  if (!data) return <p className="text-sm text-slate-500">불러오는 중…</p>;

  const mine = data.items.filter((it) => it.ratings.some((r) => r.rater_id === me)).length;
  const editing = logId ? (data.items.find((it) => it.attempt.log_id === logId) ?? null) : null;
  const current = editing ?? queue.find((it) => !skipped.has(it.attempt.log_id)) ?? null;
  const total = mine + queue.length;

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => navigate('/t/pilot')} className="flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="w-4 h-4" /> 시범 평가
        </button>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">
          <input type="checkbox" checked={hideNames} onChange={(e) => setHideNames(e.target.checked)} className="accent-indigo-600" />
          <EyeOff className="w-4 h-4" /> 학생 이름 가리기
        </label>
      </div>
      {!editing && (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-bold text-slate-800">
              내 채점 {mine} / {total}
            </span>
            <span className="text-slate-500">
              남은 녹음 {queue.length}개{skipped.size > 0 && ` (건너뜀 ${skipped.size})`}
            </span>
          </div>
          <ProgressBar value={total ? mine / total : 0} />
        </div>
      )}

      {current ? (
        <RatingCard
          key={current.attempt.log_id}
          item={current}
          editing={!!editing}
          hideName={hideNames}
          autoplay={autoplay}
          onSaved={() => {
            setAutoplay(true);
            if (editing) navigate('/t/pilot');
          }}
          onSkip={() => setSkipped((s) => new Set(s).add(current.attempt.log_id))}
        />
      ) : (
        <EmptyState
          title={queue.length ? '건너뛴 녹음만 남았어요' : '채점할 녹음을 모두 들었어요'}
          body={queue.length ? '건너뛴 녹음을 다시 들어 보거나, 결과 화면으로 돌아가세요.' : '수고하셨어요. 결과 화면에서 엔진과 비교해 보세요.'}
          action={
            <div className="flex justify-center gap-2">
              {skipped.size > 0 && (
                <Button variant="secondary" onClick={() => setSkipped(new Set())}>
                  건너뛴 녹음 다시 듣기
                </Button>
              )}
              <Button onClick={() => navigate('/t/pilot')}>결과 보기</Button>
            </div>
          }
        />
      )}
    </div>
  );
}

function RatingCard({
  item,
  editing,
  hideName,
  autoplay,
  onSaved,
  onSkip,
}: {
  item: PilotItem;
  editing: boolean;
  hideName: boolean;
  autoplay: boolean;
  onSaved: () => void;
  onSkip: () => void;
}) {
  const me = currentUserId();
  const existing = item.ratings.find((r) => r.rater_id === me) ?? null;
  const [score, setScore] = useState<number | null>(existing?.intelligibility ?? null);
  const [marks, setMarks] = useState<Map<number, RatingWordKind | null>>(() => new Map(existing?.word_marks.map((m) => [m.word_index, m.kind]) ?? []));
  const [unusable, setUnusable] = useState(existing?.unusable ?? false);
  const [note, setNote] = useState(existing?.note ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const startedAt = useRef(Date.now());

  const blob = useStorageBlob(item.attempt.audio_path);
  const url = useObjectUrl(blob);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const native = useSentenceAudio(item.sentence);
  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      a.currentTime = 0;
      void a.play();
    } else a.pause();
  };

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      await saveRating({
        log_id: item.attempt.log_id,
        intelligibility: score,
        word_marks: [...marks].map(([word_index, kind]) => ({ word_index, kind })),
        unusable,
        note,
        seconds: Math.round((Date.now() - startedAt.current) / 1000),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했습니다.');
      setSaving(false);
    }
  };

  // Keyboard: Space = play, 1–5 = score, Enter = save.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (/^[1-5]$/.test(e.key)) {
        setUnusable(false);
        setScore(Number(e.key));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleWord = (i: number) =>
    setMarks((m) => {
      const next = new Map(m);
      if (next.has(i)) next.delete(i);
      else next.set(i, null);
      return next;
    });
  const setKind = (i: number, kind: RatingWordKind) =>
    setMarks((m) => {
      const next = new Map(m);
      next.set(i, next.get(i) === kind ? null : kind);
      return next;
    });

  const text = item.sentence?.text ?? item.result.words.map((w) => w.text).join(' ');
  const matches = [...text.matchAll(WORD_RE)];
  const aligned = matches.length === item.result.words.length;
  const wordButton = (i: number, label: string) => (
    <button
      key={i}
      type="button"
      disabled={unusable}
      onClick={() => toggleWord(i)}
      className={cx(
        'rounded-md px-1 -mx-0.5 font-semibold transition-colors disabled:opacity-40',
        marks.has(i) ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300' : 'hover:bg-slate-100',
      )}
    >
      {label}
    </button>
  );
  const parts: React.ReactNode[] = [];
  if (aligned) {
    let cursor = 0;
    matches.forEach((m, i) => {
      const start = m.index ?? 0;
      if (start > cursor) parts.push(<span key={`t${i}`}>{text.slice(cursor, start)}</span>);
      parts.push(wordButton(i, m[0]));
      cursor = start + m[0].length;
    });
    if (cursor < text.length) parts.push(<span key="tail">{text.slice(cursor)}</span>);
  } else {
    item.result.words.forEach((w, i) => parts.push(<span key={i} className="mr-1">{wordButton(i, w.text)}</span>));
  }

  return (
    <Card className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-bold text-slate-700">
          {hideName ? `녹음 ${item.attempt.log_id.slice(0, 4).toUpperCase()}` : `${item.student?.name ?? ''} ${item.student?.grade ?? ''}`}
          <span className="ml-2 font-medium text-slate-400">{item.sentence ? `${item.sentence.ord}번 문장` : ''}</span>
        </span>
        {editing && existing && <Badge tone="indigo">채점한 녹음 고치는 중</Badge>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {url && (
          <audio ref={audioRef} src={url} autoPlay={autoplay} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
        )}
        <Button onClick={togglePlay} disabled={!url} className="h-12 px-5 text-base">
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />} 학생 녹음 듣기
        </Button>
        <PlayButton blob={native.blob} label="원어민" size="sm" />
        <span className="text-xs text-slate-400">단축키: Space 듣기 · 1~5 점수 · Enter 저장</span>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-bold text-slate-800">1. 처음 듣는 원어민이라면 얼마나 쉽게 알아들을까요?</p>
        <div className="grid gap-2 sm:grid-cols-5">
          {TEACHER_SCALE.map((t) => (
            <button
              key={t.value}
              type="button"
              disabled={unusable}
              onClick={() => setScore(t.value)}
              className={cx(
                'rounded-xl border p-2.5 text-left transition-colors disabled:opacity-40',
                score === t.value ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-200 hover:bg-slate-50',
              )}
            >
              <span className="block text-lg font-extrabold text-slate-900">{t.value}</span>
              <span className="block text-xs font-semibold text-slate-700 leading-snug">{t.label}</span>
              <span className="block text-[11px] text-slate-500 leading-snug mt-0.5">{t.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-bold text-slate-800">2. 틀리게 들린 단어를 누르세요 (없으면 넘어가세요)</p>
        <p className="text-xl sm:text-2xl leading-relaxed text-slate-800">{parts}</p>
        {marks.size > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-slate-500">어떻게 틀렸는지 고르면 엔진이 이유까지 맞혔는지 볼 수 있어요 (선택).</p>
            {[...marks.keys()].sort((a, b) => a - b).map((i) => (
              <div key={i} className="flex flex-wrap items-center gap-1.5">
                <span className="w-24 text-sm font-bold text-rose-700 truncate">{item.result.words[i]?.text}</span>
                {(Object.keys(RATING_KIND_LABEL) as RatingWordKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(i, k)}
                    className={cx(
                      'px-2 py-0.5 rounded-full border text-xs font-semibold',
                      marks.get(i) === k ? 'border-rose-400 bg-rose-100 text-rose-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {RATING_KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={unusable} onChange={(e) => setUnusable(e.target.checked)} className="accent-rose-600" />
          <CircleAlert className="w-4 h-4 text-rose-500" /> 평가할 수 없는 녹음이에요 (소리가 안 들림 · 잡음 · 다른 문장)
        </label>
        <textarea className={cx(inputClass, 'h-16')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모 (선택): 예) th가 s로 들림, 끝을 흐림" />
      </div>

      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {editing ? (
          <Button
            variant="danger"
            disabled={!existing}
            onClick={async () => {
              await deleteMyRating(item.attempt.log_id);
              navigate('/t/pilot');
            }}
          >
            <Trash2 className="w-4 h-4" /> 내 채점 지우기
          </Button>
        ) : (
          <Button variant="ghost" onClick={onSkip}>
            <SkipForward className="w-4 h-4" /> 건너뛰기
          </Button>
        )}
        <Button onClick={() => void save()} disabled={saving || (!unusable && score === null)}>
          {editing ? '저장' : '저장하고 다음'}
        </Button>
      </div>
    </Card>
  );
}
