-- migrate:up

create table jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb,
  state text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'dead')),
  attempts integer not null default 0,
  run_at timestamptz not null default now(),
  started_at timestamptz,
  last_error text
);

create index jobs_to_run on jobs (run_at) where state in ('waiting', 'running');

-- The timer adds a job of this kind each time `next_run_at` passes.
create table schedules (
  kind text primary key,
  every interval not null,
  next_run_at timestamptz not null
);

insert into schedules (kind, every, next_run_at) values
  ('loans.remind', interval '1 day', date_trunc('day', now(), 'America/Halifax') + interval '1 day 8 hours'),
  ('photos.sweep', interval '7 days', date_trunc('day', now(), 'America/Halifax') + interval '1 day 3 hours');
