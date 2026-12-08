begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create type public.member_role as enum ('administrador','gestor','comercial','operacional');
create table public.organizations (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 2 and 160), created_at timestamptz not null default now()
);
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null default '' check(length(full_name)<=160), created_at timestamptz not null default now()
);
create table public.organization_members (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete restrict,
 role public.member_role not null, active boolean not null default true,
 created_at timestamptz not null default now(), primary key(organization_id,user_id)
);
create index members_user_idx on public.organization_members(user_id,organization_id) where active;
create table public.companies (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(length(trim(name)) between 1 and 200), website text, created_at timestamptz not null default now(), unique(organization_id,id)
);
create table public.contacts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 company_id uuid, full_name text not null check(length(trim(full_name)) between 1 and 160), email text, phone text,
 created_at timestamptz not null default now(), unique(organization_id,id),
 foreign key(organization_id,company_id) references public.companies(organization_id,id)
);
create table public.pipelines (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(length(trim(name)) between 1 and 160), created_at timestamptz not null default now(), unique(organization_id,id)
);
create table public.pipeline_stages (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), pipeline_id uuid not null,
 name text not null check(length(trim(name)) between 1 and 160), position integer not null check(position>=0),
 unique(organization_id,pipeline_id,id), unique(pipeline_id,position),
 foreign key(organization_id,pipeline_id) references public.pipelines(organization_id,id)
);
create table public.deals (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 pipeline_id uuid not null, stage_id uuid not null, company_id uuid, contact_id uuid, owner_id uuid,
 title text not null check(length(trim(title)) between 1 and 200), amount numeric(14,2) not null default 0 check(amount>=0),
 status text not null default 'aberto' check(status in ('aberto','ganho','perdido')), created_at timestamptz not null default now(), unique(organization_id,id),
 foreign key(organization_id,pipeline_id,stage_id) references public.pipeline_stages(organization_id,pipeline_id,id),
 foreign key(organization_id,company_id) references public.companies(organization_id,id),
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id),
 foreign key(organization_id,owner_id) references public.organization_members(organization_id,user_id)
);
create table public.activities (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), deal_id uuid, assigned_to uuid,
 title text not null check(length(trim(title)) between 1 and 200), due_at timestamptz, completed_at timestamptz, created_at timestamptz not null default now(),
 foreign key(organization_id,deal_id) references public.deals(organization_id,id),
 foreign key(organization_id,assigned_to) references public.organization_members(organization_id,user_id)
);
create table public.audit_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), actor_id uuid,
 action text not null, entity_id uuid, details jsonb not null default '{}', created_at timestamptz not null default now()
);
-- Convites da aplicação são independentes do provisionamento de identidade no Auth.
create table public.organization_invitations (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 email text not null check(length(email)<=254 and email=lower(trim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
 role public.member_role not null, token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'), invited_by uuid not null references public.profiles(id),
 expires_at timestamptz not null default now()+interval '48 hours', accepted_at timestamptz, revoked_at timestamptz, created_at timestamptz not null default now()
);
create index invitations_org_idx on public.organization_invitations(organization_id,email);
create index contacts_company_idx on public.contacts(organization_id,company_id);
create index stages_pipeline_idx on public.pipeline_stages(organization_id,pipeline_id);
create index deals_stage_idx on public.deals(organization_id,pipeline_id,stage_id);
create index deals_company_idx on public.deals(organization_id,company_id);
create index deals_contact_idx on public.deals(organization_id,contact_id);
create index deals_owner_idx on public.deals(organization_id,owner_id);
create index activities_due_idx on public.activities(organization_id,due_at);
create index activities_deal_idx on public.activities(organization_id,deal_id);
create index activities_assignee_idx on public.activities(organization_id,assigned_to);
create index audit_org_date_idx on public.audit_events(organization_id,created_at desc);

create function private.role_in(org uuid) returns public.member_role language sql stable security definer set search_path='' as $$
 select role from public.organization_members where organization_id=org and user_id=auth.uid() and active;
$$;
revoke all on function private.role_in(uuid) from public;
grant execute on function private.role_in(uuid) to authenticated;

create function private.new_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.profiles(id) values(new.id) on conflict do nothing; return new; end;
$$;
revoke all on function private.new_profile() from public;
create trigger auth_user_profile after insert on auth.users for each row execute function private.new_profile();
insert into public.profiles(id) select id from auth.users on conflict do nothing;

do $$ declare t text; begin
 foreach t in array array['organizations','profiles','organization_members','companies','contacts','pipelines','pipeline_stages','deals','activities','audit_events','organization_invitations'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 end loop;
end $$;
grant select on public.organizations,public.organization_members,public.organization_invitations,public.audit_events to authenticated;
grant select,update(full_name) on public.profiles to authenticated;
create policy profile_self_read on public.profiles for select to authenticated using(id=auth.uid());
create policy profile_self_update on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy organization_read on public.organizations for select to authenticated using(private.role_in(id) is not null);
create policy members_read on public.organization_members for select to authenticated using(private.role_in(organization_id) is not null);
create policy invitations_read on public.organization_invitations for select to authenticated using(private.role_in(organization_id)='administrador');
create policy audit_read on public.audit_events for select to authenticated using(private.role_in(organization_id) in ('administrador','gestor'));

do $$ declare t text; roles text; begin
 foreach t in array array['companies','contacts','pipelines','pipeline_stages','deals','activities'] loop
 execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 roles := case when t='activities' then '''administrador'',''gestor'',''comercial'',''operacional''' when t in ('pipelines','pipeline_stages') then '''administrador'',''gestor''' else '''administrador'',''gestor'',''comercial''' end;
 -- Operacional não lê dados comerciais. Atividades vinculadas a negócios são restritas ao comercial.
 execute format('create policy read_rows on public.%I for select to authenticated using (private.role_in(organization_id) in (%s))',t,roles || case when t in ('pipelines','pipeline_stages') then ',''comercial''' else '' end);
 execute format('create policy insert_rows on public.%I for insert to authenticated with check (private.role_in(organization_id) in (%s))',t,roles);
 execute format('create policy update_rows on public.%I for update to authenticated using (private.role_in(organization_id) in (%s)) with check (private.role_in(organization_id) in (%s))',t,roles,roles);
 execute format('create policy delete_rows on public.%I for delete to authenticated using (private.role_in(organization_id) in (''administrador'',''gestor''))',t);
 end loop;
end $$;
-- Operacional só acessa atividades sem negócio associado e atribuídas a si.
drop policy read_rows on public.activities;
drop policy insert_rows on public.activities;
drop policy update_rows on public.activities;
create policy activity_read on public.activities for select to authenticated using(private.role_in(organization_id) in ('administrador','gestor','comercial') or (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null));
create policy activity_insert on public.activities for insert to authenticated with check(private.role_in(organization_id) in ('administrador','gestor','comercial') or (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null));
create policy activity_update on public.activities for update to authenticated using(private.role_in(organization_id) in ('administrador','gestor','comercial') or (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null)) with check(private.role_in(organization_id) in ('administrador','gestor','comercial') or (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null));
commit;
