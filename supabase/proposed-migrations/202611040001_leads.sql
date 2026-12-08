-- PROPOSTA DA ETAPA 3. Nao aplicada e fora da pasta de migrations ativas.
-- Requer core + access. Revisar e promover para supabase/migrations somente apos aprovacao.
-- Atomicidade: todos os campos, grants, politicas e triggers no mesmo commit.
begin;

alter table public.companies
 add column industry text check (length(industry)<=120),
 add column city text check (length(city)<=120),
 add column state text check (state in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
 add column phone text check (length(phone)<=40),
 add column whatsapp text check (length(whatsapp)<=40),
 add column email text check (length(email)<=254),
 add column instagram text check (length(instagram)<=200),
 add column notes text check (length(notes)<=10000),
 add column priority text not null default 'nao_definida' check (priority in ('nao_definida','baixa','media','alta','urgente')),
 add column commercial_status text not null default 'nao_classificado' check (commercial_status in ('nao_classificado','novo','em_contato','qualificado','nao_qualificado','convertido','perdido')),
 add column owner_id uuid,
 add column archived_at timestamptz,
 add column updated_at timestamptz not null default now(),
 add column row_version bigint not null default 1 check (row_version>0),
 add constraint companies_lead_owner_fk foreign key (organization_id,owner_id)
 references public.organization_members(organization_id,user_id);

-- Pesquisa parcial numa unica coluna: evita construir filtros OR com texto do usuario.
-- Sem extensoes adicionais. Busca case-insensitive; normalizacao de acentos fica futura.
alter table public.companies add column search_text text generated always as (
 lower(name || ' ' || coalesce(industry,'') || ' ' || coalesce(city,'') || ' ' ||
 coalesce(state,'') || ' ' || coalesce(email,'') || ' ' || coalesce(phone,'') || ' ' ||
 coalesce(whatsapp,'') || ' ' || coalesce(instagram,'') || ' ' || coalesce(website,''))
) stored;
create index companies_leads_page_idx on public.companies(organization_id,created_at desc,id desc) where archived_at is null;
create index companies_leads_status_idx on public.companies(organization_id,commercial_status,priority);
create index companies_leads_owner_idx on public.companies(organization_id,owner_id);
create index companies_leads_location_idx on public.companies(organization_id,state,city);

alter table public.contacts
 add column position text check (length(position)<=120),
 add column whatsapp text check (length(whatsapp)<=40),
 add column notes text check (length(notes)<=5000),
 add column archived_at timestamptz,
 add column updated_at timestamptz not null default now(),
 add column row_version bigint not null default 1 check (row_version>0),
 add constraint contacts_lead_company_identity unique(organization_id,company_id,id);

alter table public.activities
 add column company_id uuid,
 add column description text check (length(description)<=5000),
 add column updated_at timestamptz not null default now(),
 add column row_version bigint not null default 1 check (row_version>0),
 add constraint activities_lead_company_fk foreign key(organization_id,company_id)
 references public.companies(organization_id,id);
create index activities_leads_timeline_idx on public.activities(organization_id,company_id,due_at,id) where company_id is not null;

-- Preservar tarefas operacionais anteriores, sem expor dados comerciais novos.
alter policy activity_read on public.activities using (
 private.role_in(organization_id) in ('administrador','gestor','comercial') or
 (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null and company_id is null));
alter policy activity_insert on public.activities with check (
 private.role_in(organization_id) in ('administrador','gestor','comercial') or
 (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null and company_id is null));
alter policy activity_update on public.activities using (
 private.role_in(organization_id) in ('administrador','gestor','comercial') or
 (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null and company_id is null)) with check (
 private.role_in(organization_id) in ('administrador','gestor','comercial') or
 (private.role_in(organization_id)='operacional' and assigned_to=auth.uid() and deal_id is null and company_id is null));

-- Diario de interacoes: append-only para usuarios da aplicacao.
create table public.lead_interactions (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 company_id uuid not null, contact_id uuid,
 kind text not null check(kind in ('nota','ligacao','whatsapp','email','instagram','reuniao','outro')),
 summary text not null check(length(trim(summary)) between 1 and 5000),
 occurred_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid(),
 foreign key(organization_id,company_id) references public.companies(organization_id,id),
 foreign key(organization_id,company_id,contact_id) references public.contacts(organization_id,company_id,id),
 foreign key(organization_id,created_by) references public.organization_members(organization_id,user_id)
);
create index lead_interactions_timeline_idx on public.lead_interactions(organization_id,company_id,occurred_at desc,id desc);
create index lead_interactions_contact_idx on public.lead_interactions(organization_id,company_id,contact_id);
create index lead_interactions_author_idx on public.lead_interactions(organization_id,created_by);
alter table public.lead_interactions enable row level security;
revoke all on public.lead_interactions from public,anon,authenticated;
grant select on public.lead_interactions to authenticated;
grant insert(organization_id,company_id,contact_id,kind,summary,occurred_at) on public.lead_interactions to authenticated;
create policy lead_interactions_read on public.lead_interactions for select to authenticated
 using(private.role_in(organization_id) in ('administrador','gestor','comercial'));
create policy lead_interactions_insert on public.lead_interactions for insert to authenticated
 with check(private.role_in(organization_id) in ('administrador','gestor','comercial') and created_by=auth.uid());

-- SECURITY INVOKER: os triggers nao ampliam permissoes nem ignoram RLS.
create function private.touch_lead_row() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.id<>old.id or new.organization_id<>old.organization_id or new.created_at<>old.created_at then
   raise exception 'Identidade e organizacao do registro sao imutaveis' using errcode='23514';
  end if;
  new.row_version:=old.row_version+1;
 else
  new.row_version:=1;
  new.created_at:=statement_timestamp();
 end if;
 new.updated_at:=statement_timestamp();
 return new;
end;
$$;
revoke all on function private.touch_lead_row() from public,anon,authenticated;
create trigger companies_lead_version before insert or update on public.companies for each row execute function private.touch_lead_row();
create trigger contacts_lead_version before insert or update on public.contacts for each row execute function private.touch_lead_row();
create trigger activities_lead_version before insert or update on public.activities for each row execute function private.touch_lead_row();

create function private.check_company_owner() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and new.owner_id is not distinct from old.owner_id then return new; end if;
 if new.owner_id is not null and not exists(
  select 1 from public.organization_members m where m.organization_id=new.organization_id and m.user_id=new.owner_id
  and m.active and m.role in ('administrador','gestor','comercial')
 ) then raise exception 'Responsavel comercial indisponivel nesta organizacao' using errcode='23514'; end if;
 return new;
end;
$$;
revoke all on function private.check_company_owner() from public,anon,authenticated;
create trigger companies_lead_owner before insert or update on public.companies for each row execute function private.check_company_owner();

create function private.check_activity_company() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.company_id is not null and new.deal_id is not null and not exists(
  select 1 from public.deals d where d.organization_id=new.organization_id and d.id=new.deal_id and d.company_id=new.company_id
 ) then raise exception 'Negocio e atividade devem pertencer a mesma empresa' using errcode='23514'; end if;
 return new;
end;
$$;
revoke all on function private.check_activity_company() from public,anon,authenticated;
create trigger activities_lead_context before insert or update on public.activities for each row execute function private.check_activity_company();

-- Nomes da equipe para o seletor, sem ampliar a politica global de profiles.
create function public.lead_assignees(p_org uuid,p_include_inactive boolean default false)
 returns table(user_id uuid,full_name text,role public.member_role,active boolean)
 language plpgsql stable security definer set search_path='' as $$
begin
 if private.role_in(p_org) is null or private.role_in(p_org) not in ('administrador','gestor','comercial') then
  raise exception 'Acesso negado' using errcode='42501';
 end if;
 return query select m.user_id,p.full_name,m.role,m.active from public.organization_members m
 join public.profiles p on p.id=m.user_id where m.organization_id=p_org
 and m.role in ('administrador','gestor','comercial') and (m.active or p_include_inactive)
 order by p.full_name,m.user_id;
end;
$$;
revoke all on function public.lead_assignees(uuid,boolean) from public,anon,authenticated;
grant execute on function public.lead_assignees(uuid,boolean) to authenticated;

-- Cadastro opcional do primeiro contato no mesmo commit da empresa.
-- JSON mapeado explicitamente; nao aceita organization_id/autor/papel vindos do payload.
create function public.create_company_lead(p_org uuid,p_company jsonb,p_contact jsonb default null)
 returns uuid language plpgsql security invoker set search_path='' as $$
declare company uuid;
begin
 if private.role_in(p_org) is null or private.role_in(p_org) not in ('administrador','gestor','comercial') then
  raise exception 'Acesso negado' using errcode='42501';
 end if;
 if jsonb_typeof(p_company) is distinct from 'object' or
 (p_contact is not null and jsonb_typeof(p_contact) is distinct from 'object') then
  raise exception 'Dados de cadastro invalidos' using errcode='22023';
 end if;
 insert into public.companies(organization_id,name,website,industry,city,state,phone,whatsapp,email,instagram,notes,priority,commercial_status,owner_id)
 values(p_org,trim(p_company->>'name'),nullif(trim(p_company->>'website'),''),nullif(trim(p_company->>'industry'),''),
 nullif(trim(p_company->>'city'),''),nullif(trim(p_company->>'state'),''),nullif(trim(p_company->>'phone'),''),
 nullif(trim(p_company->>'whatsapp'),''),nullif(trim(p_company->>'email'),''),nullif(trim(p_company->>'instagram'),''),
 nullif(trim(p_company->>'notes'),''),coalesce(p_company->>'priority','nao_definida'),
 coalesce(p_company->>'commercial_status','nao_classificado'),nullif(p_company->>'owner_id','')::uuid)
 returning id into company;
 if p_contact is not null then
  insert into public.contacts(organization_id,company_id,full_name,email,phone,position,whatsapp,notes)
  values(p_org,company,trim(p_contact->>'full_name'),nullif(trim(p_contact->>'email'),''),nullif(trim(p_contact->>'phone'),''),
   nullif(trim(p_contact->>'position'),''),nullif(trim(p_contact->>'whatsapp'),''),nullif(trim(p_contact->>'notes'),''));
 end if;
 return company;
end;
$$;
revoke all on function public.create_company_lead(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_company_lead(uuid,jsonb,jsonb) to authenticated;
commit;
