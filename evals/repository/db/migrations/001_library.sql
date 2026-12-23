-- migrate:up

create table branches (
  id text primary key, -- a short name, such as "harbour"
  name text not null,
  address text not null
);

create table members (
  id text primary key,
  branch_id text not null references branches (id),
  name text not null,
  email text not null unique,
  password_hash text not null,
  card_customer text not null,
  joined_on date not null,
  closed_at timestamptz
);

create table staff_roles (
  member_id text not null references members (id) on delete cascade,
  branch_id text not null references branches (id) on delete cascade,
  role text not null check (role in ('desk', 'manager')),
  primary key (member_id, branch_id)
);

create table sessions (
  token_hash text primary key,
  member_id text not null references members (id) on delete cascade,
  expires_at timestamptz not null
);

create table tools (
  id text primary key,
  branch_id text not null references branches (id),
  name text not null,
  locker integer not null,
  state text not null default 'shelf' check (state in ('shelf', 'repair', 'retired')),
  deposit_cents integer not null check (deposit_cents >= 0),
  daily_late_fee_cents integer not null check (daily_late_fee_cents >= 0),
  photo_key text
);

create index tools_by_branch on tools (branch_id, name);

create table loans (
  id text primary key,
  tool_id text not null references tools (id),
  member_id text not null references members (id),
  branch_id text not null references branches (id),
  state text not null default 'booked' check (state in ('booked', 'out', 'returned', 'cancelled')),
  starts_on date not null,
  due_on date not null check (due_on >= starts_on)
);

create index loans_by_tool on loans (tool_id, due_on) where state in ('booked', 'out');
create index loans_by_member on loans (member_id, starts_on desc);

create table passes (
  id text primary key,
  -- The row outlives the loan's, as a record of who could open which locker.
  loan_id text references loans (id) on delete set null,
  branch_id text not null references branches (id),
  locker integer not null,
  holder_email text not null,
  code_hash text not null,
  issued_at timestamptz not null default now(),
  ended_at timestamptz
);

create unique index passes_in_use on passes (branch_id, code_hash) where ended_at is null;

create table charges (
  id text primary key,
  loan_id text not null references loans (id),
  member_id text not null references members (id),
  kind text not null check (kind in ('deposit', 'late')),
  amount_cents integer not null check (amount_cents > 0),
  state text not null default 'waiting'
    check (state in ('waiting', 'paid', 'refunding', 'refunded', 'cancelled')),
  card_reference text,
  created_at timestamptz not null default now()
);

create unique index charges_one_of_each on charges (loan_id, kind);

-- No foreign keys: an entry has to outlast the record it is about.
create table audit_entries (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id text not null,
  action text not null,
  record_id text not null,
  detail jsonb not null
);

create index audit_entries_by_record on audit_entries (record_id, at);
