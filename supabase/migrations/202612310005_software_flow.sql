-- Separate, short-lived software-only turns. No links to credits, payouts,
-- captured images, device commands or real hardware locks.
create unlogged table greenark_iot.test_turns (
  id uuid primary key,
  machine text not null references public.machines(id),
  owner uuid not null references public.profiles(id) on delete cascade,
  ticket bigint generated always as identity,
  phase text not null check (phase in ('waiting','ready','scanning')),
  expires_at timestamptz not null,
  unique(machine,owner)
);
create index test_fifo on greenark_iot.test_turns(machine,ticket);
create unlogged table greenark_iot.event_budget (
  owner uuid primary key references public.profiles(id) on delete cascade,
  since timestamptz not null, used integer not null
);
alter table greenark_iot.test_turns enable row level security;
alter table greenark_iot.event_budget enable row level security;
revoke all on greenark_iot.test_turns,greenark_iot.event_budget from public,anon,authenticated;

create function greenark_iot.test_turn(mid text, sid uuid, op text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); cfg jsonb; t timestamptz; ahead int;
  turn greenark_iot.test_turns; seconds int;
begin
  if uid is null or sid is null or not exists(select from public.profiles where id=uid and not suspended)
     then raise exception 'Active account required'; end if;
  select settings into strict cfg from public.machines where id=mid for update;
  t:=clock_timestamp();
  delete from greenark_iot.test_turns where machine=mid and expires_at<=t;
  if op='release' or cfg->'hardwareRequired' is distinct from 'false'::jsonb or cfg->'maintenance' is distinct from 'false'::jsonb then
    delete from greenark_iot.test_turns where machine=mid and owner=uid and id=sid;
    return jsonb_build_object('phase','ended');
  end if;
  if op='join' then
    insert into greenark_iot.test_turns(id,machine,owner,phase,expires_at)
      values(sid,mid,uid,'waiting',t+interval '10 seconds') on conflict do nothing;
  end if;
  select * into turn from greenark_iot.test_turns where id=sid and owner=uid and machine=mid;
  if not found then return jsonb_build_object('phase',case when op='join' then 'busy' else 'ended' end); end if;
  select count(*) into ahead from greenark_iot.test_turns where machine=mid and ticket<turn.ticket;
  if turn.phase='waiting' then
    if ahead>0 then
      update greenark_iot.test_turns set expires_at=t+interval '10 seconds' where id=sid;
      return jsonb_build_object('phase','waiting','ahead',ahead);
    end if;
    seconds:=least(60,greatest(3,coalesce((cfg->>(case when op='join' then 'openWait' else 'turnWait' end))::int,5)));
    -- Short network allowance for the first delivery of the countdown.
    update greenark_iot.test_turns set phase='ready',expires_at=t+make_interval(secs=>seconds)+interval '1 second' where id=sid;
    return jsonb_build_object('phase','ready','seconds',seconds);
  end if;
  if turn.phase='ready' and op='open' and ahead=0 then
    turn.phase:='scanning';
  end if;
  if turn.phase='scanning' then
    update greenark_iot.test_turns set phase='scanning',expires_at=t+interval '24 seconds' where id=sid;
  end if;
  return jsonb_build_object('phase',turn.phase);
end $$;

create function greenark_iot.test_access(mid text,amount int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); cfg jsonb; allowed_count int;
begin
  if amount is null or amount not between 1 and 6 or uid is null or
    not exists(select from public.profiles where id=uid and not suspended) then return '{}';end if;
  select settings into cfg from public.machines where id=mid and settings->'hardwareRequired'='false'
    and settings->'maintenance'='false';
  if not found then return '{}';end if;
  insert into greenark_iot.event_budget as b(owner,since,used) values(uid,now(),amount)
    on conflict(owner) do update set
      used=case when b.since<=now()-interval '1 minute' then amount else least(151,b.used+amount) end,
      since=case when b.since<=now()-interval '1 minute' then now() else b.since end
    returning used into allowed_count;
  return jsonb_build_object('allowed',allowed_count<=150,'mqtt',coalesce((cfg->>'mqtt')::int,5),'ledOff',coalesce((cfg->>'ledOff')::int,3));
end $$;

-- Enforce the mode on the server too, even for a stale hardware browser.
create function greenark_iot.block_hardware_turn() returns trigger language plpgsql set search_path='' as $$
begin
  if not new.bench and exists(select from public.machines where id=new.machine and settings->'hardwareRequired'='false')
    then raise exception 'Hardware deposits are disabled during software testing'; end if;
  return new;
end $$;
create trigger check_deposit_mode before insert on public.sessions for each row execute function greenark_iot.block_hardware_turn();

create function public.software_turn(mid text,sid uuid,op text) returns jsonb language sql security invoker set search_path='' as $$
  select greenark_iot.test_turn(mid,sid,op)
$$;
create function public.test_event_access(mid text,amount int) returns jsonb language sql security invoker set search_path='' as $$
  select greenark_iot.test_access(mid,amount)
$$;
revoke all on function greenark_iot.block_hardware_turn(),greenark_iot.test_access(text,int),greenark_iot.test_turn(text,uuid,text),
  public.test_event_access(text,int),public.software_turn(text,uuid,text) from public,anon,authenticated;
grant execute on function greenark_iot.test_access(text,int),greenark_iot.test_turn(text,uuid,text),
  public.test_event_access(text,int),public.software_turn(text,uuid,text) to authenticated;

-- Opt in the existing uncommissioned machine only. New machines default to hardware mode.
update public.machines set settings=settings||'{"hardwareRequired":false,"debug":true}'::jsonb, revision=revision+1
where id='machine1' and not control_enabled and not exists(select from greenark_iot.provision where machine='machine1' and allow_control)
and not exists(select from public.sessions where machine='machine1' and state<>'ended');
