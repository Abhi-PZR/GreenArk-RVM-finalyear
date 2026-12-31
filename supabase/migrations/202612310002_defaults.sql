-- The event trigger is invoked internally by PostgreSQL. It needs no API grants.
do $$
begin
 if to_regprocedure('public.rls_auto_enable()') is not null then
 revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
 end if;
end $$;

alter table public.machines alter column settings set default '{
  "lid": 6,
  "delay": 2,
  "settle": 1,
  "capture": 1,
  "inference": 10,
  "retry": 2,
  "position": 5,
  "tray": 2,
  "returnTime": 3,
  "reward": 5,
  "idle": 60,
  "queue": 30,
  "mqtt": 5,
  "reading": 5,
  "heartbeat": 10,
  "maximum": 5,
  "plastic": 3,
  "metal": 5,
  "confidence": 80,
  "margin": 15,
  "attempts": 2,
  "warning": 80,
  "overflow": 85,
  "critical": 90,
  "retries": 3,
  "volume": 65,
  "automatic": true,
  "lab": false,
  "esp": false,
  "camera": false,
  "upload": false,
  "tokens": false,
  "maintenance": false,
  "sound": false,
  "haptics": true,
  "animate": true,
  "celebrate": true,
  "speed": "Normal",
  "model": "11"
}'::jsonb;
update public.machines set settings=default where settings='{}'::jsonb;
alter table public.machines add constraint settings_safety check (
 jsonb_typeof(settings)='object' and settings ?& array['lid','maximum','warning','overflow','critical','plastic','metal','tokens','automatic','maintenance','lab','model','confidence']
 and (settings->>'lid')::numeric between 3 and 20 and (settings->>'maximum')::int between 1 and 5
 and (settings->>'plastic')::int between 0 and 50 and (settings->>'metal')::int between 0 and 50
 and (settings->>'warning')::int < (settings->>'overflow')::int and (settings->>'overflow')::int < (settings->>'critical')::int
 and (settings->>'critical')::int <= 100 and (settings->>'confidence')::int between 50 and 100 and settings->>'model' in ('11','26')
);
