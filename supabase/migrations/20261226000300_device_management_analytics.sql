begin;

grant insert (greenhouse_id, mqtt_identity, name, enabled) on public.devices to authenticated;
grant update (name, enabled) on public.devices to authenticated;

create policy register_managed_devices on public.devices
  for insert to authenticated with check (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator'))
  );

create policy edit_managed_devices on public.devices
  for update to authenticated
  using (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator'))
  )
  with check (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator'))
  );

drop index public.sensor_readings_device_observation_idx;
create index sensor_readings_device_observation_idx
  on public.sensor_readings (device_id, observed_at desc, id desc);

create function public.greenhouse_analytics(
  target_greenhouse uuid,
  range_start timestamptz,
  range_end timestamptz,
  bucket_unit text,
  target_device uuid default null
) returns table (
  bucket_start timestamptz,
  reading_count bigint,
  avg_temperature_c numeric,
  avg_humidity_pct numeric,
  avg_soil_moisture_pct numeric,
  avg_light_lux numeric
)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  bucket_width interval;
  anchor constant timestamptz := '1970-01-01T00:00:00Z';
begin
  if range_start is null or range_end is null
    or not isfinite(range_start) or not isfinite(range_end)
    or range_end <= range_start
    or bucket_unit is null or bucket_unit not in ('hour', 'day')
    or range_end - range_start > (case bucket_unit when 'hour' then interval '31 days' else interval '90 days' end)
  then
    raise exception 'Invalid analytics date range or interval' using errcode = '22023';
  end if;

  if not exists (select from public.greenhouses where id = target_greenhouse)
    or (target_device is not null and not exists (
      select from public.devices where id = target_device and greenhouse_id = target_greenhouse
    ))
  then
    return;
  end if;

  bucket_width := case bucket_unit when 'hour' then interval '1 hour' else interval '24 hours' end;

  return query
  with aggregates as (
    select date_bin(bucket_width, r.observed_at, anchor) as start_at,
      count(*) as samples, avg(r.temperature_c) as temperature,
      avg(r.humidity_pct) as humidity, avg(r.soil_moisture_pct) as soil, avg(r.light_lux) as light
    from public.devices d
    join public.sensor_readings r on r.device_id = d.id
    where d.greenhouse_id = target_greenhouse
      and (target_device is null or d.id = target_device)
      and r.observed_at >= range_start and r.observed_at < range_end
    group by 1
  )
  select periods.start_at, coalesce(a.samples, 0),
    a.temperature, a.humidity, a.soil, a.light
  from generate_series(
    date_bin(bucket_width, range_start, anchor),
    range_end - interval '1 microsecond',
    bucket_width
  ) as periods(start_at)
  left join aggregates a using (start_at)
  order by periods.start_at;
end;
$$;

revoke all on function public.greenhouse_analytics(uuid, timestamptz, timestamptz, text, uuid) from public, anon;
grant execute on function public.greenhouse_analytics(uuid, timestamptz, timestamptz, text, uuid) to authenticated;

commit;
