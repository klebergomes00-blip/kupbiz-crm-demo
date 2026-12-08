-- SOMENTE LEITURA: uma consulta consolidada de catalogos do PostgreSQL.
-- Nao chama RPCs, auth.uid(), helpers da aplicacao, SQL dinamico ou funcoes de escrita.
-- Executar manualmente como postgres apenas quando autorizado. Nao reaplicar SQL antigo.
with
dependencies(name,kind) as (values
 ('public.organizations','table'),('public.profiles','table'),('public.organization_members','table'),
 ('public.companies','table'),('public.audit_events','table'),('public.lead_interactions','table')),
columns_needed(table_name,column_name) as (values
 ('companies','id'),('companies','organization_id'),('companies','name'),('companies','industry'),
 ('companies','city'),('companies','state'),('companies','website'),('companies','archived_at'),
 ('organization_members','organization_id'),('organization_members','user_id'),('organization_members','role'),('organization_members','active'),
 ('audit_events','organization_id'),('audit_events','actor_id'),('audit_events','action'),('audit_events','entity_id'),('audit_events','details')),
relations(name) as (values
 ('digital_rubric_versions'),('digital_rubric_criteria'),('digital_diagnostics'),('digital_diagnostic_channels'),
 ('digital_diagnostic_observations'),('digital_diagnostic_ads'),('digital_diagnostic_findings'),('digital_finding_basis'),
 ('digital_diagnostics_company_idx'),('digital_diagnostics_list_idx'),('digital_diagnostics_author_idx'),('digital_findings_priority_idx')),
functions(schema_name,name) as (values ('private','digital_catalog_guard'),('private','digital_diagnostic_guard'),
 ('private','digital_child_guard'),('private','digital_score'),('private','digital_instant'),('public','mutate_digital_diagnostic')),
report as (
 select 1 as ordem,'ambiente' as secao,jsonb_build_object('executor',current_user,'database',current_database(),
  'version',current_setting('server_version'),'timezone',current_setting('TimeZone'),
  'private_schema',to_regnamespace('private'),'auth_uid',to_regprocedure('auth.uid()'),'member_role',to_regtype('public.member_role'),
  'authenticated_private_usage',has_schema_privilege('authenticated',to_regnamespace('private'),'USAGE'),'anon_private_usage',has_schema_privilege('anon',to_regnamespace('private'),'USAGE'),
  'cli_history',to_regclass('supabase_migrations.schema_migrations')) as resultado
 union all select 2,'dependencias',coalesce(jsonb_agg(jsonb_build_object('name',name,'present',to_regclass(name) is not null)),'[]'::jsonb) from dependencies
 union all select 3,'colunas_obrigatorias',coalesce(jsonb_agg(jsonb_build_object('table',n.table_name,'column',n.column_name,
  'type',c.data_type,'present',c.column_name is not null)),'[]'::jsonb) from columns_needed n left join information_schema.columns c
  on c.table_schema='public' and c.table_name=n.table_name and c.column_name=n.column_name
 union all select 4,'conflitos_relacoes',coalesce(jsonb_agg(jsonb_build_object('name',r.name,'kind',c.relkind)),'[]'::jsonb)
  from relations r join pg_namespace n on n.nspname='public' join pg_class c on c.relnamespace=n.oid and c.relname=r.name
 union all select 5,'conflitos_funcoes',coalesce(jsonb_agg(jsonb_build_object('schema',f.schema_name,'name',f.name,'arguments',pg_get_function_identity_arguments(p.oid))),'[]'::jsonb)
  from functions f join pg_namespace n on n.nspname=f.schema_name join pg_proc p on p.pronamespace=n.oid and p.proname=f.name
 union all select 6,'helper_existente',coalesce(jsonb_agg(jsonb_build_object('name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
  'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'config',p.proconfig,'definition_md5',md5(pg_get_functiondef(p.oid)),
  'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'))),'[]'::jsonb)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='role_in'
 union all select 7,'restricoes_dependencias',coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid))),'[]'::jsonb)
  from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('companies','organization_members') and k.contype in ('p','u','f')
 union all select 8,'permissoes_padrao',coalesce(jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(d.defaclrole),'schema',n.nspname,'type',d.defaclobjtype,'acl',d.defaclacl)),'[]'::jsonb)
  from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where d.defaclnamespace=0 or n.nspname in ('public','private')
 union all select 9,'baseline_politicas',coalesce(jsonb_agg(jsonb_build_object('table',tablename,'policy',policyname,'command',cmd,'using',qual,'check',with_check)),'[]'::jsonb)
  from pg_policies where schemaname='public' and tablename in ('companies','contacts','activities','lead_interactions','organization_members','profiles','audit_events')
)
select ordem,secao,resultado from report order by ordem;
