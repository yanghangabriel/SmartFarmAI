begin;

create type public.greenhouse_role as enum ('owner', 'operator', 'viewer');

create table public.greenhouses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  timezone text not null default 'UTC'
);

create table public.greenhouse_members (
  greenhouse_id uuid not null references public.greenhouses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.greenhouse_role not null,
  primary key (greenhouse_id, user_id)
);
create index greenhouse_members_user_idx on public.greenhouse_members (user_id, greenhouse_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  greenhouse_id uuid not null references public.greenhouses(id) on delete cascade,
  mqtt_identity text not null unique check (mqtt_identity ~ '^[A-Za-z0-9_-]{1,128}$'),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  enabled boolean not null default true,
  firmware_version text,
  last_heartbeat_at timestamptz
);
create index devices_greenhouse_idx on public.devices (greenhouse_id);

create table public.sensor_readings (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  message_id uuid not null,
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  temperature_c numeric not null check (temperature_c between -100 and 100),
  humidity_pct numeric not null check (humidity_pct between 0 and 100),
  soil_moisture_pct numeric not null check (soil_moisture_pct between 0 and 100),
  light_lux numeric not null check (light_lux between 0 and 1000000),
  unique (device_id, message_id)
);
create index sensor_readings_device_observation_idx
  on public.sensor_readings (device_id, observed_at desc);

create table public.device_latest (
  device_id uuid primary key references public.devices(id) on delete cascade,
  observed_at timestamptz not null,
  received_at timestamptz not null,
  temperature_c numeric not null check (temperature_c between -100 and 100),
  humidity_pct numeric not null check (humidity_pct between 0 and 100),
  soil_moisture_pct numeric not null check (soil_moisture_pct between 0 and 100),
  light_lux numeric not null check (light_lux between 0 and 1000000)
);

alter table public.greenhouses enable row level security;
alter table public.greenhouse_members enable row level security;
alter table public.devices enable row level security;
alter table public.sensor_readings enable row level security;
alter table public.device_latest enable row level security;

revoke all on public.greenhouses, public.greenhouse_members, public.devices,
  public.sensor_readings, public.device_latest from public, anon, authenticated;
grant select on public.greenhouses, public.greenhouse_members, public.devices,
  public.sensor_readings, public.device_latest to authenticated;
grant update (name) on public.greenhouses to authenticated;

create policy read_own_memberships on public.greenhouse_members
  for select to authenticated using (user_id = (select auth.uid()));

create policy read_member_greenhouses on public.greenhouses
  for select to authenticated using (
    id in (select greenhouse_id from public.greenhouse_members)
  );

create policy rename_managed_greenhouses on public.greenhouses
  for update to authenticated
  using (
    id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator'))
  )
  with check (
    id in (select greenhouse_id from public.greenhouse_members where role in ('owner', 'operator'))
  );

create policy read_member_devices on public.devices
  for select to authenticated using (
    greenhouse_id in (select greenhouse_id from public.greenhouse_members)
  );

create policy read_member_sensor_readings on public.sensor_readings
  for select to authenticated using (device_id in (select id from public.devices));

create policy read_member_latest_readings on public.device_latest
  for select to authenticated using (device_id in (select id from public.devices));

commit;
