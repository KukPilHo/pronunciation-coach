import { db } from './local/db';
import type { Grade } from './types';

/** Demo sign-ins shown on the login screen. Remove before real use. */
export const DEMO_ACCOUNTS: { kind: 'staff' | 'student'; name: string; login: string; password: string; grade?: Grade }[] = [
  { kind: 'staff', name: '김선생', login: 'teacher', password: 'demo1234' },
  { kind: 'student', name: '이서준', login: 'seojun', password: 'demo1234', grade: '초5' },
  { kind: 'student', name: '박하은', login: 'haeun', password: 'demo1234', grade: '중2' },
  { kind: 'student', name: '최민재', login: 'minjae', password: 'demo1234', grade: '고1' },
];

/** Fixed demo academy id (the real one comes from 학원관리 academies). */
export const DEMO_ACADEMY_ID = '00000000-0000-4000-8000-0000000d4c01';

export const SAMPLE_TITLE = 'The Hare and the Tortoise (샘플)';
const SAMPLE: [string, string][] = [
  ['A hare was very proud of how fast he could run.', '토끼는 자기가 얼마나 빨리 달릴 수 있는지 무척 자랑스러워했어요.'],
  ['He laughed at the tortoise for being so slow.', '토끼는 거북이가 너무 느리다고 비웃었어요.'],
  ['"Let us have a race," said the tortoise with a quiet smile.', '"우리 경주를 하자." 거북이가 조용히 웃으며 말했어요.'],
  ['The hare thought this was a very funny idea.', '토끼는 그것이 아주 우스운 생각이라고 여겼어요.'],
  ['The race began, and the hare ran far ahead through the valley.', '경주가 시작되자 토끼는 골짜기를 지나 멀리 앞서 달려갔어요.'],
  ['Feeling sure that he would win, he lay down under a tree to rest.', '이길 거라고 확신한 토끼는 나무 아래에 누워 쉬었어요.'],
  ['Soon he fell fast asleep in the warm afternoon sun.', '곧 토끼는 따뜻한 오후 햇살 아래에서 깊이 잠들었어요.'],
  ['The tortoise walked on, one careful step after another.', '거북이는 한 걸음 한 걸음 조심스럽게 계속 걸었어요.'],
  ['He never stopped, and he never looked back.', '거북이는 한 번도 멈추지 않았고, 뒤돌아보지도 않았어요.'],
  ['When the hare woke up, the tortoise was already near the finish line.', '토끼가 잠에서 깼을 때, 거북이는 이미 결승선 가까이에 있었어요.'],
  ['The hare ran as fast as he could, but it was too late.', '토끼는 있는 힘껏 달렸지만 너무 늦었어요.'],
  ['Slow and steady wins the race.', '느려도 꾸준하면 경주에서 이깁니다.'],
];

let seeding: Promise<void> | null = null;

/** First launch only: demo academy, one class, accounts, a sample text and assignment. */
export function ensureSeed(): Promise<void> {
  seeding ??= (async () => {
    if ((await db.academies.count()) > 0) return;
    const t = new Date().toISOString();
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
    const academy_id = DEMO_ACADEMY_ID;
    const teacherId = crypto.randomUUID();
    const classId = crypto.randomUUID();
    const textId = crypto.randomUUID();
    const assignmentId = crypto.randomUUID();
    const students = DEMO_ACCOUNTS.filter((a) => a.kind === 'student').map((a) => ({ ...a, id: crypto.randomUUID(), user_id: crypto.randomUUID() }));

    await db.transaction('rw', db.tables, async () => {
      await db.academies.add({ id: academy_id, name: '대치써밋 (데모)', slug: 'daechi-summit-demo', timezone: 'Asia/Seoul', created_at: t });
      // staff
      await db.demo_auth_users.add({ id: teacherId, login: 'teacher', password: 'demo1234', kind: 'staff' });
      await db.profiles.add({ id: teacherId, name: '김선생', phone: null, created_at: t, updated_at: t });
      await db.academy_memberships.add({ academy_id, user_id: teacherId, role: 'admin', is_owner: true, created_at: t, updated_at: t });
      // class + students (학원관리 규칙: 학생은 반을 골라야 등록된다)
      await db.classes.add({ id: classId, academy_id, name: '데모반', class_type: 'regular', is_archived: false, created_at: t, created_by: teacherId });
      for (const s of students) {
        await db.students.add({
          id: s.id,
          academy_id,
          name: s.name,
          grade: s.grade ?? null,
          school_name: null,
          status: 'active',
          registered_on: day(0),
          memo: '',
          created_at: t,
          created_by: teacherId,
          updated_at: t,
          version: 1,
        });
        await db.class_members.add({ class_id: classId, student_id: s.id, academy_id, joined_at: t });
        await db.demo_auth_users.add({ id: s.user_id, login: s.login, password: s.password, kind: 'student' });
        await db.student_accounts.add({ student_id: s.id, academy_id, user_id: s.user_id, login_id: s.login, created_at: t, created_by: teacherId });
      }
      // sample text + assignment for the whole class
      await db.pron_texts.add({
        id: textId,
        academy_id,
        title: SAMPLE_TITLE,
        is_archived: false,
        created_at: t,
        created_by: teacherId,
        updated_at: t,
        updated_by: teacherId,
        version: 1,
      });
      await db.pron_sentences.bulkAdd(
        SAMPLE.map(([text, translation], i) => ({
          id: crypto.randomUUID(),
          academy_id,
          text_id: textId,
          ord: i + 1,
          text,
          translation,
          audio_id: null,
          reference: null,
          updated_at: t,
          updated_by: teacherId,
          version: 1,
        })),
      );
      await db.pron_assignments.add({
        id: assignmentId,
        academy_id,
        text_id: textId,
        class_id: classId,
        title: '1회차: The Hare and the Tortoise',
        from_ord: 1,
        to_ord: SAMPLE.length,
        due_on: day(3),
        created_at: t,
        created_by: teacherId,
        updated_at: t,
        version: 1,
      });
      await db.pron_assignment_students.bulkAdd(students.map((s) => ({ assignment_id: assignmentId, student_id: s.id, academy_id })));
    });
  })();
  return seeding;
}
