-- Vitalis · esquema do banco (idempotente: roda a cada inicialização)
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  pass_hash text not null,
  name text not null,
  role text not null check (role in ('admin','medico','nutri','personal','paciente')),
  active boolean not null default true,
  must_change boolean not null default false,
  consent_at timestamptz,
  consent_version text,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  ip text,
  ua text
);
create index if not exists sessions_user on sessions(user_id);

create table if not exists patients (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  initials text not null,
  sex text,
  age int,
  goal text,
  start_date date,
  status text not null default 'ativo' check (status in ('ativo','pausado','concluido')),
  restrictions text,
  user_id uuid unique references users(id) on delete set null,
  invite_code text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists entries (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  type text not null check (type in ('note','measure','exam')),
  date date not null,
  role text,
  author_id uuid references users(id),
  text text,
  vals jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists entries_patient on entries(patient_id, date desc);

create table if not exists days (
  patient_id uuid not null references patients(id) on delete cascade,
  date date not null,
  data jsonb not null default '{}',
  red boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (patient_id, date)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  author_id uuid references users(id),
  role text,
  text text not null,
  from_patient boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_patient on messages(patient_id, created_at desc);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid references patients(id) on delete cascade,
  title text not null,
  role text not null,
  due date,
  done boolean not null default false,
  author_id uuid references users(id),
  done_by uuid references users(id),
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists flags (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  text text not null,
  sev text not null check (sev in ('crit','high','mod')),
  role text,
  author_id uuid references users(id),
  resolved boolean not null default false,
  resolved_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists workouts (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  name text not null,
  focus text,
  exercises jsonb not null default '[]',
  position int not null default 0,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

-- Registro de acessos (LGPD art. 37): quem viu ou alterou dados de qual paciente
create table if not exists audit (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  action text not null,
  patient_id uuid,
  meta jsonb,
  ip text,
  at timestamptz not null default now()
);
create index if not exists audit_at on audit(at desc);

-- ===================== v2: protótipo completo =====================
alter table users add column if not exists reg text;            -- CRM / CRN / CREF
alter table users add column if not exists title text;          -- ex.: Diretor clínico
alter table patients add column if not exists height_cm numeric;
alter table patients add column if not exists allergies text;
alter table patients add column if not exists plan jsonb not null default '{}';   -- fase, hábitos, metas
alter table workouts add column if not exists days jsonb not null default '[]';  -- dias da semana (0=dom)
alter table workouts add column if not exists note text;
alter table workouts add column if not exists progression text;
alter table workouts add column if not exists published_at timestamptz;

create table if not exists meal_plans (
  patient_id uuid primary key references patients(id) on delete cascade,
  version int not null default 1,
  data jsonb not null default '{}',
  author_id uuid references users(id),
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists sessions_log (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  date date not null,
  workout_id uuid references workouts(id) on delete set null,
  name text,
  sets jsonb not null default '[]',
  pse int,
  minutes int,
  created_at timestamptz not null default now()
);
create index if not exists sessions_log_patient on sessions_log(patient_id, date desc);

create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  kind text not null default 'meal',
  date date,
  ref text,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists photos_patient on photos(patient_id, created_at desc);

create table if not exists meal_reviews (
  patient_id uuid not null references patients(id) on delete cascade,
  date date not null,
  meal_id text not null,
  rating text,
  comment text,
  author_id uuid references users(id),
  created_at timestamptz not null default now(),
  primary key (patient_id, date, meal_id)
);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  role text not null,
  professional_id uuid references users(id),
  kind text not null,
  starts_at timestamptz,
  modality text not null default 'video',
  status text not null default 'confirmada',
  video_url text,
  pre jsonb not null default '{}',
  summary jsonb not null default '{}',
  requested_by_patient boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists appointments_patient on appointments(patient_id, starts_at);
create index if not exists appointments_time on appointments(starts_at);

create table if not exists encounters (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete set null,
  author_id uuid references users(id),
  role text,
  date date not null,
  data jsonb not null default '{}',
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists encounters_patient on encounters(patient_id, date desc);

create table if not exists exam_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  encounter_id uuid references encounters(id) on delete set null,
  items jsonb not null default '[]',
  due date,
  prep text,
  status text not null default 'pendente',
  scheduled text,
  author_id uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists medications (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  name text not null,
  dose text,
  schedule text,
  active boolean not null default true,
  author_id uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists alert_states (
  patient_id uuid not null references patients(id) on delete cascade,
  akey text not null,
  assigned_to uuid references users(id) on delete set null,
  resolved_by uuid references users(id) on delete set null,
  resolved_at timestamptz,
  primary key (patient_id, akey)
);

create table if not exists alert_rules (
  key text primary key,
  active boolean not null default true,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

-- v3: fichas estruturadas (anamneses, avaliações, antropometria, gasto energético, plano terapêutico, documentos)
create table if not exists records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  kind text not null,
  date date not null default current_date,
  role text,
  author_id uuid references users(id),
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists records_patient on records(patient_id, kind, date desc);
