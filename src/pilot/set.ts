// Pilot evaluation sentence set: every student reads the same 20 sentences so
// engine scores can be compared with teachers' ears (docs/pilot-protocol.md).
// Each sentence targets the Korean-speaker errors the engine claims to detect,
// plus one plain storybook sentence. Pure data: also imported by
// scripts/generate-pilot-audio.ts (Node), so keep it free of browser imports.

export const PILOT_TITLE = '시범 평가 세트 v1 (엔진 점검용)';
export const PILOT_ASSIGNMENT_TITLE = '시범 평가: 발음 엔진 점검 (20문장)';

export const PILOT_TARGETS = {
  'v-b': 'v ↔ b',
  'f-p': 'f ↔ p',
  'r-l': 'r ↔ l',
  er: 'er 소리 (girl, bird)',
  w: 'w 소리 (wood, woman)',
  epenthesis: '자음 뒤 모음 넣기 (big → 비그)',
  nasal: '받침 콧소리 (pick me → 핑 미)',
  th: 'th 소리',
  vowel: '모음 구별 (bad / bed)',
  z: 'z 소리 (zoo → 주)',
  stress: '강세 위치',
  natural: '일반 원서 문장',
} as const;
export type PilotTarget = keyof typeof PILOT_TARGETS;

export type PilotPart = '기본' | '중급' | '고급';

export interface PilotSentence {
  text: string;
  ko: string;
  part: PilotPart;
  targets: PilotTarget[];
  /** Words that carry the targets (for teachers and the CSV, never shown while rating). */
  words: string[];
}

export const PILOT_SET: PilotSentence[] = [
  // 기본 (초등 저학년은 여기까지)
  { text: 'I have a very big van.', ko: '나에게는 아주 큰 승합차가 있어요.', part: '기본', targets: ['v-b', 'epenthesis'], words: ['have', 'very', 'van', 'big'] },
  { text: 'Five funny fish swim fast.', ko: '웃긴 물고기 다섯 마리가 빠르게 헤엄쳐요.', part: '기본', targets: ['f-p'], words: ['Five', 'funny', 'fish', 'fast'] },
  { text: 'Lily and Rory run along the river.', ko: '릴리와 로리가 강을 따라 달려요.', part: '기본', targets: ['r-l'], words: ['Lily', 'Rory', 'run', 'along', 'river'] },
  { text: 'The girl saw her first bird.', ko: '그 소녀는 처음으로 새 한 마리를 봤어요.', part: '기본', targets: ['er'], words: ['girl', 'her', 'first', 'bird'] },
  { text: 'The woman would like a wool hat.', ko: '그 여자는 털모자를 갖고 싶어 해요.', part: '기본', targets: ['w'], words: ['woman', 'would', 'wool'] },
  { text: 'I like milk and cake.', ko: '나는 우유와 케이크를 좋아해요.', part: '기본', targets: ['epenthesis'], words: ['like', 'milk', 'cake'] },
  { text: 'Stop now and pick me up.', ko: '이제 그만하고 나를 데리러 와.', part: '기본', targets: ['nasal'], words: ['Stop', 'pick'] },
  { text: 'Thank you for these three things.', ko: '이 세 가지 물건 고마워요.', part: '기본', targets: ['th'], words: ['Thank', 'these', 'three', 'things'] },
  { text: 'The bad dog sat on the bed.', ko: '나쁜 개가 침대 위에 앉았어요.', part: '기본', targets: ['vowel'], words: ['bad', 'bed'] },
  { text: 'The zebra is at the zoo.', ko: '얼룩말은 동물원에 있어요.', part: '기본', targets: ['z'], words: ['zebra', 'zoo'] },
  // 중급
  { text: 'Her brother works at a big bank near the river.', ko: '그녀의 오빠는 강 근처의 큰 은행에서 일해요.', part: '중급', targets: ['er', 'nasal', 'epenthesis', 'r-l'], words: ['Her', 'works', 'big', 'bank', 'river'] },
  { text: 'We walked through the woods with Will.', ko: '우리는 윌과 함께 숲을 걸어서 지나갔어요.', part: '중급', targets: ['w', 'epenthesis'], words: ['walked', 'woods', 'Will'] },
  { text: 'Please read the letter slowly and clearly.', ko: '편지를 천천히, 또박또박 읽어 주세요.', part: '중급', targets: ['r-l'], words: ['read', 'letter', 'slowly', 'clearly'] },
  { text: 'The vet gives my puppy a vitamin every evening.', ko: '수의사 선생님은 매일 저녁 내 강아지에게 비타민을 줘요.', part: '중급', targets: ['v-b'], words: ['vet', 'gives', 'vitamin', 'every', 'evening'] },
  { text: 'I put the black desk lamp back on the shelf.', ko: '나는 검은 책상 전등을 다시 선반 위에 올려놓았어요.', part: '중급', targets: ['epenthesis'], words: ['black', 'desk', 'lamp', 'back', 'shelf'] },
  // 고급
  { text: 'The professor offered a fair and valuable perspective.', ko: '교수님은 공정하고 가치 있는 관점을 제시했어요.', part: '고급', targets: ['f-p', 'v-b', 'stress'], words: ['professor', 'offered', 'fair', 'valuable', 'perspective'] },
  { text: "Her early work earned her the world's attention.", ko: '그녀의 초기 작품은 세계의 주목을 받았어요.', part: '고급', targets: ['er'], words: ['Her', 'early', 'work', 'earned', "world's"] },
  { text: 'The rural library will reopen in February.', ko: '그 시골 도서관은 2월에 다시 문을 열 거예요.', part: '고급', targets: ['r-l'], words: ['rural', 'library', 'reopen', 'February'] },
  { text: 'Photography is different from taking a photograph.', ko: '사진 촬영 기술은 사진 한 장을 찍는 것과 달라요.', part: '고급', targets: ['stress'], words: ['Photography', 'photograph', 'different'] },
  { text: 'The old man walked slowly to the window and looked outside.', ko: '노인은 천천히 창가로 걸어가 밖을 내다봤어요.', part: '고급', targets: ['natural', 'epenthesis'], words: ['walked', 'window', 'looked'] },
];

/** Pilot sentence by its text (null for sentences outside the set). */
export function pilotSentence(text: string | undefined): PilotSentence | null {
  if (!text) return null;
  return PILOT_SET.find((s) => s.text === text.trim()) ?? null;
}
