// CSV files for checking the pilot in a spreadsheet or re-calibrating offline.
// UTF-8 with BOM so Excel opens Korean correctly.
import type { StaffMember } from '../data/repo';
import type { Assignment } from '../data/types';
import { levelFor } from '../engine/levels';
import { engineIssues, engineLevel, RATING_KIND_LABEL, wordFlags, type PilotItem } from './analysis';
import { PILOT_TARGETS, pilotSentence } from './set';

function csv(rows: (string | number | null | undefined)[][]): Blob {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const stamp = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16).replace(/[-: ]/g, '');

/** One row per teacher rating (unrated recordings get one row with empty teacher columns). */
export function recordingsCsv(items: PilotItem[], assignments: Assignment[], staff: StaffMember[]): Blob {
  const aTitle = new Map(assignments.map((a) => [a.id, a.title]));
  const tName = new Map(staff.map((s) => [s.user_id, s.name]));
  const rows: (string | number | null)[][] = [
    [
      'log_id', '녹음일시', '학생', '학년', '과제', '문장번호', '문장', '시범평가_목표',
      '엔진버전', '엔진_전달력', '엔진_등급', '엔진_등급(1-5)', '소리정확도', '끊김없이읽기', '빠짐없이읽기', '강세억양',
      '녹음상태', '신호대잡음(dB)', '확실한지적_수', '확실한지적', '불확실한단어_수',
      '선생님', '선생님_알아듣기(1-5)', '평가불가', '선생님_틀린단어', '선생님_메모', '채점시간(초)',
    ],
  ];
  for (const it of items) {
    const r = it.result;
    const s = r.scores;
    const pilot = pilotSentence(it.sentence?.text);
    const sure = engineIssues(r).filter((i) => !i.uncertain);
    const base = [
      it.attempt.log_id,
      it.attempt.recorded_at,
      it.student?.name ?? '',
      it.student?.grade ?? '',
      aTitle.get(it.attempt.assignment_id) ?? '',
      it.sentence?.ord ?? '',
      it.sentence?.text ?? '',
      pilot ? pilot.targets.map((t) => PILOT_TARGETS[t]).join(' / ') : '',
      r.engineVersion,
      s.overall,
      levelFor(s.overall).grade,
      engineLevel(s.overall),
      s.accuracy,
      s.fluency,
      s.completeness,
      s.prosody,
      r.quality?.level ?? '',
      r.quality ? Math.round(r.quality.snrDb) : '',
      sure.length,
      sure.map((i) => `P${i.priority} ${i.title} [${i.words.map((w) => r.words[w]?.text).join(' ')}]`).join(' / '),
      r.words.filter((w) => w.uncertain).length,
    ];
    if (!it.ratings.length) rows.push([...base, '', '', '', '', '', '']);
    for (const rt of it.ratings)
      rows.push([
        ...base,
        tName.get(rt.rater_id) ?? rt.rater_id,
        rt.intelligibility,
        rt.unusable ? 1 : 0,
        rt.word_marks.map((m) => `${r.words[m.word_index]?.text ?? m.word_index}${m.kind ? `(${RATING_KIND_LABEL[m.kind]})` : ''}`).join(' '),
        rt.note,
        rt.seconds,
      ]);
  }
  return csv(rows);
}

/** One row per word per usable rating: engine flag vs teacher mark. */
export function wordsCsv(items: PilotItem[], staff: StaffMember[]): Blob {
  const tName = new Map(staff.map((s) => [s.user_id, s.name]));
  const rows: (string | number | null)[][] = [
    ['log_id', '선생님', '문장번호', '단어번호', '단어', '시범평가_목표단어', '엔진판정', '엔진지적', '엔진_우선순위', '단어점수', '선생님_틀림', '선생님_종류'],
  ];
  for (const it of items) {
    const flags = wordFlags(it.result);
    const pilot = pilotSentence(it.sentence?.text);
    const targetWords = new Set(pilot?.words.map((w) => w.toLowerCase()) ?? []);
    for (const rt of it.ratings) {
      if (rt.unusable) continue;
      const marks = new Map(rt.word_marks.map((m) => [m.word_index, m.kind]));
      it.result.words.forEach((w, wi) => {
        const f = flags.get(wi);
        const sure = f?.issues.filter((i) => !i.uncertain) ?? [];
        rows.push([
          it.attempt.log_id,
          tName.get(rt.rater_id) ?? rt.rater_id,
          it.sentence?.ord ?? '',
          wi,
          w.text,
          targetWords.has(w.text.toLowerCase()) ? 1 : 0,
          f?.certain ? '확실' : f ? '불확실' : '없음',
          (f?.issues ?? []).map((i) => i.title).join(' / '),
          sure.length ? Math.min(...sure.map((i) => i.priority)) : '',
          w.score,
          marks.has(wi) ? 1 : 0,
          marks.get(wi) ? RATING_KIND_LABEL[marks.get(wi)!] : '',
        ]);
      });
    }
  }
  return csv(rows);
}
