# 대치써밋 발음 코치 (데모)

영어 원문을 올리면 문장별 원어민 음원을 만들고, 학생이 따라 읽은 녹음을 소리(음소) 단위로 분석하는 학원용 도구입니다. 기존 단어장 앱(상위 폴더)과는 독립된 별도 앱입니다.

## 실행

```bash
npm install
npm run dev
```

Chrome에서 `http://localhost:3100` 을 엽니다. 로그인 화면의 데모 계정 버튼으로 선생님·학생 화면에 들어갈 수 있습니다 (계정은 `src/data/seed.ts`).

마이크 녹음은 `localhost` 또는 HTTPS 주소에서만 동작합니다.

## 데모 버전의 범위

- 모든 데이터(원문, 음원, 녹음, 점수, 계정)는 **이 브라우저의 IndexedDB**에만 저장됩니다. 기기 간 공유가 없고, 비밀번호도 평문입니다.
- 서버 DB로 옮길 때는 `src/data/repo.ts` 한 파일만 다시 구현하면 됩니다. 화면은 이 파일의 함수만 호출합니다.

## 학원관리 시스템 호환 (v0.2, 진행 중)

- 데이터 형식은 학원관리 시스템 v1.0.0의 DB 표·API와 같은 모양입니다 (`snake_case`, uuid, 학년 값, 반 필수 등록).
- 녹음 한 번은 학원관리의 `speaking_logs` 한 행이고, 분석 요약은 `speaking_assessments`(1~5점)에도 남습니다.
- 설계: [docs/ams-compat.md](docs/ams-compat.md) · DB 초안: [supabase/pron_v0_2_draft.sql](supabase/pron_v0_2_draft.sql) (아직 실행 전)
- 브라우저 저장소 이름이 `pronunciation-coach-v2`로 바뀌어, v0.1 데모에서 남긴 기록은 보이지 않습니다.

## 구조

| 위치 | 역할 |
|---|---|
| `src/engine/` | 발음 분석. `types.ts`의 `AssessmentResult`가 모든 엔진의 공통 결과 형식 |
| `src/engine/w2v.ts`, `score.ts`, `align.ts`, `g2p.ts` | 오픈소스 엔진: wav2vec2 음소 인식 모델 + eSpeak 발음 변환 + CTC 강제 정렬 |
| `src/engine/azure.ts` | Azure 발음 평가 어댑터 (**실제 키로 미검증**) |
| `src/engine/feedback.ts`, `phonemes.ts` | 규칙 기반 한국어 코칭 문구, 한국인이 자주 혼동하는 소리 쌍 |
| `src/tts/` | 원어민 음원: Kokoro(오픈소스, 브라우저) 또는 Azure Neural TTS (**미검증**) |
| `src/data/` | 학원관리 호환 데이터 형식(`types.ts`), 화면용 데이터 함수(`repo.ts`), 브라우저 저장(`local/`), 데모 학원·반·계정과 샘플 원문(`seed.ts`) |
| `src/pages/teacher/` | 원문, 과제, 결과·코멘트, 학생, 설정 |
| `src/pages/student/` | 과제 목록, 연습·분석 화면 |

## 분석 엔진

- 모델: `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX` (q4, 약 240MB, 처음 한 번 내려받아 브라우저에 저장)
- 음성 합성: `onnx-community/Kokoro-82M-v1.0-ONNX` (q8, 약 90MB)
- 점수: 정확도 60%, 유창성 15%, 완성도 15%, 강세·리듬 10% (`score.ts`의 `CAL`)
- 각 음소의 원시 확률(`p`, `alt`, `altP`)을 결과에 함께 저장하므로, 기준을 바꿔도 녹음을 다시 분석하지 않고 재채점할 수 있습니다.

엔진만 따로 시험하려면:

```bash
npx tsx scripts/engine-test.ts
```

원어민 음성과 일부러 틀리게 읽은 합성 음성으로 점수를 출력합니다.

## 알려진 한계

- 점수 기준(`CAL`)은 합성 음성으로만 맞췄습니다. 실제 학생 녹음과 선생님 평가로 보정해야 합니다.
- 강세·리듬 점수는 소리 크기와 길이만 보는 초기 버전입니다 (억양은 아직 보지 않음).
- 240MB 모델은 휴대폰 브라우저에는 무겁습니다. 휴대폰 사용은 서버에서 엔진을 돌리거나 Azure로 전환하는 것을 전제로 합니다.
- 한국어 자동 번역은 데스크톱 Chrome의 내장 번역 기능에 의존하며, 동작하지 않는 환경에서는 직접 입력합니다.
