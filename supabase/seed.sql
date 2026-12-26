-- Local development fixtures. These accounts share a public demo password.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000', demo.id::uuid, 'authenticated', 'authenticated',
  demo.email, extensions.crypt('SmartFarmDemo!2026', extensions.gen_salt('bf')),
  now(), '', '', '', '',
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
from (values
  ('10000000-0000-4000-8000-000000000001', 'owner.north@smartfarm.example'),
  ('10000000-0000-4000-8000-000000000002', 'viewer.north@smartfarm.example'),
  ('10000000-0000-4000-8000-000000000003', 'operator.north@smartfarm.example'),
  ('10000000-0000-4000-8000-000000000004', 'owner.south@smartfarm.example')
) as demo(id, email)
on conflict (id) do nothing;

insert into auth.identities (user_id, provider_id, identity_data, provider, created_at, updated_at)
select id, id::text, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  'email', now(), now()
from auth.users
where id in (
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004'
)
on conflict (provider_id, provider) do nothing;

insert into public.greenhouses (id, name, timezone) values
  ('20000000-0000-4000-8000-000000000001', 'North Greenhouse', 'UTC'),
  ('20000000-0000-4000-8000-000000000002', 'South Greenhouse', 'UTC')
on conflict (id) do nothing;

insert into public.greenhouse_members (greenhouse_id, user_id, role) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'viewer'),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'operator'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', 'owner')
on conflict (greenhouse_id, user_id) do nothing;

insert into public.devices (id, greenhouse_id, mqtt_identity, name) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'north-01', 'North sensor'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'south-01', 'South sensor'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'north-02', 'North spare sensor')
on conflict (id) do nothing;

insert into public.sensor_readings (
  device_id, message_id, observed_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
) values
  ('30000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', now() - interval '20 minutes', 23.8, 65, 38, 12000),
  ('30000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', now() - interval '5 minutes', 24.2, 63, 36, 13750),
  ('30000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000003', now() - interval '4 minutes', 27.6, 55, 42, 21200)
on conflict (device_id, message_id) do nothing;

insert into public.device_latest (
  device_id, observed_at, received_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
)
select distinct on (device_id)
  device_id, observed_at, received_at, temperature_c, humidity_pct, soil_moisture_pct, light_lux
from public.sensor_readings
where message_id in (
  '40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002',
  '40000000-0000-4000-8000-000000000003'
)
order by device_id, observed_at desc
on conflict (device_id) do nothing;
