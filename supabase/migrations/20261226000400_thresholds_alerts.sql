begin;

create type public.sensor_metric as enum ('temperature', 'humidity', 'soil_moisture', 'light');

create table public.threshold_rules (
  greenhouse_id uuid not null references public.greenhouses(id) on delete cascade,
  metric public.sensor_metric not null,
  enabled boolean not null default false,
  lower_bound numeric,
  upper_bound numeric,
  breach_seconds integer not null default 30 check (breach_seconds between 0 and 86400),
  recovery_margin numeric not null default 0 check (recovery_margin between 0 and 1000000),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (greenhouse_id, metric),
  check (not enabled or lower_bound is not null or upper_bound is not null),
  check (lower_bound < upper_bound),
  check (lower_bound + recovery_margin <= upper_bound - recovery_margin),
  check (coalesce(lower_bound, upper_bound, 0) >= case metric when 'temperature' then -100 else 0 end),
  check (upper_bound - recovery_margin >= case metric when 'temperature' then -100 else 0 end),
  check (coalesce(upper_bound, lower_bound, 0) <= case metric when 'light' then 1000000 else 100 end),
  check (lower_bound + recovery_margin <= case metric when 'light' then 1000000 else 100 end)
);

create table public.alert_events (
  id uuid primary key default gen_random_uuid(),
  greenhouse_id uuid not null references public.greenhouses(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  metric public.sensor_metric not null,
  direction text not null check (direction in ('low', 'high')),
  threshold_value numeric not null,
  opening_value numeric not null,
  breached_since timestamptz not null,
  opened_at timestamptz not null default clock_timestamp(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  resolution_reason text check (resolution_reason in ('recovered', 'rule_changed')),
  check (acknowledged_by is null or acknowledged_at is not null),
  check ((resolved_at is null) = (resolution_reason is null))
);

create unique index alert_events_one_active_per_device_metric
  on public.alert_events (device_id, metric) where resolved_at is null;
create index alert_events_greenhouse_active_idx
  on public.alert_events (greenhouse_id, opened_at desc, id desc) where resolved_at is null;
create index alert_events_greenhouse_resolved_idx
  on public.alert_events (greenhouse_id, resolved_at desc, id desc) where resolved_at is not null;

create table ingestion.breach_candidates (
  device_id uuid not null references public.devices(id) on delete cascade,
  metric public.sensor_metric not null,
  direction text not null check (direction in ('low', 'high')),
  breached_since timestamptz not null,
  last_observed_at timestamptz not null,
  primary key (device_id, metric)
);

alter table public.threshold_rules enable row level security;
alter table public.alert_events enable row level security;

revoke all on public.threshold_rules, public.alert_events from public, anon, authenticated, smartfarm_ingestion;
grant select on public.threshold_rules, public.alert_events to authenticated;
grant update (enabled, lower_bound, upper_bound, breach_seconds, recovery_margin) on public.threshold_rules to authenticated;

create policy read_member_threshold_rules on public.threshold_rules
  for select to authenticated using (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members)
  );
create policy edit_managed_threshold_rules on public.threshold_rules
  for update to authenticated
  using (greenhouse_id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator')))
  with check (greenhouse_id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator')));

create policy read_member_alert_events on public.alert_events
  for select to authenticated using (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members)
  );

insert into public.threshold_rules (greenhouse_id, metric)
select g.id, m.metric
from public.greenhouses g cross join unnest(enum_range(null::public.sensor_metric)) as m(metric);

create function ingestion.initialize_threshold_rules() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.threshold_rules (greenhouse_id, metric)
  select new.id, m.metric from unnest(enum_range(null::public.sensor_metric)) as m(metric);
  return new;
end;
$$;

create trigger initialize_greenhouse_threshold_rules
after insert on public.greenhouses for each row
execute function ingestion.initialize_threshold_rules();

create function ingestion.reset_changed_threshold_rule() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();

  delete from ingestion.breach_candidates c
  using public.devices d
  where c.device_id = d.id and d.greenhouse_id = new.greenhouse_id and c.metric = new.metric;

  update public.alert_events
  set resolved_at = clock_timestamp(), resolution_reason = 'rule_changed'
  where greenhouse_id = new.greenhouse_id and metric = new.metric and resolved_at is null;

  return new;
end;
$$;

create trigger reset_changed_threshold_rule
before update on public.threshold_rules for each row
when (
  (old.enabled, old.lower_bound, old.upper_bound, old.breach_seconds, old.recovery_margin)
  is distinct from
  (new.enabled, new.lower_bound, new.upper_bound, new.breach_seconds, new.recovery_margin)
)
execute function ingestion.reset_changed_threshold_rule();

create function ingestion.evaluate_thresholds() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  rule public.threshold_rules%rowtype;
  metric_value numeric;
  active_id uuid;
  active_direction text;
  sample_direction text;
  started_at timestamptz;
begin
  -- Only current observations can change alert state. Earlier or duplicated
  -- readings do not update device_latest and never invoke this trigger.
  if new.observed_at < new.received_at - interval '60 seconds'
    or new.observed_at > new.received_at
  then
    return new;
  end if;

  for rule in
    select t.* from public.threshold_rules t
    join public.devices d on d.greenhouse_id = t.greenhouse_id
    where d.id = new.device_id and d.enabled and t.enabled
    order by t.metric
    for share of t
  loop
    metric_value := case rule.metric
      when 'temperature' then new.temperature_c
      when 'humidity' then new.humidity_pct
      when 'soil_moisture' then new.soil_moisture_pct
      when 'light' then new.light_lux
    end;

    select id, direction into active_id, active_direction
    from public.alert_events
    where device_id = new.device_id and metric = rule.metric and resolved_at is null;

    if found then
      if (active_direction = 'low' and metric_value >= rule.lower_bound + rule.recovery_margin)
        or (active_direction = 'high' and metric_value <= rule.upper_bound - rule.recovery_margin)
      then
        update public.alert_events
        set resolved_at = clock_timestamp(), resolution_reason = 'recovered'
        where id = active_id;
      else
        continue;
      end if;
    end if;

    sample_direction := case
      when metric_value < rule.lower_bound then 'low'
      when metric_value > rule.upper_bound then 'high'
    end;

    if sample_direction is null then
      delete from ingestion.breach_candidates
      where device_id = new.device_id and metric = rule.metric;
      continue;
    end if;

    insert into ingestion.breach_candidates as candidate (
      device_id, metric, direction, breached_since, last_observed_at
    ) values (
      new.device_id, rule.metric, sample_direction, new.observed_at, new.observed_at
    )
    on conflict (device_id, metric) do update set
      direction = excluded.direction,
      breached_since = case
        when candidate.direction = excluded.direction
          and excluded.last_observed_at - candidate.last_observed_at <= interval '30 seconds'
        then candidate.breached_since else excluded.breached_since
      end,
      last_observed_at = excluded.last_observed_at
    returning breached_since into started_at;

    if new.observed_at - started_at >= make_interval(secs => rule.breach_seconds) then
      insert into public.alert_events (
        greenhouse_id, device_id, metric, direction, threshold_value, opening_value, breached_since
      ) values (
        rule.greenhouse_id, new.device_id, rule.metric, sample_direction,
        case sample_direction when 'low' then rule.lower_bound else rule.upper_bound end,
        metric_value, started_at
      );
      delete from ingestion.breach_candidates
      where device_id = new.device_id and metric = rule.metric;
    end if;
  end loop;
  return new;
end;
$$;

create trigger evaluate_device_thresholds
after insert or update on public.device_latest for each row
execute function ingestion.evaluate_thresholds();

revoke all on function ingestion.initialize_threshold_rules(),
  ingestion.reset_changed_threshold_rule(), ingestion.evaluate_thresholds() from public, anon, authenticated, smartfarm_ingestion;

create function public.acknowledge_greenhouse_alert(target_greenhouse uuid, target_alert uuid)
returns public.alert_events
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_role public.greenhouse_role;
  event public.alert_events%rowtype;
begin
  select role into actor_role from public.greenhouse_members
  where greenhouse_id = target_greenhouse and user_id = actor
  for share;

  if not found then
    raise exception 'Greenhouse not found' using errcode = 'PT404';
  elsif actor_role not in ('owner', 'operator') then
    raise exception 'Only owners and operators can acknowledge alerts' using errcode = 'PT403';
  end if;

  select * into event from public.alert_events
  where greenhouse_id = target_greenhouse and id = target_alert for update;

  if not found then
    raise exception 'Alert not found' using errcode = 'PT404';
  elsif event.acknowledged_at is not null then
    return event;
  elsif event.resolved_at is not null then
    raise exception 'This alert has already resolved' using errcode = 'PT409';
  end if;

  update public.alert_events
  set acknowledged_at = clock_timestamp(), acknowledged_by = actor
  where id = event.id
  returning * into event;

  return event;
end;
$$;

revoke all on function public.acknowledge_greenhouse_alert(uuid, uuid)
  from public, anon, smartfarm_ingestion;
grant execute on function public.acknowledge_greenhouse_alert(uuid, uuid) to authenticated;

alter publication supabase_realtime add table public.alert_events;
commit;
