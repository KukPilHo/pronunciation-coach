import { db } from './db';
import { createAssignment, createText, listSentences } from './repo';
import type { User } from './types';

/** Demo accounts shown on the login screen. Remove before real use. */
export const DEMO_ACCOUNTS = [
  { role: 'teacher' as const, name: '김선생', loginId: 'teacher', password: 'demo1234' },
  { role: 'student' as const, name: '이서준', loginId: 'seojun', password: 'demo1234', grade: '초5' },
  { role: 'student' as const, name: '박하은', loginId: 'haeun', password: 'demo1234', grade: '중2' },
  { role: 'student' as const, name: '최민재', loginId: 'minjae', password: 'demo1234', grade: '고1' },
];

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

/** First launch only: create demo accounts and one sample text + assignment. */
export function ensureSeed(): Promise<void> {
  seeding ??= (async () => {
    if ((await db.users.count()) > 0) return;
    const users: User[] = DEMO_ACCOUNTS.map((a) => ({ ...a, id: crypto.randomUUID(), createdAt: Date.now() }));
    await db.users.bulkAdd(users);
    const teacher = users[0];
    const text = await createText(
      SAMPLE_TITLE,
      SAMPLE.map((s) => s[0]).join('\n'),
      teacher.id,
      SAMPLE.map((s) => s[1]),
    );
    const sentences = await listSentences(text.id);
    await createAssignment({
      textId: text.id,
      title: '1회차: The Hare and the Tortoise',
      fromOrder: 1,
      toOrder: sentences.length,
      studentIds: users.filter((u) => u.role === 'student').map((u) => u.id),
      dueAt: Date.now() + 3 * 24 * 3600 * 1000,
      createdBy: teacher.id,
    });
  })();
  return seeding;
}
