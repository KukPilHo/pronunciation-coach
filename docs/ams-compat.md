# 학원관리 시스템 호환 설계 (v0.2)

기준: 학원관리 시스템 `v1.0.0` (`~/Documents/academy_management_backups/v1.0.0`, 2026-12-07)
상태: 1단계(호환 설계) 진행 중. DB 초안은 [`supabase/pron_v0_2_draft.sql`](../supabase/pron_v0_2_draft.sql), 아직 어디에도 실행하지 않았다.

## 1. 목표와 단계

| 단계 | 내용 | 발음 코치 쪽 | 학원관리 쪽 |
|---|---|---|---|
| **1. 호환 설계 (지금)** | 데이터 모양·ID·필드 이름을 학원관리와 같게 | 저장 계층을 학원관리 표 모양으로 바꿈. 저장은 아직 브라우저 | 변경 없음 |
| 2. 같은 DB | 학원관리 Supabase에 `pron_` 표 추가, 학생·반은 학원관리 것을 읽음 | `src/data/local/` 대신 서버 구현으로 교체 | 마이그레이션 1개, FastAPI 라우터 1개, 학생 계정 |
| 3. 병합 | 학원관리 앱 안으로 화면 이전 | 화면을 `features/pronunciation`으로 옮김 | 메뉴·학생 전용 화면 `/s/*` |

## 2. 표 대응

학원관리에 이미 있는 표는 **그대로** 쓰고, 발음 코치 전용은 `pron_` 표로 둔다.

| 발음 코치 v0.1 | v0.2 (학원관리 호환) | 비고 |
|---|---|---|
| `users` (선생님) | `profiles` + `academy_memberships(role='teacher'/'admin')` | 학원관리 그대로 |
| `users` (학생) | `students` + **`student_accounts`(신규)** | 학원관리에 학생 로그인이 없어 새로 제안 |
| (없음) | `academies`, `classes`, `class_members` | 학생 등록은 반을 골라야 함 (학원관리 Q13 규칙과 동일) |
| `texts` | `pron_texts` | |
| `sentences` | `pron_sentences` | `order` → `ord` |
| `audio` | `pron_audio_assets` + Storage `pron-audio` | 파일은 경로(`storage_path`)로 참조 |
| `assignments` | `pron_assignments` + `pron_assignment_students` | 반 단위로 낼 수 있게 `class_id` 추가 |
| `attempts` | **`speaking_logs`(기존)** + `pron_attempts` | 녹음 한 번 = speaking_logs 한 행 |
| (없음) | `speaking_assessments(assessor='ai')` 요약 1행 | 학원관리 리포트가 그대로 읽을 수 있게 1~5점으로 환산 |
| (통계로만 계산) | `skills` / `student_skill_stats` | 약한 소리를 `PR.PH.<IPA>` 스킬로 누적 (2단계, 서버에서) |
| `comments` | `pron_comments` | |
| (v0.3) 선생님 판정 수정 | `pron_judgments` | 엔진 결과는 그대로, 수정 반영 점수를 다시 계산 |
| (v0.3) 학생 이의 제기 | `pron_disputes` | 선생님이 판정하면 자동으로 처리됨 |
| (v0.4) 시범 평가 채점 | `pron_ratings` | 선생님이 엔진 결과를 보지 않고 매긴 1~5 + 틀린 단어. 점수는 바꾸지 않고 엔진과 비교에만 씀 (`docs/pilot-protocol.md`) |
| `settings` | `pron_settings` | API 키는 DB가 아니라 서버 환경변수 |

학년 값(`초1`~`고3`, `졸업`), 학생 상태(`active`/`paused`/`withdrawn`), ID(uuid), 시간(ISO 문자열), 날짜(`YYYY-MM-DD`)는 학원관리와 같다.

## 3. 앱 코드 구조

```
src/data/types.ts      학원관리 API 응답과 같은 모양의 타입 (snake_case)
src/data/repo.ts       화면이 부르는 유일한 데이터 함수 묶음 (= 2단계의 API 호출 자리)
src/data/local/        1단계 구현: 브라우저(IndexedDB)에 학원관리 표 모양 그대로 저장
src/data/seed.ts       데모 학원·반·계정·샘플 원문
```

- 화면은 `repo.ts`만 부른다. 2단계에서는 `repo.ts` 안의 구현을 `apiRequest()`(학원관리 `frontend/src/lib/api.ts`와 같은 방식) 호출로 바꾼다.
- 브라우저 저장소도 학원관리 표 이름과 열 이름을 그대로 쓴다. 그래서 2단계로 넘어갈 때 데모 데이터를 그대로 SQL로 옮길 수 있다.
- 녹음·음원 파일은 `storage_path`로만 가리킨다. 데모에서는 브라우저의 `storage_objects` 표가 Supabase Storage 역할을 한다.

## 4. API 계획 (2단계, 학원관리 FastAPI `/api/v1`에 추가)

학원관리 `docs/04` 4.14절에 이미 예약된 `POST /speaking-logs/upload-url → POST /speaking-logs` 흐름을 따른다.

| Method | Path | repo.ts 함수 |
|---|---|---|
| GET/POST | `/pron/texts` | `listTexts`, `createText` |
| GET/PATCH/DELETE | `/pron/texts/{id}` | `getText`, `deleteText` |
| GET | `/pron/texts/{id}/sentences` | `listSentences` |
| PATCH/DELETE | `/pron/sentences/{id}` · `POST /pron/sentences/{id}/merge-next` | `updateSentence`, `deleteSentence`, `mergeWithNext` |
| POST | `/pron/sentences/{id}/audio/upload-url` → `PUT /pron/sentences/{id}/audio` | `setSentenceAudio` |
| GET/POST/DELETE | `/pron/assignments` | `listAssignments`, `createAssignment`, `deleteAssignment` |
| GET | `/pron/assignments/{id}/attempts?student_id=` | `listAttempts`, `listAttemptsForAssignment` |
| POST | `/speaking-logs/upload-url` → `POST /speaking-logs` (+ `pron` 필드) | `addAttempt` |
| PUT | `/pron/attempts/{log_id}/result` | `saveAttemptResult` (분석은 브라우저, 결과만 서버에 저장) |
| GET/POST/DELETE | `/pron/comments` | `listComments`, `addComment`, `deleteComment` |
| PUT | `/pron/attempts/{log_id}/judgments/{word_index}` | `setJudgment` |
| POST | `/pron/attempts/{log_id}/disputes` | `addDispute` |
| GET · PUT/DELETE | `/pron/ratings` · `/pron/attempts/{log_id}/ratings/me` | `listRatings`, `saveRating`, `deleteMyRating` |
| GET/POST | `/staff` (학원관리 직원 초대) | `listStaff`, `createStaff` (데모는 바로 생성) |
| GET/POST | `/students` (기존), `/classes` (기존) | `listStudents`, `listClasses` |
| POST/PUT | `/students/{id}/account` (신규) | `createStudentAccount`, `resetStudentPassword` |
| GET | `/me` (기존 + 학생 정보) | `getSession` |

## 5. 학생 로그인 (학원관리에 새로 필요한 부분)

1. 선생님이 학생에게 아이디·초기 비밀번호를 만든다 → FastAPI가 Supabase Auth 관리자 API로 `<아이디>@<학원 slug>.student.invalid` 계정을 만들고 `student_accounts`에 연결.
2. 학생은 아이디·비밀번호로 로그인 → 앱이 아이디를 같은 규칙의 이메일로 바꿔 Supabase Auth에 로그인.
3. `/me`가 학생이면 `{ kind: 'student', student_id, academy_id }`를 돌려준다. 지금 `get_ctx`는 직원 멤버십이 없으면 403이므로, 학생용 의존성을 따로 둔다.
4. 가입 트리거 `handle_new_user`가 학생 계정에 `pending` 멤버십을 만들지 않게 고친다.
5. 학생 계정을 열기 전에 학생이 읽을 수 있는 표의 RLS를 켜야 한다 (초안 G절).

## 6. 아직 정할 것

- 2단계에서 학원관리 **스테이징 Supabase**를 같이 쓸지, 발음 코치용 프로젝트를 새로 만들지.
- 학생 계정 기능을 학원관리 쪽(Codex 작업 카드)에서 만들지, 이쪽에서 만들어 넘길지.
- 원어민 음원 버킷을 새로 만들지(`pron-audio`), 기존 `textbooks` 버킷을 같이 쓸지.
