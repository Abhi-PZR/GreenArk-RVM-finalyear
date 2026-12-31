create schema greenark_private;
revoke all on schema greenark_private from public, anon, authenticated;
grant usage on schema greenark_private to authenticated;

create table public.profiles(
 id uuid primary key references auth.users on delete cascade,
 name text not null check (length(trim(name)) between 1 and 48),
 role text not null default 'user' check(role in ('user','staff','admin')),
 suspended boolean not null default false, created_at timestamptz not null default now()
);
create table public.machines(
 id text primary key check(id ~ '^[a-z][a-z0-9-]{1,38}$'),
 name text not null check(length(trim(name)) between 1 and 60),
 settings jsonb not null default '{}', bins int[] not null default '{0,0,0,0}' check(cardinality(bins)=4 and 0<=all(bins) and 100>=all(bins)),
 assigned text, revision int not null default 1, applied int not null default 0,
 status text not null default 'Offline',last_seen timestamptz
);
insert into public.machines(id,name) values('machine1','Machine 1');
create table public.sessions(
 id uuid primary key, owner uuid not null references public.profiles,
 machine text not null references public.machines, state text not null check(state in ('waiting','active','claim','ended','fault')),
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default now()
);
create unique index machine_lock on public.sessions(machine) where state in ('active','claim','fault');
create unique index user_lock on public.sessions(owner) where state <> 'ended';
create index sessions_machine on public.sessions(machine,created_at);
create index sessions_owner on public.sessions(owner);
create table public.deposits(
 id uuid primary key, session uuid not null references public.sessions,
 owner uuid not null references public.profiles,machine text not null references public.machines,
 material text not null check(material in ('metal','plastic','other')),points int not null check(points between 0 and 50 and (material<>'other' or points=0)),
 created_at timestamptz not null default now()
);
create index deposits_owner on public.deposits(owner,created_at desc);
create index deposits_session on public.deposits(session);
create index deposits_machine on public.deposits(machine,created_at desc);
create table public.claims(
 id uuid primary key, session uuid unique not null references public.sessions,
 owner uuid not null references public.profiles, machine text not null references public.machines,
 state text not null check(state in ('requested','dispensed','fault')),created_at timestamptz not null default now()
);
create index claims_owner on public.claims(owner);
create index claims_machine on public.claims(machine);
create table public.events(
 id bigint generated always as identity primary key, machine text references public.machines,
 actor uuid default auth.uid(),message text not null,details jsonb,
 created_at timestamptz not null default clock_timestamp()
);
create index events_machine on public.events(machine,created_at desc);
create index events_recent on public.events(created_at desc);

do $$
declare t text;
begin
 foreach t in array array['profiles','machines','deposits','sessions','claims','events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;
create function greenark_private.register_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,name) values(new.id,coalesce(nullif(left(trim(new.raw_user_meta_data->>'name'),48),''),'Recycler'));
 return new;
end $$;
create trigger new_greenark_user after insert on auth.users for each row execute function greenark_private.register_profile();
insert into public.profiles(id,name) select id,coalesce(nullif(left(trim(raw_user_meta_data->>'name'),48),''),'Recycler') from auth.users on conflict do nothing;

create function greenark_private.my_role() returns text language sql stable security definer set search_path='' as $$
 select role from public.profiles where id=auth.uid() and not suspended
$$;
create policy read_profile on public.profiles for select to authenticated using (id=(select auth.uid()) or (select greenark_private.my_role())='admin');
create policy read_machine on public.machines for select to authenticated using ((select greenark_private.my_role()) is not null);
create policy read_deposit on public.deposits for select to authenticated using (owner=(select auth.uid()) or (select greenark_private.my_role())='admin');
create policy read_claim on public.claims for select to authenticated using (owner=(select auth.uid()) or (select greenark_private.my_role())='admin');
create policy read_session on public.sessions for select to authenticated using (owner=(select auth.uid()) or (select greenark_private.my_role())='admin');
create policy read_event on public.events for select to authenticated using ((select greenark_private.my_role()) in ('staff','admin'));

create function greenark_private.board() returns table(alias text,points bigint,me boolean,period int)
language sql stable security definer set search_path='' as $$
 select case when p.id=auth.uid() then p.name else 'Recycler '||upper(left(p.id::text,5)) end,
 sum(d.points),p.id=auth.uid(),w.period
 from public.deposits d join public.profiles p on p.id=d.owner cross join (values(0),(7),(30)) w(period)
 where greenark_private.my_role() is not null and not p.suspended and (w.period=0 or d.created_at>=now()-w.period*interval '1 day')
 group by p.id,w.period having sum(d.points)>0 order by sum(d.points) desc,p.id
$$;
create function public.rankings() returns table(alias text,points bigint,me boolean,period int) language sql stable security invoker set search_path='' as $$select * from greenark_private.board()$$;

create function greenark_private.rename_self(new_name text) returns void language sql security definer set search_path='' as $$
 update public.profiles set name=trim(new_name) where id=auth.uid() and not suspended
$$;
create function public.rename_self(new_name text) returns void language sql security invoker set search_path='' as $$select greenark_private.rename_self(new_name)$$;

create function greenark_private.manage(op text,target text,payload jsonb) returns void language plpgsql security definer set search_path='' as $$
declare who text:=greenark_private.my_role(); note text; mid text:=target; detail jsonb; cfg jsonb:=payload->'settings';
begin
 if who is null or (who<>'admin' and not(who='staff' and op='clean')) then raise exception 'Insufficient access'; end if;
 if op='register' then
 insert into public.machines(id,name) values(target,trim(payload->>'name'));note:='Machine registered';
 elsif op='save' then
 if jsonb_typeof(cfg)<>'object' or octet_length(cfg::text)>6000 then raise exception 'Invalid settings'; end if;
 update public.machines set settings=cfg,name=trim(payload->>'name'),revision=revision+1 where id=target and revision=(payload->>'revision')::int;
 if not found then raise exception 'Settings have changed. Refresh before saving.'; end if;
 note:='Configuration saved';detail:=payload;
 elsif op='clean' then
 note:='Bin serviced · '||left(payload->>'bin',24)||' · awaiting sensor reading';
 elsif op='member' then
 if target=auth.uid()::text then raise exception 'Cannot change your own access';end if;
 update public.profiles set suspended=(payload->>'suspended')::boolean,role=payload->>'role' where id=target::uuid and role<>'admin' and payload->>'role' in ('user','staff');
 if not found then raise exception 'Cannot update member'; end if;
 mid:=null;note:='Member access updated';detail:=jsonb_build_object('member',target,'role',payload->>'role','suspended',payload->>'suspended');
 else raise exception 'Unknown operation'; end if;
 insert into public.events(machine,message,details) values(mid,note,detail);
end $$;
create function public.manage(op text,target text,payload jsonb) returns void language sql security invoker set search_path='' as $$select greenark_private.manage(op,target,payload)$$;
revoke all on all functions in schema greenark_private from public,anon,authenticated;
grant execute on function greenark_private.my_role(),greenark_private.board(),greenark_private.manage(text,text,jsonb),greenark_private.rename_self(text) to authenticated;
revoke all on function public.manage(text,text,jsonb),public.rename_self(text),public.rankings() from public,anon;
grant execute on function public.manage(text,text,jsonb),public.rename_self(text),public.rankings() to authenticated;
alter publication supabase_realtime add table public.machines,public.deposits;
