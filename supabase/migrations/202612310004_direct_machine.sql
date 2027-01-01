-- One outstanding operation per machine. Browsers issue requests, devices
-- retrieve the authorized action over HTTPS. MQTT carries only a wake signal.
create schema greenark_iot;
revoke all on schema greenark_iot from public, anon, authenticated;
grant usage on schema greenark_iot to anon, authenticated;
create table greenark_iot.provision (
  machine text primary key references public.machines(id),
  controller_hash bytea, camera_hash bytea,
  -- This account is untrusted. Its ONLY ACL is to publish to wake topics.
  wake_password text,
  allow_control boolean not null default false,
  allow_payout boolean not null default false
);
create unlogged table greenark_iot.frames (
  session uuid primary key references public.sessions on delete cascade,
  jpeg text not null, expires_at timestamptz not null
);
alter table greenark_iot.provision enable row level security;
alter table greenark_iot.frames enable row level security;
revoke all on all tables in schema greenark_iot from public, anon, authenticated;

alter table public.machines
  add column control_enabled boolean not null default false,
  add column controller_ready boolean not null default false,
  add column camera_seen timestamptz,
  add column controller_mqtt boolean,
  add column camera_mqtt boolean;
alter table public.sessions
  add column ticket bigint generated always as identity,
  add column phase text,
  add column deadline timestamptz,
  add column version integer,
  add column queued boolean not null default false,
  add column bench boolean not null default false,
  add column cycle uuid, add column capture uuid,
  add column material text, add column attempts integer not null default 0,
  add column command_id uuid, add column taken boolean not null default false;
create index direct_fifo on public.sessions(machine,ticket) where state='waiting';
alter publication supabase_realtime add table public.sessions;

-- Caller holds the machine row lock. Expired physical operations require
-- inspection. Timeouts never stand in for safe sensor confirmations.
create function greenark_iot.sweep(mid text, cfg jsonb) returns void
language plpgsql set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
  delete from greenark_iot.frames where expires_at <= t;
  update public.sessions set state='ended',phase='ended',updated_at=t
    where machine=mid and state='waiting' and phase='waiting' and deadline<=t;
  update public.sessions set state='claim',phase='summary',updated_at=t,
    deadline=t+make_interval(secs=>coalesce((cfg->>'claimWait')::int,15))
    where machine=mid and state='active' and phase='success' and deadline<=t;
  update public.sessions set state='ended',phase='ended',updated_at=t
    where machine=mid and state in ('active','claim') and deadline<=t
      and (phase in ('ready','summary') or bench);
  update public.sessions set state='fault',phase='fault',updated_at=t
    where machine=mid and state in ('active','claim') and deadline<=t;
  if found then
    update public.claims set state='fault' where machine=mid and state='requested' and session in
      (select id from public.sessions where machine=mid and state='fault');
    insert into public.events(machine,message) values(mid,'Controller timeout. Inspect the chamber before clearing the session.');
  end if;
end $$;

create function greenark_iot.action(mid text, op text, sid uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid(); member public.profiles; m public.machines; k greenark_iot.provision;
  s public.sessions; cfg jsonb; t timestamptz; up boolean; item_count int; earned int;
  ahead int; result jsonb; image text; best float; second_best float; prediction text;
  is_test boolean:=op='test'; payout boolean; live_camera boolean;
begin
  select * into member from public.profiles where id=uid and not suspended;
  if not found then raise exception 'Sign in to an active account.'; end if;
  select * into m from public.machines where id=mid for update;
  if not found then raise exception 'Unknown machine.'; end if;
  select * into k from greenark_iot.provision where machine=mid;
  if not found then raise exception 'Machine devices are not paired yet.'; end if;
  cfg:=m.settings;
  perform greenark_iot.sweep(mid,cfg);
  t:=clock_timestamp();
  up:=coalesce(k.allow_control and m.status in ('Available','Busy') and m.revision=m.applied
       and m.last_seen>t-make_interval(secs=>3*(cfg->>'heartbeat')::int)
       and cfg->'automatic'='true' and cfg->'maintenance'='false',false);
  live_camera:=coalesce(m.camera_seen>t-interval '45 seconds' and k.camera_hash is not null,false);
  payout:=k.allow_payout and cfg->'tokens'='true';
  if op in ('join','test') then
    if not live_camera or cfg->'maintenance' is distinct from 'false'::jsonb
      then raise exception 'Camera offline or machine under maintenance.'; end if;
    if is_test then
      if cfg->'lab' is distinct from 'true'::jsonb or cfg->'esp' is distinct from 'true'::jsonb
        or not (member.role='admin' or (member.role='staff' and coalesce(cfg->>'testAccess','admin')='staff'))
        or exists(select 1 from public.sessions where machine=mid and state<>'ended')
        or (k.allow_control and (not up or m.status<>'Available' or not m.controller_ready))
        then raise exception 'Camera test unavailable.'; end if;
      insert into public.sessions(id,owner,machine,state,phase,version,bench,deadline,command_id,capture)
        values(gen_random_uuid(),uid,mid,'active','capture',m.revision,true,t+interval '15 seconds',gen_random_uuid(),gen_random_uuid())
        returning * into s;
    else
      if not up or exists(select 1 from public.sessions where machine=mid and state='fault')
        then raise exception 'Waiting for a commissioned controller and fresh status.'; end if;
      insert into public.sessions(id,owner,machine,state,phase,version,deadline)
        values(gen_random_uuid(),uid,mid,'waiting','waiting',m.revision,t+interval '12 seconds') returning * into s;
    end if;
  else
    select * into s from public.sessions where id=sid and machine=mid and owner=uid and phase is not null;
    if not found then raise exception 'Session unavailable.'; end if;
  end if;
  if s.phase='claimed' then return jsonb_build_object('phase','claimed','session',s.id); end if;
  if s.state='ended' then return jsonb_build_object('exit',true,'notice','Session closed.'); end if;
  if s.state='fault' then return jsonb_build_object('error','Session paused. Ask staff to check the machine.'); end if;
  if op='cancel' or s.version<>m.revision or (not s.bench and not up) then
    delete from greenark_iot.frames where session=s.id;
    if s.bench or s.phase in ('waiting','ready','success','summary') then
      update public.sessions set state='ended',phase='ended',updated_at=t where id=s.id;
      return jsonb_build_object('exit',true);
    end if;
    update public.sessions set state='fault',phase='fault',updated_at=t where id=s.id;
    update public.claims set state='fault' where session=s.id and state='requested';
    return jsonb_build_object('error','Interrupted cycle. Inspection required.');
  end if;
  if s.bench and (cfg->'lab'<>'true' or cfg->'esp'<>'true' or
    (member.role<>'admin' and not (member.role='staff' and coalesce(cfg->>'testAccess','admin')='staff')))
    then raise exception 'Test access revoked.'; end if;
  select count(*),coalesce(sum(points),0) into item_count,earned from public.deposits where session=s.id;
  if s.phase='waiting' then
    select count(*) into ahead from public.sessions where machine=mid and
      (state in ('active','claim','fault') or (state='waiting' and ticket<s.ticket));
    if ahead=0 and m.controller_ready and m.status='Available' and live_camera then
      update public.sessions set state='active',phase='ready',updated_at=t,
        deadline=t+make_interval(secs=>coalesce((cfg->>(case when s.queued then 'turnWait' else 'openWait' end))::int,5))
        where id=s.id returning * into s;
    elsif not s.queued or s.deadline<t+interval '7 seconds' then
      update public.sessions set queued=true,deadline=t+interval '12 seconds' where id=s.id returning * into s;
    end if;
  end if;
  if op='open' and not s.bench and s.phase in ('ready','success') and item_count<least(5,(cfg->>'maximum')::int)
     and live_camera and m.controller_ready and m.status='Available' then
    update public.sessions set phase='opening',cycle=gen_random_uuid(),capture=null,material=null,attempts=0,
      command_id=gen_random_uuid(),taken=false,updated_at=t,deadline=t+make_interval(secs=>coalesce((cfg->>'mqtt')::int,5))
      where id=s.id returning * into s;
  elsif op='scores' and not s.bench and s.phase='classify' and payload->>'capture'=s.capture::text then
    if jsonb_typeof(payload->'scores')='array' and jsonb_array_length(payload->'scores')=3 then
      with vals as (
        select (array['metal','other','plastic'])[n] as label,(v::text)::float as score
        from jsonb_array_elements(payload->'scores') with ordinality as q(v,n)
        where jsonb_typeof(v)='number'
      ) select (array_agg(label order by score desc))[1],max(score),(array_agg(score order by score desc))[2]
        into prediction,best,second_best from vals
        having count(*)=3 and min(score)>=0 and max(score)<=1 and abs(sum(score)-1)<0.001;
    end if;
    delete from greenark_iot.frames where session=s.id;
    if prediction is null or best*100<(cfg->>'confidence')::float or (best-second_best)*100<(cfg->>'margin')::float then
      if s.attempts >= coalesce((cfg->>'attempts')::int,2) then
        update public.sessions set state='fault',phase='fault',updated_at=t where id=s.id;
        return jsonb_build_object('error','Uncertain item. Staff assistance required.');
      end if;
      update public.sessions set phase='capture',capture=gen_random_uuid(),attempts=attempts+1,command_id=gen_random_uuid(),
        taken=false,updated_at=t,deadline=t+interval '15 seconds' where id=s.id returning * into s;
    else
      update public.sessions set phase='position',material=prediction,command_id=gen_random_uuid(),
        taken=false,updated_at=t,deadline=t+make_interval(secs=>coalesce((cfg->>'mqtt')::int,5)) where id=s.id returning * into s;
    end if;
  elsif op='end' and s.phase='success' then
    update public.sessions set state='claim',phase='summary',updated_at=t,
      deadline=t+make_interval(secs=>coalesce((cfg->>'claimWait')::int,15)) where id=s.id returning * into s;
  elsif op='claim' and payout and s.phase='summary' and earned>0 and not s.bench and m.controller_ready then
    insert into public.claims(id,session,owner,machine,state) values(gen_random_uuid(),s.id,uid,mid,'requested');
    update public.sessions set phase='paying',command_id=gen_random_uuid(),taken=false,updated_at=t,
      deadline=t+make_interval(secs=>coalesce((cfg->>'mqtt')::int,5)) where id=s.id returning * into s;
  elsif op not in ('sync','join','test') then
    raise exception 'Action unavailable for this session.';
  end if;
  result:=jsonb_build_object('session',s.id,'phase',s.phase,'queued',s.queued,'position',coalesce(ahead,0),
    'capture',s.capture,'rewardEnabled',coalesce(payout,false),'remainingMs',greatest(0,extract(epoch from (s.deadline-t))*1000),
    'deposits',coalesce((select jsonb_agg(to_jsonb(d) order by created_at) from public.deposits d where d.session=s.id),'[]'::jsonb));
  if s.phase='classify' and (payload->>'seen') is distinct from s.capture::text then
    select jpeg into image from greenark_iot.frames where session=s.id and expires_at>t;
    if image is not null then
      result:=result||jsonb_build_object('image','data:image/jpeg;base64,'||image);
      if s.bench then
        delete from greenark_iot.frames where session=s.id;
        update public.sessions set phase='ended',state='ended',updated_at=t where id=s.id;
      end if;
    end if;
  end if;
  if s.phase in ('opening','position','tip','paying','capture') and not s.taken then
    result:=result||jsonb_build_object('wake',case when s.phase='capture' then 'camera' else 'controller' end,
       'command',s.command_id);
  end if;
  if op in ('join','test') and k.wake_password is not null then
    result:=result||jsonb_build_object('wakePassword',k.wake_password);
  end if;
  return result;
end $$;

-- Devices use different high-entropy credentials. Send the secret in the
-- request body over TLS. No database service key belongs on either board.
create function greenark_iot.device(mid text, kind text, secret text, op text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  k greenark_iot.provision; m public.machines; s public.sessions; cfg jsonb;
  t timestamptz; who text; ttl integer; points int; n int; response jsonb:='{}';
  p jsonb:=coalesce(payload,'{}'::jsonb); jpeg text; cmd text;
  wait_time numeric:=0; level integer; bin_index integer;
begin
  select * into k from greenark_iot.provision where machine=mid;
  if not found or kind is null or kind not in ('controller','camera') or coalesce(length(secret),0)<32
     or extensions.digest(secret,'sha256') is distinct from
      (case when kind='controller' then k.controller_hash else k.camera_hash end)
    then raise exception 'Device authorization failed.'; end if;
  select * into strict m from public.machines where id=mid for update;
  cfg:=m.settings;
  perform greenark_iot.sweep(mid,cfg);
  t:=clock_timestamp();
  if op='status' then
    if kind='controller' then
      if coalesce(p->>'status','') not in ('Available','Busy','Offline','Fault') or jsonb_typeof(p->'applied') is distinct from 'number'
        then raise exception 'Invalid controller status.'; end if;
      if p ? 'bins' then
        if jsonb_typeof(p->'bins') is distinct from 'array' or jsonb_array_length(p->'bins')<>4 or exists(
          select from jsonb_array_elements(p->'bins') x where jsonb_typeof(x)<>'number' or (x::text)::int not between 0 and 100)
          then raise exception 'Invalid bin readings.'; end if;
        for bin_index in 1..4 loop
          level:=(p->'bins'->>(bin_index-1))::int;
          if (level>=(cfg->>'warning')::int and m.bins[bin_index]<(cfg->>'warning')::int)
             or (level>=(cfg->>'critical')::int and m.bins[bin_index]<(cfg->>'critical')::int) then
            insert into public.events(machine,message,details) values(mid,
              case when level>=(cfg->>'critical')::int then 'Critical fill level' else 'Cleaning needed' end
              ||' · '||(array['Plastic','Metal','Other','Substitute'])[bin_index]||' · '||level||'%',
              jsonb_build_object('bin',bin_index,'level',level));
          end if;
        end loop;
      end if;
      update public.machines set control_enabled=k.allow_control,controller_mqtt=p->'mqtt'='true',status=p->>'status',applied=(p->>'applied')::int,last_seen=t,
        controller_ready=coalesce(k.allow_control and p->'safe'='true' and p->>'status'='Available' and (p->>'applied')::int=m.revision,false),
        bins=case when p ? 'bins' then array(select value::int from jsonb_array_elements_text(p->'bins')) else bins end,
        assigned=case when p ? 'assigned' then p->>'assigned' else assigned end
        where id=mid;
      if (p->>'applied')::int<>m.revision then response:=jsonb_build_object('settings',cfg); end if;
    else
      update public.machines set camera_seen=t,camera_mqtt=p->'mqtt'='true' where id=mid;
    end if;
    return response||jsonb_build_object('revision',m.revision,'control',k.allow_control,'heartbeat',cfg->'heartbeat');
  end if;
  select * into s from public.sessions where machine=mid and state in ('active','claim') and phase is not null;
  if not found then return response; end if;
  who:=case when s.phase='capture' then 'camera' else 'controller' end;
  if who<>kind or s.version<>m.revision or cfg->'maintenance' is distinct from 'false'::jsonb
     or not exists(select 1 from public.profiles where id=s.owner and not suspended) then return response; end if;
  if s.bench then
    if kind<>'camera' or cfg->'lab' is distinct from 'true'::jsonb or cfg->'esp' is distinct from 'true'::jsonb
       or not exists(select 1 from public.profiles where id=s.owner and (role='admin' or (role='staff' and cfg->>'testAccess'='staff')))
      then return response; end if;
  elsif not k.allow_control or m.applied<>m.revision or m.status not in ('Available','Busy') or m.last_seen is null
    or m.last_seen<=t-make_interval(secs=>3*(cfg->>'heartbeat')::int) or cfg->'automatic' is distinct from 'true'::jsonb
    then return response;
  end if;
  if op='take' then
    cmd:=case s.phase when 'opening' then 'lid' when 'position' then 'sort' when 'tip' then 'tip'
         when 'paying' then 'reward' when 'capture' then 'capture' end;
    if cmd is null or s.taken or s.command_id is null or s.deadline<=t or
      (cmd in ('lid','reward') and (not m.controller_ready or m.status<>'Available')) or
      (cmd='lid' and (m.camera_seen is null or m.camera_seen<=t-interval '45 seconds')) or
      (cmd='reward' and (not k.allow_payout or cfg->'tokens' is distinct from 'true'::jsonb)) then return response; end if;
    if cmd='capture' and not s.bench then
      wait_time:=case when s.attempts>1 then coalesce((cfg->>'retry')::numeric,2)
                  else coalesce((cfg->>'settle')::numeric,1)+coalesce((cfg->>'capture')::numeric,1) end;
    end if;
    ttl:=case cmd when 'lid' then (cfg->>'lid')::int+5 when 'sort' then (cfg->>'position')::int+3
      when 'tip' then ceil((cfg->>'tray')::numeric)::int+(cfg->>'returnTime')::int+4
      when 'reward' then (cfg->>'reward')::int+4 else 15+ceil(wait_time)::int end;
    update public.sessions set taken=true,deadline=t+make_interval(secs=>ttl),updated_at=t where id=s.id;
    if cfg->'diagnostics' is distinct from 'false'::jsonb then
      insert into public.events(machine,message,details) values(mid,'Device accepted request',jsonb_build_object('action',cmd,'device',kind));
    end if;
    if kind='controller' then update public.machines set controller_ready=false where id=mid; end if;
    return jsonb_build_object('action',cmd,'commandId',s.command_id,'session',s.id,'cycle',s.cycle,
      'capture',s.capture,'revision',s.version,'material',s.material,'test',s.bench,
      'claim',(select id from public.claims where session=s.id and state='requested'),
      'startAt',floor(extract(epoch from (t+make_interval(secs=>wait_time)))*1000),
      'expiresAt',floor(extract(epoch from (t+make_interval(secs=>wait_time)+
        least(interval '5 seconds',s.deadline-t)))*1000));
  end if;
  if not s.taken or s.command_id is null or p->>'commandId' is distinct from s.command_id::text
    or p->>'session' is distinct from s.id::text or p->>'cycle' is distinct from s.cycle::text
    then raise exception 'Invalid or expired acknowledgment.'; end if;
  if op='fault' then
    update public.sessions set phase=case when bench then 'ended' else 'fault' end,
      state=case when bench then 'ended' else 'fault' end, updated_at=t where id=s.id;
    update public.claims set state='fault' where session=s.id and state='requested';
    insert into public.events(machine,message) values(mid,'Device fault. Check the machine.');
  elsif kind='camera' then
    jpeg:=p->>'jpeg';
    if op is distinct from 'image' or p->>'capture' is distinct from s.capture::text or jpeg is null or
      length(jpeg) not between 100 and 90000 or jpeg !~ '^/9j/[a-zA-Z0-9+/]+={0,2}$'
      then raise exception 'Invalid camera response.'; end if;
    insert into greenark_iot.frames(session,jpeg,expires_at) values(s.id,jpeg,t+interval '20 seconds');
    update public.sessions set phase='classify',taken=false,updated_at=t,
      deadline=t+make_interval(secs=>coalesce((cfg->>'inference')::int,10)) where id=s.id;
  elsif op='open' and s.phase='opening' then
    update public.sessions set phase='open',updated_at=t,deadline=t+make_interval(secs=>(cfg->>'lid')::int+5) where id=s.id;
  elsif op='detected' and s.phase='open' then
    update public.sessions set phase='detected',updated_at=t,
      deadline=t+make_interval(secs=>ceil((cfg->>'delay')::numeric+(cfg->>'settle')::numeric+(cfg->>'capture')::numeric)::int+5) where id=s.id;
  elsif op='closed' and s.phase='detected' and p->'lidClosed'='true' and p->'oneItem'='true' and p->'clear'='true' then
    update public.sessions set phase='capture',capture=gen_random_uuid(),command_id=gen_random_uuid(),taken=false,
      attempts=1,updated_at=t,deadline=t+interval '15 seconds' where id=s.id;
  elsif op='empty' and s.phase='open' and p->'lidClosed'='true' and p->'safe'='true' then
    select count(*) into n from public.deposits where session=s.id;
    update public.sessions set phase=case when n>0 then 'summary' else 'ended' end,
      state=case when n>0 then 'claim' else 'ended' end,taken=false,updated_at=t,
      deadline=t+make_interval(secs=>coalesce((cfg->>'claimWait')::int,15)) where id=s.id;
    update public.machines set controller_ready=true,status='Available',last_seen=t where id=mid;
  elsif op='positioned' and s.phase='position' and p->>'capture'=s.capture::text and p->'aligned'='true'
    and p->'lidClosed'='true' and p->'capacityOk'='true' and p->>'material'=s.material then
    update public.sessions set phase='tip',taken=false,command_id=gen_random_uuid(),updated_at=t,
      deadline=t+make_interval(secs=>coalesce((cfg->>'mqtt')::int,5)) where id=s.id;
  elsif op='deposited' and s.phase='tip' and p->>'capture'=s.capture::text and p->>'material'=s.material and
    p->'dropConfirmed'='true' and p->'trayHome'='true' and p->'lidClosed'='true' and p->'safe'='true' then
    points:=case when s.material='other' then 0 else (cfg->>s.material)::int end;
    insert into public.deposits(id,session,owner,machine,material,points) values(s.cycle,s.id,s.owner,mid,s.material,points);
    select count(*) into n from public.deposits where session=s.id;
    update public.sessions set phase='success',taken=false,updated_at=t,
      deadline=t+case when n>=least(5,(cfg->>'maximum')::int) then interval '1.6 seconds'
                      else make_interval(secs=>coalesce((cfg->>'decision')::int,10)) end where id=s.id;
    update public.machines set controller_ready=true,status='Available',last_seen=t where id=mid;
  elsif op='claimed' and s.phase='paying' and k.allow_payout and cfg->'tokens'='true'
    and p->'safe'='true' and p->'dispensed'='true' then
    update public.claims set state='dispensed' where session=s.id and state='requested' and id::text=p->>'claim';
    if not found then raise exception 'Claim mismatch.'; end if;
    update public.sessions set phase='claimed',state='ended',taken=false,updated_at=t where id=s.id;
    update public.machines set controller_ready=true,status='Available',last_seen=t where id=mid;
  else raise exception 'Unexpected or unsafe device event.';
  end if;
  return jsonb_build_object('accepted',true);
end $$;

create function public.greenark_action(mid text, op text, sid uuid, payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select greenark_iot.action(mid,op,sid,payload)
$$;
create function public.greenark_device(mid text, kind text, secret text, op text, payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select greenark_iot.device(mid,kind,secret,op,payload)
$$;
revoke all on all functions in schema greenark_iot from public, anon, authenticated;
revoke all on function public.greenark_device(text,text,text,text,jsonb), public.greenark_action(text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.greenark_device(text,text,text,text,jsonb), greenark_iot.device(text,text,text,text,jsonb) to anon;
grant execute on function public.greenark_action(text,text,uuid,jsonb), greenark_iot.action(text,text,uuid,jsonb) to authenticated;
