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
