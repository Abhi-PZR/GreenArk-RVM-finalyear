-- Machine-scoped permission for on-device photos only. Profiles already have
-- RLS and can only be read by the member or an administrator.
alter table public.profiles
  add column photo_test_machines text[] not null default '{}'::text[];

comment on column public.profiles.photo_test_machines is
  'Machine IDs for local photo tests when the operator selects photo testing access. No ESP32, staff or admin rights.';
revoke update (photo_test_machines) on public.profiles from public, anon, authenticated;
