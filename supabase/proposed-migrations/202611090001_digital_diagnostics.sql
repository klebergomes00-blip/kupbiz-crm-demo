-- PROPOSTA 4.2: NAO executar remotamente sem revisao e autorizacao.
-- Dependencias: core + access + Leads efetivamente conferidos no banco alvo.
-- Somente objetos novos; nao reaplica nem altera as migracoes anteriores.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
 if to_regprocedure('private.role_in(uuid)') is null or to_regprocedure('auth.uid()') is null
  or to_regclass('public.audit_events') is null or to_regclass('public.lead_interactions') is null
  or (select count(*) from information_schema.columns where table_schema='public' and table_name='companies'
      and column_name in ('id','organization_id','name','industry','city','state','website','archived_at'))<>8
 then raise exception 'Dependencias core/access/Leads precisam de conferencia' using errcode='55000'; end if;
 if not has_schema_privilege('authenticated','private','USAGE') or has_schema_privilege('anon','private','USAGE')
 then raise exception 'Protecao existente do schema private precisa de revisao' using errcode='55000'; end if;
end $$;

create table public.digital_rubric_versions (
 version text primary key check(length(version) between 1 and 40),
 title text not null check(length(title) between 1 and 200),
 rules text not null,
 published boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.digital_rubric_criteria (
 rubric_version text not null references public.digital_rubric_versions(version),
 code text not null,
 kind text not null check(kind in ('score','advertising')),
 category text not null check(category in ('google','social','web','positioning')),
 question text not null,
 score_0 text, score_1 text, score_2 text,
 not_evaluated_when text not null, not_applicable_when text not null,
 evidence_guidance text not null,
 weight numeric(6,3) not null,
 allows_na boolean not null default true,
 position smallint not null check(position>0),
 primary key(rubric_version,code), unique(rubric_version,code,kind), unique(rubric_version,position),
 check((kind='score' and weight>0 and score_0 is not null and score_1 is not null and score_2 is not null)
    or (kind='advertising' and weight=0 and score_0 is null and score_1 is null and score_2 is null))
);

create table public.digital_diagnostics (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 company_id uuid not null,
 rubric_version text not null references public.digital_rubric_versions(version),
 previous_diagnostic_id uuid,
 title text not null check(length(trim(title)) between 1 and 200),
 reference_at timestamptz not null default now(),
 company_snapshot jsonb not null check(jsonb_typeof(company_snapshot)='object'),
 status text not null default 'draft' check(status in ('draft','finalized')),
 commercial_summary text not null default '' check(length(commercial_summary)<=10000),
 score_snapshot jsonb,
 created_by uuid not null default auth.uid(), updated_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 finalized_at timestamptz, finalized_by uuid,
 archived_at timestamptz, archived_by uuid, archive_reason text,
 row_version bigint not null default 1 check(row_version>0),
 unique(organization_id,id), unique(organization_id,id,rubric_version), unique(organization_id,company_id,id),
 foreign key(organization_id,company_id) references public.companies(organization_id,id),
 foreign key(organization_id,company_id,previous_diagnostic_id) references public.digital_diagnostics(organization_id,company_id,id),
 foreign key(organization_id,created_by) references public.organization_members(organization_id,user_id),
 foreign key(organization_id,updated_by) references public.organization_members(organization_id,user_id),
 foreign key(organization_id,finalized_by) references public.organization_members(organization_id,user_id),
 foreign key(organization_id,archived_by) references public.organization_members(organization_id,user_id),
 check(previous_diagnostic_id is distinct from id),
 check((status='draft' and finalized_at is null and finalized_by is null and score_snapshot is null)
    or (status='finalized' and finalized_at is not null and finalized_by is not null and score_snapshot is not null
      and length(trim(commercial_summary))>0)),
 check((archived_at is null and archived_by is null and archive_reason is null)
    or (archived_at is not null and archived_by is not null and archive_reason is not null and length(trim(archive_reason)) between 1 and 1000))
);

create table public.digital_diagnostic_channels (
 organization_id uuid not null, diagnostic_id uuid not null,
 channel text not null check(channel in ('google','social','web')),
 presence text not null default 'unknown' check(presence in ('unknown','present','absent','not_applicable')),
 evidence text not null default '' check(length(evidence)<=5000),
 source_url text check(source_url is null or (length(source_url)<=2048 and source_url ~ '^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]@]*)?$')),
 observed_at timestamptz,
 primary key(organization_id,diagnostic_id,channel),
 foreign key(organization_id,diagnostic_id) references public.digital_diagnostics(organization_id,id),
 check(presence='unknown' or (length(trim(evidence))>0 and observed_at is not null)),
 check(channel<>'web' or presence<>'not_applicable')
);
create table public.digital_diagnostic_observations (
 organization_id uuid not null, diagnostic_id uuid not null, rubric_version text not null,
 criterion_code text not null, kind text generated always as ('score'::text) stored,
 evaluation text not null default 'not_evaluated' check(evaluation in ('not_evaluated','scored','not_applicable')),
 score smallint, observed_value text not null default '' check(length(observed_value)<=5000),
 evidence text not null default '' check(length(evidence)<=5000),
 justification text not null default '' check(length(justification)<=2000),
 source_url text check(source_url is null or (length(source_url)<=2048 and source_url ~ '^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]@]*)?$')),
 observed_at timestamptz,
 primary key(organization_id,diagnostic_id,criterion_code),
 foreign key(organization_id,diagnostic_id,rubric_version) references public.digital_diagnostics(organization_id,id,rubric_version),
 foreign key(rubric_version,criterion_code,kind) references public.digital_rubric_criteria(rubric_version,code,kind),
 check((evaluation='scored' and score between 0 and 2 and score is not null and length(trim(evidence))>0 and observed_at is not null)
    or (evaluation='not_applicable' and score is null and length(trim(justification))>0 and length(trim(evidence))>0 and observed_at is not null)
    or (evaluation='not_evaluated' and score is null))
);
create table public.digital_diagnostic_ads (
 organization_id uuid not null, diagnostic_id uuid not null, rubric_version text not null,
 platform text not null check(platform in ('meta','google')),
 criterion_code text generated always as (case platform when 'meta' then 'ADS-META-01' else 'ADS-GOOGLE-01' end) stored,
 kind text generated always as ('advertising'::text) stored,
 observation_status text not null default 'not_evaluated' check(observation_status in ('not_evaluated','observed','not_found_in_scope','inconclusive')),
 advertiser_query text not null default '' check(length(advertiser_query)<=500),
 region text not null default '' check(length(region)<=160),
 filters text not null default '' check(length(filters)<=2000),
 period_start date, period_end date,
 evidence text not null default '' check(length(evidence)<=5000),
 limitation text not null default '' check(length(limitation)<=2000),
 source_url text check(source_url is null or (length(source_url)<=2048 and source_url ~ '^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]@]*)?$')),
 observed_at timestamptz,
 primary key(organization_id,diagnostic_id,platform),
 foreign key(organization_id,diagnostic_id,rubric_version) references public.digital_diagnostics(organization_id,id,rubric_version),
 foreign key(rubric_version,criterion_code,kind) references public.digital_rubric_criteria(rubric_version,code,kind),
 check(period_start is null or period_end is null or period_start<=period_end),
 check(observation_status='not_evaluated' or (length(trim(advertiser_query))>0 and length(trim(region))>0
   and length(trim(filters))>0 and length(trim(evidence))>0 and observed_at is not null)),
 check(observation_status<>'inconclusive' or length(trim(limitation))>0)
);
create table public.digital_diagnostic_findings (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, diagnostic_id uuid not null,
 problem text not null check(length(trim(problem)) between 1 and 5000),
 recommendation text not null check(length(trim(recommendation)) between 1 and 5000),
 basis_note text not null check(length(trim(basis_note)) between 1 and 5000),
 expected_benefit text not null default '' check(length(expected_benefit)<=2000),
 service_kind text not null check(service_kind in ('site','landing_page','paid_traffic','google_profile','other')),
 commercial_priority text not null check(commercial_priority in ('low','medium','high')),
 priority_reason text not null check(length(trim(priority_reason)) between 1 and 2000),
 effort text not null default 'unknown' check(effort in ('unknown','low','medium','high')),
 interest text not null default 'unknown' check(interest in ('unknown','yes','no')),
 confirmed_deadline date, qualification_source text not null default '' check(length(qualification_source)<=2000),
 interlocutor_note text not null default '' check(length(interlocutor_note)<=500),
 budget_status text not null default 'unknown' check(budget_status in ('unknown','known')),
 budget_amount numeric(14,2), estimated_value numeric(14,2),
 currency text not null default 'BRL' check(currency='BRL'),
 proposed_title text not null default '' check(length(proposed_title)<=200),
 proposed_owner_id uuid, next_action text not null default '' check(length(next_action)<=2000), next_action_at timestamptz,
 pipeline_status text generated always as ('not_sent'::text) stored,
 created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 unique(organization_id,diagnostic_id,id),
 foreign key(organization_id,diagnostic_id) references public.digital_diagnostics(organization_id,id),
 foreign key(organization_id,proposed_owner_id) references public.organization_members(organization_id,user_id),
 foreign key(organization_id,created_by) references public.organization_members(organization_id,user_id),
 check((budget_status='unknown' and budget_amount is null) or (budget_status='known' and budget_amount>=0 and budget_amount is not null)),
 check(estimated_value is null or estimated_value>=0),
 check(commercial_priority<>'high' or ((interest='yes' or confirmed_deadline is not null) and length(trim(qualification_source))>0)),
 check((interest='unknown' and confirmed_deadline is null and budget_status='unknown' and interlocutor_note='') or length(trim(qualification_source))>0)
);
create table public.digital_finding_basis (
 organization_id uuid not null, diagnostic_id uuid not null, finding_id uuid not null, criterion_code text not null,
 primary key(organization_id,diagnostic_id,finding_id,criterion_code),
 foreign key(organization_id,diagnostic_id,finding_id) references public.digital_diagnostic_findings(organization_id,diagnostic_id,id),
 foreign key(organization_id,diagnostic_id,criterion_code) references public.digital_diagnostic_observations(organization_id,diagnostic_id,criterion_code)
);
create index digital_diagnostics_company_idx on public.digital_diagnostics(organization_id,company_id,reference_at desc,id);
create index digital_diagnostics_list_idx on public.digital_diagnostics(organization_id,status,created_at desc,id);
create index digital_diagnostics_author_idx on public.digital_diagnostics(organization_id,created_by);
create index digital_findings_priority_idx on public.digital_diagnostic_findings(organization_id,commercial_priority,diagnostic_id);

-- Congela o catalogo publicado, inclusive para manutencao SQL acidental pelo operador.
create function private.digital_catalog_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare v text;
begin
 if tg_table_name='digital_rubric_versions' then
  if tg_op='DELETE' or old.published then raise exception 'Catalogo publicado imutavel' using errcode='23514'; end if;
  return new;
 end if;
 v:=case when tg_op='DELETE' then old.rubric_version else new.rubric_version end;
 perform 1 from public.digital_rubric_versions where version=v and not published for update;
 if not found then raise exception 'Catalogo publicado imutavel' using errcode='23514'; end if;
 if tg_op='UPDATE' and old.rubric_version<>new.rubric_version then raise exception 'Versao imutavel' using errcode='23514'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

-- Nao aceitar datas locais sem offset na API, independentemente do TimeZone do banco.
create function private.digital_instant(p_value text) returns timestamptz language plpgsql immutable security invoker set search_path='' as $$
begin
 if p_value is null then return null; end if;
 if p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]{1,6})?)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$'
 then raise exception 'Instante ISO com fuso necessario' using errcode='22007'; end if;
 return p_value::timestamptz;
end $$;

-- Unica fronteira de escrita. SECURITY DEFINER e necessario porque a API nao tem DML
-- nas tabelas novas nem INSERT em audit_events. O tenant, autor e papel sao revalidados.
-- Nao aceita SQL dinamico, nomes de tabelas, pontuacao oficial, autor ou status do cliente.
create function public.mutate_digital_diagnostic(p_org uuid,p_id uuid,p_expected_version bigint,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 role public.member_role; d public.digital_diagnostics; c public.companies;
 item jsonb; fid uuid; basis text; input jsonb:=coalesce(p_payload,'{}'::jsonb);
 snapshot jsonb; ver text; actor uuid:=auth.uid();
begin
 if actor is null or p_org is null or p_action is null or p_action not in ('create','save','finalize','archive')
   or jsonb_typeof(input) is distinct from 'object' or octet_length(input::text)>250000
 then raise exception 'Requisicao invalida' using errcode='22023'; end if;
 if exists(select 1 from jsonb_object_keys(input) k where k not in
  ('company_id','rubric_version','previous_diagnostic_id','title','reference_at','commercial_summary','channels','observations','ads','findings','archive_reason'))
 then raise exception 'Campo nao permitido' using errcode='22023'; end if;
 -- Mesma ordem de locks da administracao existente: organizacao antes do registro.
 perform 1 from public.organizations where id=p_org for share;
 role:=private.role_in(p_org);
 if role is null or role not in ('administrador','gestor','comercial') then raise exception 'Acesso negado' using errcode='42501'; end if;
 if p_action='create' then
  if p_id is not null or p_expected_version is not null then raise exception 'Identidade invalida' using errcode='22023'; end if;
  select * into c from public.companies where organization_id=p_org and id=(input->>'company_id')::uuid for share;
  if c.id is null or c.archived_at is not null then raise exception 'Empresa indisponivel' using errcode='23514'; end if;
  ver:=coalesce(input->>'rubric_version','1.0');
  if nullif(input->>'previous_diagnostic_id','') is not null and not exists(
   select 1 from public.digital_diagnostics where organization_id=p_org and company_id=c.id
    and id=(input->>'previous_diagnostic_id')::uuid and status='finalized')
  then raise exception 'Analise anterior finalizada necessaria' using errcode='23514'; end if;
  perform 1 from public.digital_rubric_versions where version=ver and published for share;
  if not found or (select count(*) from public.digital_rubric_criteria where rubric_version=ver and kind='score')<>20
    or (select count(*) from public.digital_rubric_criteria where rubric_version=ver and kind='advertising')<>2
  then raise exception 'Catalogo indisponivel' using errcode='23514'; end if;
  insert into public.digital_diagnostics(organization_id,company_id,rubric_version,previous_diagnostic_id,title,reference_at,commercial_summary,company_snapshot)
  values(p_org,c.id,ver,nullif(input->>'previous_diagnostic_id','')::uuid,coalesce(input->>'title','Diagnostico digital'),
   coalesce(private.digital_instant(input->>'reference_at'),statement_timestamp()),coalesce(input->>'commercial_summary',''),
   jsonb_build_object('name',c.name,'industry',c.industry,'city',c.city,'state',c.state,'website',c.website)) returning * into d;
  insert into public.digital_diagnostic_channels(organization_id,diagnostic_id,channel)
   select p_org,d.id,x from unnest(array['google','social','web']) x;
  insert into public.digital_diagnostic_observations(organization_id,diagnostic_id,rubric_version,criterion_code)
   select p_org,d.id,ver,code from public.digital_rubric_criteria where rubric_version=ver and kind='score';
  insert into public.digital_diagnostic_ads(organization_id,diagnostic_id,rubric_version,platform)
   values(p_org,d.id,ver,'meta'),(p_org,d.id,ver,'google');
 else
  if p_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'Versao necessaria' using errcode='22023'; end if;
  select * into d from public.digital_diagnostics where organization_id=p_org and id=p_id for update;
  if d.id is null or (role='comercial' and (d.created_by<>actor or p_action='archive')) then raise exception 'Acesso negado' using errcode='42501'; end if;
  if d.row_version<>p_expected_version then raise exception 'Versao desatualizada; recarregue' using errcode='40001'; end if;
  if d.archived_at is not null then raise exception 'Diagnostico arquivado' using errcode='23514'; end if;
  if p_action='archive' then
   if role not in ('administrador','gestor') or input-array['archive_reason']<>'{}'::jsonb
   then raise exception 'Arquivamento invalido' using errcode='42501'; end if;
   update public.digital_diagnostics set archived_at=statement_timestamp(),archived_by=actor,archive_reason=input->>'archive_reason'
    where id=d.id returning * into d;
   insert into public.audit_events(organization_id,actor_id,action,entity_id,details)
    values(p_org,actor,'digital.archived',d.id,jsonb_build_object('row_version',d.row_version));
   return jsonb_build_object('id',d.id,'row_version',d.row_version,'status',d.status,'archived',true);
  end if;
  if d.status<>'draft' then raise exception 'Conteudo finalizado imutavel' using errcode='23514'; end if;
  if input ?| array['company_id','rubric_version','previous_diagnostic_id','archive_reason'] then raise exception 'Contexto imutavel' using errcode='22023'; end if;
 end if;
 if p_action='create' and input ? 'archive_reason' then raise exception 'Campo nao permitido' using errcode='22023'; end if;

 -- Secoes omitidas sao preservadas; linhas fornecidas sao substituicoes completas.
 if input ? 'channels' then
  if jsonb_typeof(input->'channels') is distinct from 'array' or jsonb_array_length(input->'channels')>3
   or (select count(*) from jsonb_array_elements(input->'channels'))<>(select count(distinct x->>'channel') from jsonb_array_elements(input->'channels') x)
  then raise exception 'Canais invalidos' using errcode='22023'; end if;
  for item in select * from jsonb_array_elements(input->'channels') loop
   if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('channel','presence','evidence','source_url','observed_at')) then raise exception 'Canal invalido' using errcode='22023'; end if;
   update public.digital_diagnostic_channels set presence=item->>'presence',evidence=coalesce(item->>'evidence',''),source_url=nullif(item->>'source_url',''),observed_at=private.digital_instant(item->>'observed_at')
    where organization_id=p_org and diagnostic_id=d.id and channel=item->>'channel';
   if not found then raise exception 'Canal invalido' using errcode='22023'; end if;
  end loop;
 end if;
 if input ? 'observations' then
  if jsonb_typeof(input->'observations') is distinct from 'array' or jsonb_array_length(input->'observations')>20
   or (select count(*) from jsonb_array_elements(input->'observations'))<>(select count(distinct x->>'code') from jsonb_array_elements(input->'observations') x)
  then raise exception 'Observacoes invalidas' using errcode='22023'; end if;
  for item in select * from jsonb_array_elements(input->'observations') loop
   if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('code','evaluation','score','observed_value','evidence','justification','source_url','observed_at')) then raise exception 'Observacao invalida' using errcode='22023'; end if;
   if item->>'evaluation'='not_applicable' and exists(select 1 from public.digital_rubric_criteria where rubric_version=d.rubric_version and code=item->>'code' and not allows_na)
   then raise exception 'Criterio obrigatoriamente aplicavel' using errcode='23514'; end if;
   update public.digital_diagnostic_observations set evaluation=item->>'evaluation',score=(item->>'score')::smallint,
    observed_value=coalesce(item->>'observed_value',''),evidence=coalesce(item->>'evidence',''),justification=coalesce(item->>'justification',''),
    source_url=nullif(item->>'source_url',''),observed_at=private.digital_instant(item->>'observed_at')
    where organization_id=p_org and diagnostic_id=d.id and criterion_code=item->>'code';
   if not found then raise exception 'Criterio invalido' using errcode='22023'; end if;
  end loop;
 end if;
 if input ? 'ads' then
  if jsonb_typeof(input->'ads') is distinct from 'array' or jsonb_array_length(input->'ads')>2
   or (select count(*) from jsonb_array_elements(input->'ads'))<>(select count(distinct x->>'platform') from jsonb_array_elements(input->'ads') x)
  then raise exception 'Anuncios invalidos' using errcode='22023'; end if;
  for item in select * from jsonb_array_elements(input->'ads') loop
   if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('platform','status','advertiser_query','region','filters','period_start','period_end','evidence','limitation','source_url','observed_at')) then raise exception 'Anuncio invalido' using errcode='22023'; end if;
   update public.digital_diagnostic_ads set observation_status=item->>'status',advertiser_query=coalesce(item->>'advertiser_query',''),region=coalesce(item->>'region',''),
    filters=coalesce(item->>'filters',''),period_start=(item->>'period_start')::date,period_end=(item->>'period_end')::date,
    evidence=coalesce(item->>'evidence',''),limitation=coalesce(item->>'limitation',''),source_url=nullif(item->>'source_url',''),observed_at=private.digital_instant(item->>'observed_at')
    where organization_id=p_org and diagnostic_id=d.id and platform=item->>'platform';
   if not found then raise exception 'Plataforma invalida' using errcode='22023'; end if;
  end loop;
 end if;
 if input ? 'findings' then
  if jsonb_typeof(input->'findings') is distinct from 'array' or jsonb_array_length(input->'findings')>50 then raise exception 'Conclusoes invalidas' using errcode='22023'; end if;
  delete from public.digital_finding_basis where organization_id=p_org and diagnostic_id=d.id;
  delete from public.digital_diagnostic_findings where organization_id=p_org and diagnostic_id=d.id;
  for item in select * from jsonb_array_elements(input->'findings') loop
   if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in
    ('problem','recommendation','basis_note','expected_benefit','service_kind','commercial_priority','priority_reason','effort','interest','confirmed_deadline','qualification_source','interlocutor_note','budget_status','budget_amount','estimated_value','proposed_title','proposed_owner_id','next_action','next_action_at','basis_codes'))
   then raise exception 'Conclusao invalida' using errcode='22023'; end if;
   if item->>'proposed_owner_id' is not null and not exists(select 1 from public.organization_members m where m.organization_id=p_org and m.user_id=(item->>'proposed_owner_id')::uuid and m.active and m.role in ('administrador','gestor','comercial'))
   then raise exception 'Responsavel indisponivel' using errcode='23514'; end if;
   insert into public.digital_diagnostic_findings(organization_id,diagnostic_id,problem,recommendation,basis_note,expected_benefit,service_kind,commercial_priority,priority_reason,effort,interest,confirmed_deadline,qualification_source,interlocutor_note,budget_status,budget_amount,estimated_value,proposed_title,proposed_owner_id,next_action,next_action_at)
   values(p_org,d.id,item->>'problem',item->>'recommendation',item->>'basis_note',coalesce(item->>'expected_benefit',''),item->>'service_kind',item->>'commercial_priority',item->>'priority_reason',coalesce(item->>'effort','unknown'),coalesce(item->>'interest','unknown'),(item->>'confirmed_deadline')::date,coalesce(item->>'qualification_source',''),coalesce(item->>'interlocutor_note',''),coalesce(item->>'budget_status','unknown'),(item->>'budget_amount')::numeric,(item->>'estimated_value')::numeric,coalesce(item->>'proposed_title',''),(item->>'proposed_owner_id')::uuid,coalesce(item->>'next_action',''),private.digital_instant(item->>'next_action_at')) returning id into fid;
   if jsonb_typeof(item->'basis_codes') is distinct from 'array' or jsonb_array_length(item->'basis_codes') not between 1 and 20 then raise exception 'Fundamentacao obrigatoria' using errcode='23514'; end if;
   for basis in select jsonb_array_elements_text(item->'basis_codes') loop
    perform 1 from public.digital_diagnostic_observations where organization_id=p_org and diagnostic_id=d.id and criterion_code=basis and evaluation='scored';
    if not found then raise exception 'Fundamentacao sem observacao avaliada' using errcode='23514'; end if;
    insert into public.digital_finding_basis values(p_org,d.id,fid,basis);
   end loop;
  end loop;
 end if;
 -- Uma edicao posterior nao pode invalidar a fundamentacao de conclusoes preservadas.
 if exists(select 1 from public.digital_diagnostic_findings f where f.organization_id=p_org and f.diagnostic_id=d.id
   and not exists(select 1 from public.digital_finding_basis b where b.organization_id=p_org and b.diagnostic_id=d.id and b.finding_id=f.id))
 then raise exception 'Conclusao sem fundamentacao' using errcode='23514'; end if;
 if exists(select 1 from public.digital_finding_basis b join public.digital_diagnostic_observations o
   on (o.organization_id,o.diagnostic_id,o.criterion_code)=(b.organization_id,b.diagnostic_id,b.criterion_code)
   where b.organization_id=p_org and b.diagnostic_id=d.id and o.evaluation<>'scored')
 then raise exception 'Fundamentacao invalidada' using errcode='23514'; end if;

 if p_action='finalize' then
  if (select count(*) from public.digital_diagnostic_observations where diagnostic_id=d.id)<>20
   or exists(select 1 from public.digital_diagnostic_observations where diagnostic_id=d.id and evaluation='not_evaluated')
   or (select count(*) from public.digital_diagnostic_ads where diagnostic_id=d.id)<>2
   or exists(select 1 from public.digital_diagnostic_ads where diagnostic_id=d.id and observation_status='not_evaluated')
   or exists(select 1 from public.digital_diagnostic_channels where diagnostic_id=d.id and presence='unknown')
  then raise exception 'Diagnostico incompleto' using errcode='23514'; end if;
  -- Ausencia confirmada exige zero no criterio inicial e NA nos dependentes.
  -- Nao aplicabilidade do canal exige todos seus criterios NA; sem penalidade oculta.
  if exists(select 1 from public.digital_diagnostic_channels ch join public.digital_diagnostic_observations o on o.diagnostic_id=ch.diagnostic_id
   join public.digital_rubric_criteria r on r.rubric_version=o.rubric_version and r.code=o.criterion_code and r.category=ch.channel
   where ch.diagnostic_id=d.id and
    ((ch.presence='absent' and ((r.code in ('GBP-01','SOC-01','WEB-01') and (o.evaluation<>'scored' or o.score<>0))
       or (r.code not in ('GBP-01','SOC-01','WEB-01') and o.evaluation<>'not_applicable')))
     or (ch.presence='not_applicable' and o.evaluation<>'not_applicable')))
  then raise exception 'Ausencia ou aplicabilidade inconsistente' using errcode='23514'; end if;
  if exists(select 1 from public.digital_diagnostic_channels ch join public.digital_diagnostic_observations o on o.diagnostic_id=ch.diagnostic_id
   where ch.diagnostic_id=d.id and ch.channel='google' and ch.presence='present' and o.criterion_code='GBP-01' and o.score=0)
  then raise exception 'GBP-01 zero exige ausencia confirmada' using errcode='23514'; end if;
  if exists(select 1 from public.digital_diagnostic_channels ch join public.digital_diagnostic_observations o on o.diagnostic_id=ch.diagnostic_id
   join public.digital_rubric_criteria r on r.rubric_version=o.rubric_version and r.code=o.criterion_code and r.category=ch.channel
   where ch.diagnostic_id=d.id and ch.presence='present' and o.evaluation='not_applicable'
    and o.criterion_code in ('GBP-02','GBP-04','SOC-02','SOC-03','SOC-04','SOC-05','WEB-02','WEB-03','WEB-04'))
  then raise exception 'NA dependente exige canal ausente ou nao aplicavel' using errcode='23514'; end if;
  -- Nao admitir um diagnostico final sem qualquer criterio aplicavel.
  if not exists(select 1 from public.digital_diagnostic_observations where diagnostic_id=d.id and evaluation='scored')
  then raise exception 'Nenhum criterio aplicavel' using errcode='23514'; end if;
  snapshot:=private.digital_score(d.id);
 end if;
 if p_action<>'create' then
 update public.digital_diagnostics set title=case when input ? 'title' then input->>'title' else title end,
  reference_at=case when input ? 'reference_at' then private.digital_instant(input->>'reference_at') else reference_at end,
  commercial_summary=case when input ? 'commercial_summary' then input->>'commercial_summary' else commercial_summary end,
  status=case when p_action='finalize' then 'finalized' else status end,
  score_snapshot=case when p_action='finalize' then snapshot else score_snapshot end,
  finalized_at=case when p_action='finalize' then statement_timestamp() else finalized_at end,
  finalized_by=case when p_action='finalize' then actor else finalized_by end
  where id=d.id returning * into d;
 end if;
 insert into public.audit_events(organization_id,actor_id,action,entity_id,details)
 values(p_org,actor,'digital.'||p_action,d.id,jsonb_build_object('row_version',d.row_version,'rubric_version',d.rubric_version));
 return jsonb_build_object('id',d.id,'row_version',d.row_version,'status',d.status,'score',d.score_snapshot);
end $$;
create trigger digital_version_guard before update or delete on public.digital_rubric_versions for each row execute function private.digital_catalog_guard();
create trigger digital_criterion_guard before insert or update or delete on public.digital_rubric_criteria for each row execute function private.digital_catalog_guard();

create function private.digital_diagnostic_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Diagnosticos nao podem ser excluidos' using errcode='23514'; end if;
 if (new.id,new.organization_id,new.company_id,new.rubric_version,new.created_by,new.created_at,new.previous_diagnostic_id,new.company_snapshot)
    is distinct from (old.id,old.organization_id,old.company_id,old.rubric_version,old.created_by,old.created_at,old.previous_diagnostic_id,old.company_snapshot)
 then raise exception 'Identidade e contexto imutaveis' using errcode='23514'; end if;
 if old.archived_at is not null then raise exception 'Diagnostico arquivado imutavel' using errcode='23514'; end if;
 if old.status='finalized' and (new.archived_at is null or
   (to_jsonb(new)-array['archived_at','archived_by','archive_reason','row_version','updated_at','updated_by'])
   is distinct from (to_jsonb(old)-array['archived_at','archived_by','archive_reason','row_version','updated_at','updated_by']))
 then raise exception 'Conteudo finalizado imutavel' using errcode='23514'; end if;
 new.row_version:=old.row_version+1; new.updated_at:=statement_timestamp(); new.updated_by:=auth.uid();
 return new;
end $$;
create trigger digital_diagnostic_guard before update or delete on public.digital_diagnostics for each row execute function private.digital_diagnostic_guard();

create function private.digital_child_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare org uuid; diag uuid; d public.digital_diagnostics;
begin
 org:=case when tg_op='DELETE' then old.organization_id else new.organization_id end;
 diag:=case when tg_op='DELETE' then old.diagnostic_id else new.diagnostic_id end;
 select * into d from public.digital_diagnostics where organization_id=org and id=diag for update;
 if d.id is null or d.status<>'draft' or d.archived_at is not null then raise exception 'Rascunho indisponivel' using errcode='23514'; end if;
 if tg_op='UPDATE' and (old.organization_id,old.diagnostic_id) is distinct from (new.organization_id,new.diagnostic_id)
 then raise exception 'Contexto imutavel' using errcode='23514'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

-- Pontuacao oficial: somente observacoes de criterios score; anuncios e prioridade nao participam.
create function private.digital_score(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 with categories as (
  select c.category, count(*) as total,
   count(*) filter(where o.evaluation='scored') as evaluated,
   count(*) filter(where o.evaluation='not_applicable') as excluded,
   sum(o.score*c.weight) filter(where o.evaluation='scored') as points,
   sum(2*c.weight) filter(where o.evaluation='scored') as maximum
  from public.digital_diagnostics d join public.digital_rubric_criteria c on c.rubric_version=d.rubric_version and c.kind='score'
  left join public.digital_diagnostic_observations o on o.organization_id=d.organization_id and o.diagnostic_id=d.id and o.criterion_code=c.code
  where d.id=p_id group by c.category
 ), scores as (select *,100*points/nullif(maximum,0) as score from categories)
 select jsonb_build_object('categories',jsonb_object_agg(category,jsonb_build_object('score',round(score,2),'evaluated',evaluated,'excluded',excluded,'total',total)),
  'overall',round(avg(score),2),'evaluated',sum(evaluated),'excluded',sum(excluded),'total',sum(total)) from scores;
$$;

-- RLS para leitura; nenhuma escrita direta concedida aos papeis de API.
-- Nao basta remover os papeis conhecidos: defaults podem conceder acesso a
-- outros papeis herdados por anon/authenticated. Limpar ACL somente destes objetos.
do $$ declare t text; inherited_grantee oid; begin
 foreach t in array array['digital_rubric_versions','digital_rubric_criteria','digital_diagnostics','digital_diagnostic_channels',
  'digital_diagnostic_observations','digital_diagnostic_ads','digital_diagnostic_findings','digital_finding_basis'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  for inherited_grantee in
   select distinct a.grantee from pg_class c
   cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
   where c.oid=format('public.%I',t)::regclass and a.grantee<>c.relowner
  loop
   execute format('revoke all on table public.%I from %s',t,
    case when inherited_grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(inherited_grantee)) end);
  end loop;
  execute format('grant select on public.%I to authenticated',t);
  if t in ('digital_rubric_versions','digital_rubric_criteria') then
   execute format('create policy digital_read on public.%I for select to authenticated using (exists(select 1 from public.organization_members m where m.user_id=auth.uid() and m.active and m.role in (''administrador'',''gestor'',''comercial'')))',t);
  else
   execute format('create policy digital_read on public.%I for select to authenticated using (private.role_in(organization_id) in (''administrador'',''gestor'',''comercial''))',t);
  end if;
  if t not in ('digital_rubric_versions','digital_rubric_criteria','digital_diagnostics') then
   execute format('create trigger digital_child_guard before insert or update or delete on public.%I for each row execute function private.digital_child_guard()',t);
  end if;
 end loop;
end $$;

-- Revoga privilegios padrao somente das funcoes novas, nunca do schema existente.
revoke all on function private.digital_catalog_guard(),private.digital_diagnostic_guard(),private.digital_child_guard(),private.digital_score(uuid),private.digital_instant(text),
 public.mutate_digital_diagnostic(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role;

do $$ declare f regprocedure; inherited_grantee oid; begin
 foreach f in array array[
  'private.digital_catalog_guard()'::regprocedure,'private.digital_diagnostic_guard()'::regprocedure,
  'private.digital_child_guard()'::regprocedure,'private.digital_score(uuid)'::regprocedure,
  'private.digital_instant(text)'::regprocedure,'public.mutate_digital_diagnostic(uuid,uuid,bigint,text,jsonb)'::regprocedure
 ] loop
  for inherited_grantee in
   select distinct a.grantee from pg_proc p
   cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where p.oid=f::oid and a.grantee<>p.proowner
  loop
   execute format('revoke all on function %s from %s',f,
    case when inherited_grantee=0 then 'PUBLIC' else quote_ident(pg_get_userbyid(inherited_grantee)) end);
  end loop;
 end loop;
end $$;
grant execute on function public.mutate_digital_diagnostic(uuid,uuid,bigint,text,jsonb) to authenticated;

-- UUIDs usam gen_random_uuid(): nao ha SERIAL/IDENTITY, nextval ou sequencias novas.
-- Nunca usar GRANT/REVOKE ON ALL SEQUENCES IN SCHEMA: afetaria objetos anteriores.

-- Dados de referencia aprovados, nao registros ficticios de empresas/usuarios.
insert into public.digital_rubric_versions(version,title,rules) values('1.0','Diagnostico Digital K. Up Biz 1.0',
 'Manual. NE nao e zero. NA exige evidencia e justificativa. Pesos iguais por criterio; categorias com pesos iguais (25% quando quatro aplicaveis), redistribuidos entre as aplicaveis. Media sem arredondamento intermediario. Canal ausente confirmado: criterio inicial zero, dependentes NA. Anuncios nao pontuam. Prioridade comercial independente. HTTPS nao e auditoria de seguranca; abrir destino nao confirma entrega de formulario. Nao enviar mensagens ou dados de pacientes.');
insert into public.digital_rubric_criteria(rubric_version,code,kind,category,question,score_0,score_1,score_2,not_evaluated_when,not_applicable_when,evidence_guidance,weight,position) values
 ('1.0','GBP-01','score','google','Existe perfil publico confirmado, com nome comercial correspondente?',
  'Empresa confirma ausencia de perfil publico','Perfil confirmado, mas nome diverge da referencia validada','Perfil confirmado e nome correspondente',
  'Resultado nao localizado, homonimo ou identidade incerta','Excecao documentada para negocio sem atendimento ou atuacao local','URL, busca realizada e referencia de identidade',1,1),
 ('1.0','GBP-02','score','google','Telefone corresponde a referencia validada e abre acao de contato?',
  'Telefone ausente ou incorreto','Telefone correto, mas acao indisponivel ou destino divergente','Telefone correto e acao abre destino esperado',
  'Referencia desconhecida ou acao nao inspecionavel','Perfil ausente confirmado em GBP-01','Campo exibido e destino; nao realizar chamada',1,2),
 ('1.0','GBP-03','score','google','Local ou area de atendimento e horarios correspondem a referencia?',
  'Nenhum corresponde','Apenas um corresponde','Ambos correspondem',
  'Sem referencia confiavel ou campos inacessiveis','Perfil ausente confirmado; excecao sem horarios definidos justificada','Campos publicos e informacao confirmada pela empresa',1,3),
 ('1.0','GBP-04','score','google','Categoria principal e servicos ou produtos identificam a oferta?',
  'Nenhum identifica','Apenas um identifica','Ambos identificam',
  'Oferta ou campos nao confirmados','Perfil ausente confirmado','Categoria e secao de servicos ou produtos',1,4),
 ('1.0','GBP-05','score','google','As ultimas cinco avaliacoes publicas possuem resposta da empresa?',
  'Nenhuma possui resposta','Parte possui resposta','Todas possuem resposta',
  'Avaliacoes ou respostas inacessiveis','Nenhuma avaliacao existente ou perfil ausente confirmado','Contagem e datas; usar todas se menos de cinco; nao copiar nomes ou relatos de clientes',1,5),
 ('1.0','SOC-01','score','social','O perfil confirmado identifica empresa e atividade na apresentacao?',
  'Perfil ausente confirmado ou nenhum elemento identificavel','Apenas empresa ou atividade identificavel','Ambos identificaveis',
  'Identidade incerta ou apresentacao inacessivel','Nenhuma rede integra a estrategia confirmada','URL e apresentacao publica',1,6),
 ('1.0','SOC-02','score','social','Existe acao explicita de contato com destino correspondente?',
  'Nao existe acao','Acao existe, mas destino indisponivel ou divergente','Acao abre destino correspondente',
  'Destino nao inspecionado','Canal ausente confirmado em SOC-01','Botao ou link e destino; nao enviar mensagem',1,7),
 ('1.0','SOC-03','score','social','Qual a idade da publicacao mais recente com data verificavel?',
  'Mais de 90 dias ou nenhuma publicacao existente confirmada','De 31 a 90 dias','Ate 30 dias',
  'Datas ou publicacoes inacessiveis','Canal ausente confirmado','URL e data; nao usar posicao de publicacao fixada; limites internos nao medem resultados',1,8),
 ('1.0','SOC-04','score','social','Nas ultimas seis publicacoes ha explicacao da oferta e proximo passo?',
  'Nenhum elemento encontrado','Apenas um encontrado','Ambos encontrados na amostra',
  'Amostra incompleta por restricao de acesso','Canal ausente confirmado','URLs; usar todas se historico menor que seis, sem exigir quantidade minima',1,9),
 ('1.0','SOC-05','score','social','Servicos e como contratar ou agendar sao localizaveis em ate dois passos?',
  'Nenhuma informacao localizada','Apenas uma localizada','Ambas localizadas',
  'Navegacao nao concluida','Canal ausente confirmado','Caminho a partir do perfil, destaque, publicacao fixada ou pagina vinculada',1,10),
 ('1.0','WEB-01','score','web','Existe pagina propria acessivel por HTTPS sem alerta do navegador?',
  'Ausencia confirmada ou indisponivel em duas tentativas registradas','Pagina acessivel, mas sem HTTPS adequado','Pagina acessivel por HTTPS sem alerta observado',
  'URL incerta, falha de conexao do analista ou bloqueio inconclusivo','Nao previsto: ausencia confirmada recebe zero','URL final e horarios; landing page pode ser pagina propria; nao e auditoria completa de seguranca',1,11),
 ('1.0','WEB-02','score','web','Em 390 px texto principal e legivel e contato alcancavel sem rolagem horizontal?',
  'Nenhum requisito atendido','Apenas um atendido','Ambos atendidos',
  'Pagina nao renderizada','Ausencia de pagina confirmada em WEB-01','Captura da viewport e caminho ate a acao',1,12),
 ('1.0','WEB-03','score','web','Pagina identifica servico ou produto principal e publico atendido?',
  'Nenhum explicitado','Apenas um explicitado','Ambos explicitados',
  'Conteudo inacessivel ou oferta principal nao confirmada','Ausencia de pagina confirmada','Trechos e URL da pagina',1,13),
 ('1.0','WEB-04','score','web','Existe chamada para contato identificavel com destino correspondente?',
  'Nao existe chamada','Chamada quebrada ou destino divergente','Chamada abre destino esperado',
  'Destino nao inspecionavel','Ausencia de pagina confirmada','Texto da chamada e destino; nao enviar formulario e nao presumir entrega',1,14),
 ('1.0','WEB-05','score','web','Oferta ou campanha especifica confirmada possui pagina dedicada, conteudo correspondente e chamada principal?',
  'Inventario confirmado sem pagina dedicada','Pagina possui apenas conteudo correspondente ou chamada principal','Pagina possui ambos',
  'Objetivo, inventario ou destino nao confirmado','Nao existe oferta ou campanha especifica definida','Objetivo confirmado, URL e correspondencia da oferta',1,15),
 ('1.0','POS-01','score','positioning','Nome comercial e consistente nos canais oficiais amostrados?',
  'Nenhum corresponde a referencia','Parte corresponde','Todos correspondem',
  'Referencia ou identidade dos canais incerta','Somente um canal confirmado','Canais, nomes exibidos e referencia validada',1,16),
 ('1.0','POS-02','score','positioning','Contatos publicados sao consistentes com a referencia validada?',
  'Nenhum contato amostrado corresponde','Parte corresponde','Todos correspondem',
  'Sem referencia ou acesso suficiente','Nenhum contato divulgado por decisao confirmada; registrar limitacao','Comparacao por canal, preferencialmente mascarada',1,17),
 ('1.0','POS-03','score','positioning','Publico e abrangencia do atendimento estao explicitos?',
  'Nenhum explicitado','Apenas um explicitado','Ambos explicitados',
  'Informacoes inacessiveis','Excecao documentada; atendimento online pode ser descrito como tal','Trechos de publico, localizacao, abrangencia ou modalidade',1,18),
 ('1.0','POS-04','score','positioning','Links publicados entre canais oficiais levam aos destinos corretos?',
  'Nenhum link amostrado funciona','Parte funciona','Todos funcionam',
  'Destinos nao inspecionaveis','Sem links entre canais ou somente um canal confirmado','Origem, destino esperado e observado',1,19),
 ('1.0','POS-05','score','positioning','Apresentacao da oferta informa aspectos concretos de como funciona o atendimento?',
  'Nenhum aspecto localizado','Um aspecto localizado','Dois ou mais aspectos localizados',
  'Conteudo nao observado','Nao previsto para oferta comercial definida','Formato, etapas, duracao ou condicoes; nao exige precos, resultados clinicos, depoimentos ou imagens de pacientes',1,20),
 ('1.0','ADS-META-01','advertising','social','Foram localizados anuncios atribuiveis a empresa no escopo consultado?',
  null,null,null,'Consulta nao realizada','Nao se aplica: registrar consulta, inclusive inconclusiva','Biblioteca Meta, anunciante, pais, filtros, data e referencias. Nao localizado nao comprova ausencia; nao inferir investimento ou resultado',0,21),
 ('1.0','ADS-GOOGLE-01','advertising','positioning','Foram localizados anuncios atribuiveis a empresa no escopo consultado?',
  null,null,null,'Consulta nao realizada','Nao se aplica: registrar consulta, inclusive inconclusiva','Centro de Transparencia, anunciante ou dominio, regiao, periodo, data e referencias. Nao inferir campanhas ativas, investimento ou resultado',0,22);
update public.digital_rubric_criteria set allows_na=false where rubric_version='1.0' and code in ('WEB-01','POS-05');
update public.digital_rubric_versions set published=true where version='1.0';
commit;
