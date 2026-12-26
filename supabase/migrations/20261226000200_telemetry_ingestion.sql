begin;

-- PostgreSQL roles survive a reset of an individual database.
do $$
begin
  if not exists (select from pg_roles where rolname = 'smartfarm_ingestion') then
    create role smartfarm_ingestion nologin noinherit;
  end if;
end;
$$;
create schema ingestion;
revoke all on schema ingestion from public;
grant usage on schema ingestion to smartfarm_ingestion;

-- The device row lock serializes writes for one device, including a concurrent disable.
create function ingestion.record_reading(
  identity text,
  sample_id uuid,
  observation timestamptz,
  temperature numeric,
  humidity numeric,
  soil_moisture numeric,
  light numeric
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  device uuid;
  receipt timestamptz;
begin
  select id into device from public.devices
    where mqtt_identity = identity and enabled for update;
  if not found then return 'inactive_device'; end if;
  if observation > statement_timestamp() + interval '2 minutes' then
    return 'future_timestamp';
  end if;

  insert into public.sensor_readings (
    device_id, message_id, observed_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
  ) values (
    device, sample_id, observation, temperature, humidity, soil_moisture, light
  )
  on conflict (device_id, message_id) do nothing
  returning received_at into receipt;

  if not found then return 'duplicate'; end if;

  insert into public.device_latest (
    device_id, observed_at, received_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
  ) values (
    device, observation, receipt, temperature, humidity, soil_moisture, light
  ) on conflict (device_id) do update set
    observed_at = excluded.observed_at,
    received_at = excluded.received_at,
    temperature_c = excluded.temperature_c,
    humidity_pct = excluded.humidity_pct,
    soil_moisture_pct = excluded.soil_moisture_pct,
    light_lux = excluded.light_lux
  where public.device_latest.observed_at < excluded.observed_at;

  if found then return 'latest'; end if;
  return 'historical';
end;
$$;

create function ingestion.record_heartbeat(identity text, sent_at timestamptz) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if sent_at > statement_timestamp() + interval '2 minutes' then
    return 'future_timestamp';
  end if;

  update public.devices
    set last_heartbeat_at = sent_at
    where mqtt_identity = identity and enabled
      and (last_heartbeat_at is null or last_heartbeat_at < sent_at);
  if found then return 'heartbeat'; end if;
  return 'ignored_heartbeat';
end;
$$;

revoke all on function ingestion.record_reading(text, uuid, timestamptz, numeric, numeric, numeric, numeric),
  ingestion.record_heartbeat(text, timestamptz) from public;
grant execute on function ingestion.record_reading(text, uuid, timestamptz, numeric, numeric, numeric, numeric),
  ingestion.record_heartbeat(text, timestamptz) to smartfarm_ingestion;

-- Restrict the ingestion login even on hosted projects whose public schema has broad defaults.
revoke all on public.greenhouses, public.greenhouse_members, public.devices,
  public.sensor_readings, public.device_latest from smartfarm_ingestion;

alter publication supabase_realtime add table public.device_latest, public.devices;
commit;
