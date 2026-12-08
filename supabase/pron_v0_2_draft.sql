-- 발음 코치 → 학원관리 시스템(v1.0.0) 호환 DB 초안
-- 상태: 초안. 아직 어떤 DB에도 실행하지 않았다.
-- 기준: academy_management v1.0.0 (supabase/migrations 20261027000001~20261102000006)
--
-- 원칙
-- 1. 학원관리 시스템의 기존 표(academies, students, classes, class_members,
--    profiles, academy_memberships, speaking_logs, speaking_assessments)는
--    구조를 바꾸지 않고 그대로 쓴다.
-- 2. 발음 코치 전용 데이터는 pron_ 접두어 표에 둔다.
-- 3. 모든 표에 academy_id를 두고, 학생 데이터는 student_id 기준으로
--    기존 권한 함수 can_view_student()를 그대로 쓴다.
-- 4. 쓰기는 FastAPI를 거친다(학원관리 규칙). 아래 RLS는 읽기 정책만 둔다.
-- 5. 학생 로그인은 학원관리 시스템에 없으므로 student_accounts를 새로 제안한다.

-- ───────────────────────────────────────────────────────────────
-- A. 학생 계정 (학원관리 시스템에 새로 추가해야 하는 부분)
-- ───────────────────────────────────────────────────────────────
-- Supabase Auth는 이메일이 필요하므로 아이디를 내부용 이메일로 바꿔 만든다.
--   예: login_id 'seojun' → 'seojun@<academy slug>.student.invalid'
-- 주의: handle_new_user 트리거가 이 계정에 pending 멤버십을 만들지 않도록
--   raw_user_meta_data->>'kind' = 'student' 이면 건너뛰게 고쳐야 한다.
create table student_accounts (
  student_id  uuid primary key references students(id) on delete cascade,
  academy_id  uuid not null references academies(id) on delete cascade,
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  login_id    text not null check (login_id ~ '^[a-z0-9._-]{3,32}$'),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id),
  unique (academy_id, login_id)
);

-- 로그인한 사용자가 이 학생 본인인지
create or replace function is_self_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from student_accounts
    where student_id = p_student and user_id = auth.uid()
  )
$$;

-- ───────────────────────────────────────────────────────────────
-- B. 원문과 문장
-- ───────────────────────────────────────────────────────────────
create table pron_texts (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references academies(id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  version     integer not null default 1
);

-- 원어민 음원. source='tts'(AI 합성) 또는 'upload'(실제 녹음, 다음 단계)
-- 파일: Storage 'pron-audio' 버킷 {academy_id}/{text_id}/{id}.wav
create table pron_audio_assets (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references academies(id) on delete cascade,
  source        text not null check (source in ('tts', 'upload')),
  provider      text not null,                -- kokoro | azure | human
  voice         text,
  storage_path  text not null,
  duration_sec  numeric(6,2) not null,
  -- 업로드 녹음을 문장별로 자를 때 원본 안의 구간
  clip_start    numeric(8,3),
  clip_end      numeric(8,3),
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users(id)
);

create table pron_sentences (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references academies(id) on delete cascade,
  text_id     uuid not null references pron_texts(id) on delete cascade,
  ord         integer not null check (ord >= 1),
  text        text not null check (length(trim(text)) > 0),
  translation text not null default '',
  audio_id    uuid references pron_audio_assets(id) on delete set null,
  -- 원어민 음원의 속도·단어별 시간 (엔진이 만든 ReferenceProfile)
  reference   jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  version     integer not null default 1,
  unique (text_id, ord) deferrable initially deferred
);

-- ───────────────────────────────────────────────────────────────
-- C. 과제
-- ───────────────────────────────────────────────────────────────
create table pron_assignments (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references academies(id) on delete cascade,
  text_id     uuid not null references pron_texts(id) on delete cascade,
  class_id    uuid references classes(id) on delete set null,  -- 반 단위로 냈을 때
  title       text not null,
  from_ord    integer not null check (from_ord >= 1),
  to_ord      integer not null check (to_ord >= from_ord),
  due_on      date,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1
);

-- 과제를 받은 학생 (반 단위로 내도 그 시점 반 구성을 펼쳐서 기록)
create table pron_assignment_students (
  assignment_id uuid not null references pron_assignments(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  academy_id    uuid not null references academies(id) on delete cascade,
  primary key (assignment_id, student_id)
);

-- ───────────────────────────────────────────────────────────────
-- D. 녹음과 분석 결과
-- ───────────────────────────────────────────────────────────────
-- 녹음 한 번 = speaking_logs 한 행 (학원관리 기존 표 그대로 사용)
--   prompt       = 문장 원문
--   audio_path   = speaking-audio/{academy_id}/{student_id}/{yyyy-mm}/{log_id}.webm
--   stt_model    = 분석 엔진 버전 (예: local-w2v-espeak/0.1)
-- 그 녹음의 발음 코치 정보 = pron_attempts 한 행
create table pron_attempts (
  log_id          uuid primary key references speaking_logs(id) on delete cascade,
  academy_id      uuid not null references academies(id) on delete cascade,
  student_id      uuid not null references students(id) on delete cascade,
  assignment_id   uuid not null references pron_assignments(id) on delete cascade,
  sentence_id     uuid not null references pron_sentences(id) on delete cascade,
  engine          text not null check (engine in ('local', 'azure')),
  status          text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  -- 조회·정렬용으로 꺼내 둔 점수 (0~100)
  overall         smallint check (overall between 0 and 100),
  accuracy        smallint check (accuracy between 0 and 100),
  fluency         smallint check (fluency between 0 and 100),
  completeness    smallint check (completeness between 0 and 100),
  prosody         smallint check (prosody between 0 and 100),
  -- 엔진의 AssessmentResult 전체 (단어·음소·강세·쉼·피드백)
  result          jsonb,
  error           text,
  analyzed_at     timestamptz
);
create index pron_attempts_assignment_student on pron_attempts (assignment_id, student_id);
create index pron_attempts_student_sentence on pron_attempts (student_id, sentence_id);

-- 요약은 학원관리의 speaking_assessments에도 한 행 남긴다 (assessor='ai').
-- 학원관리의 AI 리포트·학부모 리포트가 발음 결과를 따로 알 필요 없이 읽게 하려는 것.
--   pronunciation = 정확도 0~100 → 1~5, fluency = 유창성 0~100 → 1~5
--   (환산: 0–39→1, 40–59→2, 60–74→3, 75–89→4, 90–100→5)
--   grammar, vocabulary = null (낭독이므로 해당 없음)
--   errors = [{type:'<오류 종류>', span:'<단어>', suggestion:'P<우선순위> <설명>'}]  -- 확실한 지적만
--   model  = pron_attempts.engine 버전

-- 약한 소리는 학원관리의 skills / student_skill_stats 축에 올린다.
--   skills: academy_id null(공용), domain='speaking', code='PR.PH.<IPA>', name='th 소리 [θ]'
--   student_skill_stats: 녹음 분석마다 해당 소리 attempts+1, 문제없으면 correct+1

-- ───────────────────────────────────────────────────────────────
-- E. 선생님 코멘트
-- ───────────────────────────────────────────────────────────────
create table pron_comments (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references academies(id) on delete cascade,
  assignment_id uuid not null references pron_assignments(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  sentence_id   uuid references pron_sentences(id) on delete cascade,  -- null = 과제 전체 코멘트
  body          text not null check (length(trim(body)) > 0),
  created_at    timestamptz not null default now(),
  created_by    uuid references auth.users(id)
);

-- ───────────────────────────────────────────────────────────────
-- E-2. 선생님 판정 수정과 학생 이의 제기 (v0.3)
-- ───────────────────────────────────────────────────────────────
-- 엔진 결과(pron_attempts.result)는 그대로 두고, 수정은 따로 저장한다.
-- 점수 열(overall 등)과 speaking_assessments 요약은 수정을 반영해 다시 계산한다(assessor='teacher').
-- 쌓인 수정 기록은 엔진 점수 기준을 맞추는 정답 데이터로 쓴다.
create table pron_judgments (
  id          uuid primary key default gen_random_uuid(),
  academy_id  uuid not null references academies(id) on delete cascade,
  log_id      uuid not null references pron_attempts(log_id) on delete cascade,
  word_index  integer not null check (word_index >= 0),
  verdict     text not null check (verdict in ('correct', 'incorrect')),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id),
  unique (log_id, word_index)
);

create table pron_disputes (
  id           uuid primary key default gen_random_uuid(),
  academy_id   uuid not null references academies(id) on delete cascade,
  log_id       uuid not null references pron_attempts(log_id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  word_index   integer,                       -- null = 녹음 전체
  note         text not null default '',
  status       text not null default 'open' check (status in ('open', 'resolved')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references auth.users(id)
);
create index pron_disputes_open on pron_disputes (academy_id) where status = 'open';

-- v0.4 시범 평가: 선생님이 엔진 결과를 보지 않고 매긴 판단 (점수는 바꾸지 않음)
create table pron_ratings (
  id               uuid primary key default gen_random_uuid(),
  academy_id       uuid not null references academies(id) on delete cascade,
  log_id           uuid not null references pron_attempts(log_id) on delete cascade,
  rater_id         uuid not null references auth.users(id),
  intelligibility  smallint check (intelligibility between 1 and 5),   -- null = 평가 불가
  word_marks       jsonb not null default '[]',   -- [{word_index, kind: sound|extra|missing|stress|null}]
  unusable         boolean not null default false,
  note             text not null default '',
  seconds          integer,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (log_id, rater_id),
  check (unusable or intelligibility is not null)
);

-- ───────────────────────────────────────────────────────────────
-- F. 학원별 설정 (API 키는 여기에 두지 않는다. 서버 환경변수)
-- ───────────────────────────────────────────────────────────────
create table pron_settings (
  academy_id   uuid primary key references academies(id) on delete cascade,
  engine       text not null default 'local' check (engine in ('local', 'azure')),
  tts_provider text not null default 'kokoro' check (tts_provider in ('kokoro', 'azure')),
  tts_voice    text not null default 'af_heart',
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id)
);

-- ───────────────────────────────────────────────────────────────
-- G. 읽기 권한 (쓰기는 FastAPI만)
-- ───────────────────────────────────────────────────────────────
alter table student_accounts enable row level security;
create policy student_accounts_read on student_accounts for select to authenticated
  using (can_view_student(student_id) or user_id = auth.uid());

alter table pron_texts enable row level security;
create policy pron_texts_read on pron_texts for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher', 'viewer')
         or exists (select 1 from student_accounts a where a.user_id = auth.uid() and a.academy_id = pron_texts.academy_id));

alter table pron_sentences enable row level security;
create policy pron_sentences_read on pron_sentences for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher', 'viewer')
         or exists (select 1 from student_accounts a where a.user_id = auth.uid() and a.academy_id = pron_sentences.academy_id));

alter table pron_audio_assets enable row level security;
create policy pron_audio_assets_read on pron_audio_assets for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher', 'viewer')
         or exists (select 1 from student_accounts a where a.user_id = auth.uid() and a.academy_id = pron_audio_assets.academy_id));

alter table pron_assignments enable row level security;
create policy pron_assignments_read on pron_assignments for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher', 'viewer')
         or exists (select 1 from pron_assignment_students s
                    where s.assignment_id = pron_assignments.id and is_self_student(s.student_id)));

alter table pron_assignment_students enable row level security;
create policy pron_assignment_students_read on pron_assignment_students for select to authenticated
  using (can_view_student(student_id) or is_self_student(student_id));

alter table pron_attempts enable row level security;
create policy pron_attempts_read on pron_attempts for select to authenticated
  using (can_view_student(student_id) or is_self_student(student_id));

alter table pron_comments enable row level security;
create policy pron_comments_read on pron_comments for select to authenticated
  using (can_view_student(student_id) or is_self_student(student_id));

alter table pron_judgments enable row level security;
create policy pron_judgments_read on pron_judgments for select to authenticated
  using (exists (select 1 from pron_attempts a where a.log_id = pron_judgments.log_id
                 and (can_view_student(a.student_id) or is_self_student(a.student_id))));

alter table pron_disputes enable row level security;
create policy pron_disputes_read on pron_disputes for select to authenticated
  using (can_view_student(student_id) or is_self_student(student_id));

alter table pron_ratings enable row level security;
create policy pron_ratings_read on pron_ratings for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher'));

alter table pron_settings enable row level security;
create policy pron_settings_read on pron_settings for select to authenticated
  using (app_role(academy_id) in ('admin', 'teacher', 'viewer'));

-- speaking_logs / speaking_assessments 는 v1.0.0에서 RLS가 꺼져 있다.
-- 학생 계정을 열기 전에 아래를 함께 적용해야 한다.
alter table speaking_logs enable row level security;
create policy speaking_logs_read on speaking_logs for select to authenticated
  using (can_view_student(student_id) or is_self_student(student_id));

-- ───────────────────────────────────────────────────────────────
-- H. Storage
-- ───────────────────────────────────────────────────────────────
-- speaking-audio (기존 비공개 버킷): 학생 녹음
-- pron-audio (새 비공개 버킷): 원어민 음원
insert into storage.buckets (id, name, public) values ('pron-audio', 'pron-audio', false)
  on conflict (id) do nothing;
-- 업로드·재생은 FastAPI가 발급하는 짧은 서명 URL로만 한다 (storage.objects 정책 없음).
