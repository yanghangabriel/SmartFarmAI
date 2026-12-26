begin;

create table public.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  greenhouse_id uuid not null references public.greenhouses(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  reading_count bigint not null check (reading_count >= 3),
  occupied_hours integer not null check (occupied_hours between 2 and 25),
  model text not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed')),
  report jsonb,
  created_at timestamptz not null default clock_timestamp(),
  check (window_start < window_end and window_end - window_start <= interval '24 hours'),
  check ((status = 'completed') = (report is not null)),
  check (report is null or jsonb_typeof(report) = 'object')
);

create index ai_analyses_greenhouse_recent_idx
  on public.ai_analyses (greenhouse_id, created_at desc, id desc);

alter table public.ai_analyses enable row level security;
revoke all on public.ai_analyses from public, anon, authenticated, smartfarm_ingestion, service_role;
grant select on public.ai_analyses to authenticated, service_role;
grant update (status, report, model) on public.ai_analyses to service_role;

create policy read_completed_member_analyses on public.ai_analyses for select to authenticated
  using (status = 'completed' and greenhouse_id in (select greenhouse_id from public.greenhouse_members));

create function public.reserve_ai_analysis(
  target_greenhouse uuid, actor uuid, start_at timestamptz, end_at timestamptz,
  sample_count bigint, sampled_hours integer, requested_model text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  reservation uuid;
  recent_count bigint;
  most_recent timestamptz;
  checked_at timestamptz;
begin
  -- Serialize the quota check across API processes without holding a lock
  -- during the provider request.
  perform 1 from public.greenhouses where id = target_greenhouse for update;
  if not found then
    raise exception 'Greenhouse not found' using errcode = 'PT404';
  end if;
  perform 1 from public.greenhouse_members
  where greenhouse_id = target_greenhouse and user_id = actor and role in ('owner', 'operator')
  for share;
  if not found then
    raise exception 'Analysis access denied' using errcode = 'PT403';
  end if;

  checked_at := clock_timestamp();
  select count(*), max(created_at) into recent_count, most_recent
  from public.ai_analyses
  where greenhouse_id = target_greenhouse and created_at > checked_at - interval '1 hour';

  if recent_count >= 5 or most_recent > checked_at - interval '30 seconds' then
    raise exception 'Greenhouse analysis limit reached' using errcode = 'PT429';
  end if;

  insert into public.ai_analyses (
    greenhouse_id, requested_by, window_start, window_end, reading_count, occupied_hours, model
  ) values (target_greenhouse, actor, start_at, end_at, sample_count, sampled_hours, requested_model)
  returning id into reservation;
  return reservation;
end;
$$;

revoke all on function public.reserve_ai_analysis(uuid, uuid, timestamptz, timestamptz, bigint, integer, text)
  from public, anon, authenticated, smartfarm_ingestion;
grant execute on function public.reserve_ai_analysis(uuid, uuid, timestamptz, timestamptz, bigint, integer, text)
  to service_role;

commit;
