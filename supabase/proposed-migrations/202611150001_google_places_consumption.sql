-- PROPOSTA LOCAL. Não aplicar sem revisão/backup/autorização. Sem dados ou segredos de produção.
begin;
do $$ begin if current_user<>'postgres' then raise exception 'Revisar e executar como postgres'; end if; end $$;
create table private.places_budget_account (
 singleton boolean primary key default true check(singleton),
 owner_organization_id uuid not null references public.organizations(id),
 secret_hash text not null check(secret_hash ~ '^[a-f0-9]{64}$'), enabled boolean not null default false,
 daily_cycles integer not null default 10 check(daily_cycles between 0 and 100000),
 daily_search integer not null default 10 check(daily_search between 0 and 100000),
 daily_details integer not null default 10 check(daily_details between 0 and 100000),
 monthly_search integer not null default 5000 check(monthly_search between 0 and 10000000),
 monthly_details integer not null default 1000 check(monthly_details between 0 and 10000000),
 free_search integer not null default 5000 check(free_search between 0 and 10000000),
 free_details integer not null default 1000 check(free_details between 0 and 10000000),
 external_month date, external_search integer not null default 0 check(external_search between 0 and 10000000),
 external_details integer not null default 0 check(external_details between 0 and 10000000),
 -- Tetos aprovados pelo operador, sem alteração pela aplicação.
 hard_daily_cycles integer not null default 10 check(hard_daily_cycles between 0 and 100000),
 hard_daily_search integer not null default 10 check(hard_daily_search between 0 and 100000),
 hard_daily_details integer not null default 10 check(hard_daily_details between 0 and 100000),
 hard_monthly_search integer not null default 5000 check(hard_monthly_search between 0 and 10000000),
 hard_monthly_details integer not null default 1000 check(hard_monthly_details between 0 and 10000000),
 safety_approved_at timestamptz,
 external_mode text not null default 'outside_crm_only' check(external_mode='outside_crm_only'),
 external_observed_at timestamptz, external_reconciled_at timestamptz,
 external_complete boolean not null default false,
 external_max_age_seconds integer not null default 3600 check(external_max_age_seconds between 60 and 86400),
 external_guard_search integer not null default 100 check(external_guard_search between 0 and 10000000),
 external_guard_details integer not null default 100 check(external_guard_details between 0 and 10000000),
 row_version bigint not null default 1 check(row_version>0),
 check(daily_cycles<=hard_daily_cycles and daily_search<=hard_daily_search and daily_details<=hard_daily_details),
 check(monthly_search<=hard_monthly_search and monthly_details<=hard_monthly_details),
 check(hard_monthly_search<=free_search and hard_monthly_details<=free_details),
 check(not external_complete or (external_observed_at is not null and external_month is not null))
);
create table private.places_budget_organizations (
 organization_id uuid primary key references public.organizations(id),
 daily_cycles integer not null default 10 check(daily_cycles between 0 and 100000),
 daily_search integer not null default 10 check(daily_search between 0 and 100000),
 daily_details integer not null default 10 check(daily_details between 0 and 100000),
 monthly_search integer not null default 5000 check(monthly_search between 0 and 10000000),
 monthly_details integer not null default 1000 check(monthly_details between 0 and 10000000),
 row_version bigint not null default 1 check(row_version>0)
);
create table private.places_budget_cycles (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 company_id uuid not null, user_id uuid not null,
 query_hash text not null check(query_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default clock_timestamp(), period_day date not null,
 expires_at timestamptz not null, candidate_hashes text[] not null default '{}',
 account_version bigint not null, organization_version bigint not null,
 unique(organization_id,id),
 foreign key(organization_id,company_id) references public.companies(organization_id,id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id),
 check(cardinality(candidate_hashes)<=5), check(expires_at>created_at),
 check(period_day=(created_at at time zone 'UTC')::date)
);
create table private.places_budget_events (
 id uuid primary key, organization_id uuid not null, cycle_id uuid not null,
 user_id uuid not null, operation text not null check(operation in ('search','details')),
 outcome text not null default 'reserved' check(outcome in ('reserved','success','failed')),
 created_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
 unique(cycle_id,operation),
 foreign key(organization_id,cycle_id) references private.places_budget_cycles(organization_id,id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id),
 check((outcome='reserved')=(finished_at is null))
);
create index places_budget_cycles_period_idx on private.places_budget_cycles(period_day,organization_id);
create index places_budget_cycles_user_idx on private.places_budget_cycles(user_id,created_at desc);
create index places_budget_events_user_idx on private.places_budget_events(user_id,created_at desc);
create index places_budget_events_org_idx on private.places_budget_events(organization_id,created_at desc);
alter table private.places_budget_account enable row level security;
alter table private.places_budget_organizations enable row level security;
alter table private.places_budget_cycles enable row level security;
alter table private.places_budget_events enable row level security;
-- A conta/segredo não possui política de leitura. As demais políticas são somente de leitura administrativa.
create policy places_budget_org_read on private.places_budget_organizations for select to authenticated using(private.role_in(organization_id)='administrador');
create policy places_budget_cycles_read on private.places_budget_cycles for select to authenticated using(private.role_in(organization_id)='administrador');
create policy places_budget_events_read on private.places_budget_events for select to authenticated using(private.role_in(organization_id)='administrador');

create function private.bootstrap_places_budget(owner_org uuid, server_secret_sha256 text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.organization_members where organization_id=owner_org and role='administrador' and active) then raise exception 'Administrador ativo necessário' using errcode='42501'; end if;
 insert into private.places_budget_account(owner_organization_id,secret_hash) values(owner_org,server_secret_sha256);
end $$;
-- Somente o operador pode ativar após aprovação externa; o painel não ativa a API.
create function private.set_places_budget_enabled(is_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if is_enabled and not exists(select 1 from private.places_budget_account where safety_approved_at is not null and external_complete and external_month=date_trunc('month',clock_timestamp() at time zone 'UTC')::date and external_observed_at<=clock_timestamp() and external_observed_at>=clock_timestamp()-make_interval(secs=>external_max_age_seconds)) then raise exception 'Aprovação e reconciliação recente necessárias' using errcode='22023'; end if;
 update private.places_budget_account set enabled=is_enabled,row_version=row_version+1;
 if not found then raise exception 'Inicialização pendente' using errcode='55000'; end if;
end $$;

create function public.google_places_control(p_org uuid, p_secret text, p_action text, p_payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a private.places_budget_account; o private.places_budget_organizations; c private.places_budget_cycles; e private.places_budget_events;
 actor uuid := auth.uid(); role_name text; t timestamptz; today date; month_start date;
 owner_admin boolean; global_day bigint; global_month bigint; org_day bigint; org_month bigint;
 cycle uuid; request_id uuid; ids text[]; cfg jsonb; scope text; expected bigint; allowed text[];
 stats jsonb; account_stats jsonb; observed timestamptz; fresh boolean;
begin
 -- O snapshot após esperar o lock precisa refletir os commits anteriores.
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Isolamento não suportado' using errcode='0A000'; end if;
 if p_action is null or p_action not in ('report','configure','reconcile','finish','reserve_search','reserve_details') then raise exception 'Operação inválida' using errcode='22023'; end if;
 if actor is null then raise exception 'Sessão necessária' using errcode='42501'; end if;
 role_name := private.role_in(p_org)::text;
 if role_name is null or role_name not in ('administrador','gestor','comercial') then raise exception 'Acesso negado' using errcode='42501'; end if;
 if p_action='report' then select * into a from private.places_budget_account for share;
 else select * into a from private.places_budget_account for update; end if;
 -- Todas as reservas/configurações serializam pela MESMA linha da conta, inclusive entre organizações/instâncias.
 -- A associação pode ter sido revogada enquanto esta transação aguardava o lock.
 select role::text into role_name from public.organization_members where organization_id=p_org and user_id=actor and active;
 if role_name is null or role_name not in ('administrador','gestor','comercial') then raise exception 'Acesso negado' using errcode='42501'; end if;
 if a.singleton is null or length(coalesce(p_secret,'')) not between 32 and 512 or a.secret_hash<>encode(sha256(convert_to(p_secret,'UTF8')),'hex') then raise exception 'Controle indisponível' using errcode='42501'; end if;
 t := clock_timestamp(); today := (t at time zone 'UTC')::date; month_start := date_trunc('month',t at time zone 'UTC')::date;
 fresh := coalesce(a.external_complete and a.external_month=month_start and a.external_observed_at<=t and a.external_observed_at>=t-make_interval(secs=>a.external_max_age_seconds),false);
 owner_admin := role_name='administrador' and a.owner_organization_id=p_org;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>10000 then raise exception 'Payload inválido' using errcode='22023'; end if;
 select * into o from private.places_budget_organizations where organization_id=p_org;
 if p_action in ('report','configure','reconcile') and role_name<>'administrador' then raise exception 'Administrador necessário' using errcode='42501'; end if;

 if p_action='reconcile' then
  if not owner_admin then raise exception 'Conta não autorizada' using errcode='42501'; end if;
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('row_version','external_month','external_search','external_details','external_observed_at','external_complete','mode')) or p_payload->>'mode' is distinct from 'outside_crm_only' or jsonb_typeof(p_payload->'external_complete') is distinct from 'boolean' or not(p_payload ?& array['row_version','external_month','external_search','external_details','external_observed_at']) then raise exception 'Reconciliação externa inválida' using errcode='22023'; end if;
  if (p_payload->>'row_version')::bigint is distinct from a.row_version then raise exception 'Versão desatualizada' using errcode='40001'; end if;
  observed := (p_payload->>'external_observed_at')::timestamptz;
  if (p_payload->>'external_month')::date is distinct from month_start or (p_payload->>'external_search')::integer is null or (p_payload->>'external_details')::integer is null or ((p_payload->>'external_complete')::boolean and (observed is null or observed>t or observed<(month_start::timestamp at time zone 'UTC'))) then raise exception 'Cobertura externa inválida' using errcode='22023'; end if;
  if a.external_month=month_start and ((p_payload->>'external_search')::integer<a.external_search or (p_payload->>'external_details')::integer<a.external_details or observed<a.external_observed_at) then raise exception 'Reconciliação não pode retroceder no mês' using errcode='22023'; end if;
  update private.places_budget_account set external_month=month_start,external_search=(p_payload->>'external_search')::integer,external_details=(p_payload->>'external_details')::integer,external_observed_at=observed,external_complete=(p_payload->>'external_complete')::boolean,external_reconciled_at=t,row_version=row_version+1;
  insert into public.audit_events(organization_id,actor_id,action,details) values(p_org,actor,'places.external.reconciled',jsonb_build_object('mode','outside_crm_only','expected_version',a.row_version));
  return jsonb_build_object('saved',true);
 end if;

 if p_action='configure' then
  scope := p_payload->>'scope'; cfg := p_payload->'limits'; expected := (p_payload->>'row_version')::bigint;
  if jsonb_typeof(cfg) is distinct from 'object' or expected is null or scope is null or scope not in ('organization','account') then raise exception 'Configuração inválida' using errcode='22023'; end if;
  allowed := array['daily_cycles','daily_search','daily_details','monthly_search','monthly_details'];
  if scope='account' then
   if not owner_admin then raise exception 'Conta não autorizada' using errcode='42501'; end if;
  end if;
  if exists(select 1 from jsonb_object_keys(cfg) k where not(k=any(allowed))) or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('scope','limits','row_version')) then raise exception 'Campos não permitidos' using errcode='22023'; end if;
  if scope='account' then
   if a.row_version<>expected then raise exception 'Versão desatualizada' using errcode='40001'; end if;
   a := jsonb_populate_record(a,cfg);
   update private.places_budget_account set daily_cycles=a.daily_cycles,daily_search=a.daily_search,daily_details=a.daily_details,monthly_search=a.monthly_search,monthly_details=a.monthly_details,row_version=row_version+1;
  else
   if coalesce(o.row_version,0)<>expected then raise exception 'Versão desatualizada' using errcode='40001'; end if;
   if o.organization_id is null then insert into private.places_budget_organizations(organization_id) values(p_org) returning * into o; end if;
   o := jsonb_populate_record(o,cfg);
   if o.daily_cycles>a.hard_daily_cycles or o.daily_search>a.hard_daily_search or o.daily_details>a.hard_daily_details or o.monthly_search>a.hard_monthly_search or o.monthly_details>a.hard_monthly_details then raise exception 'Limite acima do teto aprovado' using errcode='22023'; end if;
   update private.places_budget_organizations set daily_cycles=o.daily_cycles,daily_search=o.daily_search,daily_details=o.daily_details,monthly_search=o.monthly_search,monthly_details=o.monthly_details,row_version=row_version+1 where organization_id=p_org;
  end if;
  -- O audit existente também é lido por Gestor: registrar campos/versão, sem valores globais restritos.
  insert into public.audit_events(organization_id,actor_id,action,details) values(p_org,actor,'places.limits.changed',jsonb_build_object('scope',scope,'changed_fields',(select jsonb_agg(k) from jsonb_object_keys(cfg) k),'expected_version',expected));
  return jsonb_build_object('saved',true);
 end if;

 if p_action='report' then
  select jsonb_build_object('day_search',count(*) filter(where evt.operation='search' and (evt.created_at at time zone 'UTC')::date=today),'day_details',count(*) filter(where evt.operation='details' and (evt.created_at at time zone 'UTC')::date=today),'month_search',count(*) filter(where evt.operation='search' and (evt.created_at at time zone 'UTC')::date>=month_start),'month_details',count(*) filter(where evt.operation='details' and (evt.created_at at time zone 'UTC')::date>=month_start),'last_query',max(evt.created_at),'pending',count(*) filter(where evt.outcome='reserved'),'failed',count(*) filter(where evt.outcome='failed')) into stats from private.places_budget_events evt where evt.organization_id=p_org;
  stats := stats || jsonb_build_object('day_cycles',(select count(*) from private.places_budget_cycles where organization_id=p_org and period_day=today),'month_reserved_pairs',(select count(*) from private.places_budget_cycles where organization_id=p_org and period_day>=month_start),'completed_cycles',(select count(*) from private.places_budget_cycles cyc where cyc.organization_id=p_org and cyc.period_day=today and (select count(*) from private.places_budget_events evt where evt.cycle_id=cyc.id and evt.outcome='success')=2));
  if owner_admin then
   select jsonb_build_object('day_cycles',count(*) filter(where period_day=today),'month_reserved_pairs',count(*) filter(where period_day>=month_start)) into account_stats from private.places_budget_cycles;
   account_stats := account_stats || (select jsonb_build_object('day_search',count(*) filter(where operation='search' and (created_at at time zone 'UTC')::date=today),'day_details',count(*) filter(where operation='details' and (created_at at time zone 'UTC')::date=today),'month_search',count(*) filter(where operation='search' and (created_at at time zone 'UTC')::date>=month_start),'month_details',count(*) filter(where operation='details' and (created_at at time zone 'UTC')::date>=month_start),'last_query',max(created_at)) from private.places_budget_events);
  end if;
  return jsonb_build_object('day',today,'month',month_start,'enabled',a.enabled,'external_fresh',fresh,'safety_approved',a.safety_approved_at is not null,'owner_admin',owner_admin,'organization',stats,'limits',case when o.organization_id is null then jsonb_build_object('daily_cycles',10,'daily_search',10,'daily_details',10,'monthly_search',5000,'monthly_details',1000,'row_version',0) else to_jsonb(o) end,'account',case when owner_admin then account_stats else null end,'account_limits',case when owner_admin then to_jsonb(a)-'secret_hash' else null end);
 end if;

 if p_action='finish' then
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('request_id','outcome','candidate_hashes')) or p_payload->>'outcome' is null or p_payload->>'outcome' not in ('success','failed') then raise exception 'Resultado inválido' using errcode='22023'; end if;
  select * into e from private.places_budget_events where id=(p_payload->>'request_id')::uuid and organization_id=p_org and user_id=actor for update;
  if e.id is null then raise exception 'Reserva indisponível' using errcode='42501'; end if;
  if e.outcome<>'reserved' then return jsonb_build_object('finished',true); end if;
  if e.operation='search' and p_payload->>'outcome'='success' then
   if jsonb_typeof(p_payload->'candidate_hashes') is distinct from 'array' then raise exception 'Identificadores necessários' using errcode='22023'; end if;
   select array_agg(value) into ids from jsonb_array_elements_text(p_payload->'candidate_hashes'); ids := coalesce(ids,'{}');
   if cardinality(ids)>5 or exists(select 1 from unnest(ids) id where id is null or id!~'^[a-f0-9]{64}$') then raise exception 'Identificadores inválidos' using errcode='22023'; end if;
   update private.places_budget_cycles set candidate_hashes=ids where id=e.cycle_id;
  end if;
  update private.places_budget_events set outcome=p_payload->>'outcome',finished_at=t where id=e.id;
  return jsonb_build_object('finished',true);
 end if;

 if p_action not in ('reserve_search','reserve_details') then raise exception 'Operação inválida' using errcode='22023'; end if;
 if not a.enabled or a.safety_approved_at is null or not fresh then raise exception 'Ativação, aprovação ou reconciliação recente pendente' using errcode='55000'; end if;
 if not exists(select 1 from public.companies where organization_id=p_org and id=(p_payload->>'company_id')::uuid and archived_at is null) then raise exception 'Empresa indisponível' using errcode='42501'; end if;
 request_id := (p_payload->>'request_id')::uuid;
 if request_id is null then raise exception 'Identificador necessário' using errcode='22023'; end if;
 if exists(select 1 from private.places_budget_events where id=request_id) then raise exception 'Requisição já reservada' using errcode='23505'; end if;
 if exists(select 1 from private.places_budget_events where user_id=actor and created_at>t-interval '5 seconds') or (select count(*) from private.places_budget_events where user_id=actor and created_at>t-interval '1 hour')>=20 then raise exception 'Limite por usuário atingido' using errcode='54000'; end if;
 if o.organization_id is null then insert into private.places_budget_organizations(organization_id) values(p_org) returning * into o; end if;
 if least(a.daily_cycles,a.daily_search,a.daily_details,a.monthly_search,a.monthly_details,a.free_search,a.free_details,o.daily_cycles,o.daily_search,o.daily_details,o.monthly_search,o.monthly_details)=0 then raise exception 'Controle pausado por limite zero' using errcode='54000'; end if;
 if p_action='reserve_search' then
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('request_id','company_id','query_hash')) or coalesce(p_payload->>'query_hash','')!~'^[a-f0-9]{64}$' then raise exception 'Busca inválida' using errcode='22023'; end if;
  if exists(select 1 from private.places_budget_cycles where user_id=actor and query_hash=p_payload->>'query_hash' and company_id=(p_payload->>'company_id')::uuid and created_at>t-interval '60 seconds') then raise exception 'Busca repetida' using errcode='23505'; end if;
  select count(*) filter(where period_day=today),count(*) filter(where period_day>=month_start),count(*) filter(where period_day=today and organization_id=p_org),count(*) filter(where period_day>=month_start and organization_id=p_org) into global_day,global_month,org_day,org_month from private.places_budget_cycles;
  if global_day>=least(a.daily_cycles,a.daily_search,a.daily_details) or org_day>=least(o.daily_cycles,o.daily_search,o.daily_details) or global_month+a.external_search+a.external_guard_search>=least(a.monthly_search,a.free_search) or global_month+a.external_details+a.external_guard_details>=least(a.monthly_details,a.free_details) or org_month>=least(o.monthly_search,o.monthly_details) then raise exception 'Orçamento esgotado' using errcode='54000'; end if;
  insert into private.places_budget_cycles(organization_id,company_id,user_id,query_hash,created_at,period_day,expires_at,account_version,organization_version) values(p_org,(p_payload->>'company_id')::uuid,actor,p_payload->>'query_hash',t,today,least(t+interval '10 minutes',(today+1)::timestamp at time zone 'UTC'),a.row_version,o.row_version) returning id into cycle;
 else
  if exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('request_id','company_id','cycle_id','place_hash')) then raise exception 'Campos não permitidos' using errcode='22023'; end if;
  select * into c from private.places_budget_cycles where id=(p_payload->>'cycle_id')::uuid and organization_id=p_org and user_id=actor and company_id=(p_payload->>'company_id')::uuid for update;
  if c.id is not null and (c.account_version<>a.row_version or c.organization_version<>o.row_version) then raise exception 'Configuração alterada; seleção expirada' using errcode='40001'; end if;
  if c.id is null or c.expires_at<=t or c.period_day<>today or not(coalesce(p_payload->>'place_hash','')=any(c.candidate_hashes)) or not exists(select 1 from private.places_budget_events where cycle_id=c.id and operation='search' and outcome='success') then raise exception 'Confirmação indisponível' using errcode='22023'; end if;
  if exists(select 1 from private.places_budget_events where cycle_id=c.id and operation='details') then raise exception 'Detalhe já reservado' using errcode='23505'; end if;
  -- Respeitar limites REDUZIDOS depois da reserva; não libera novas buscas nem restitui slots.
  if (select count(*) from private.places_budget_events where operation='details' and (created_at at time zone 'UTC')::date=today)>=a.daily_details or (select count(*) from private.places_budget_events where organization_id=p_org and operation='details' and (created_at at time zone 'UTC')::date=today)>=o.daily_details or (select count(*) from private.places_budget_events where operation='details' and (created_at at time zone 'UTC')::date>=month_start)+a.external_details+a.external_guard_details>=least(a.monthly_details,a.free_details) or (select count(*) from private.places_budget_events where organization_id=p_org and operation='details' and (created_at at time zone 'UTC')::date>=month_start)>=o.monthly_details then raise exception 'Limite de detalhes atingido' using errcode='54000'; end if;
  cycle := c.id;
 end if;
 insert into private.places_budget_events(id,organization_id,cycle_id,user_id,operation,created_at) values(request_id,p_org,cycle,actor,case when p_action='reserve_search' then 'search' else 'details' end,t);
 return jsonb_build_object('request_id',request_id,'cycle_id',cycle);
end $$;

-- ACLs somente dos novos objetos, sem alterar defaults ou permissões antigas.
do $$ declare item record; gr record; obj text; begin
 for item in select c.oid,n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('places_budget_account','places_budget_organizations','places_budget_cycles','places_budget_events') loop
  obj := format('%I.%I',item.nspname,item.relname);
  for gr in select distinct x.grantee from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x where c.oid=item.oid and x.grantee<>c.relowner loop
   execute format('revoke all on table %s from %s',obj,case when gr.grantee=0 then 'public' else quote_ident(pg_get_userbyid(gr.grantee)) end);
  end loop;
 end loop;
 for item in select p.oid,p.proowner from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname in ('bootstrap_places_budget','set_places_budget_enabled')) or (n.nspname='public' and p.proname='google_places_control') loop
  for gr in select distinct x.grantee from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=item.oid and x.grantee<>p.proowner loop
   execute format('revoke all on function %s from %s',item.oid::regprocedure,case when gr.grantee=0 then 'public' else quote_ident(pg_get_userbyid(gr.grantee)) end);
  end loop;
 end loop;
end $$;
grant select on private.places_budget_organizations,private.places_budget_cycles,private.places_budget_events to authenticated;
grant execute on function public.google_places_control(uuid,text,text,jsonb) to authenticated;
commit;
