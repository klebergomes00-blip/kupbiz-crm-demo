-- SOMENTE LEITURA: aplicar somente DEPOIS da proposta, quando autorizado.
-- Apenas SELECT e funcoes de catalogo. Nao chama RPCs/helpers da aplicacao.
-- Nenhum dado pessoal ou texto comercial e retornado.
with objects as (
 select c.oid,c.relname,c.relrowsecurity,c.relowner,c.relacl from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r' and c.relname in ('digital_rubric_versions','digital_rubric_criteria','digital_diagnostics',
 'digital_diagnostic_channels','digital_diagnostic_observations','digital_diagnostic_ads','digital_diagnostic_findings','digital_finding_basis')
), category_scores as (
 select d.id,c.category,sum(o.score*c.weight) filter(where o.evaluation='scored') as points,
  sum(2*c.weight) filter(where o.evaluation='scored') as maximum
 from public.digital_diagnostics d join public.digital_rubric_criteria c on c.rubric_version=d.rubric_version and c.kind='score'
 left join public.digital_diagnostic_observations o on o.organization_id=d.organization_id and o.diagnostic_id=d.id and o.criterion_code=c.code
 where d.status='finalized' group by d.id,c.category
), totals as (select id,round(avg(100*points/nullif(maximum,0)),2) as overall from category_scores group by id),
report as (
 select 1 as ordem,'tabelas_e_grants' as secao,coalesce(jsonb_agg(jsonb_build_object('table',relname,'rls',relrowsecurity,'owner',pg_get_userbyid(relowner),'acl',relacl,
  'anon_select',has_table_privilege('anon',oid,'SELECT'),'authenticated_select',has_table_privilege('authenticated',oid,'SELECT'),
  'authenticated_insert',has_table_privilege('authenticated',oid,'INSERT'),'authenticated_update',has_table_privilege('authenticated',oid,'UPDATE'),
  'authenticated_delete',has_table_privilege('authenticated',oid,'DELETE'),
  'authenticated_truncate',has_table_privilege('authenticated',oid,'TRUNCATE'),
  'service_insert',has_table_privilege('service_role',oid,'INSERT'),
  'unexpected_acl_entries',(select count(*) from aclexplode(coalesce(objects.relacl,acldefault('r',objects.relowner))) a
    where a.grantee<>objects.relowner and not (a.grantee=(select oid from pg_roles where rolname='authenticated') and a.privilege_type='SELECT' and not a.is_grantable)))),'[]'::jsonb) as resultado from objects
 union all select 2,'catalogo',coalesce(jsonb_agg(jsonb_build_object('version',v.version,'published',v.published,'criteria',x.scored,'advertising',x.ads,'categories',x.categories,'weights',x.weights)),'[]'::jsonb)
  from public.digital_rubric_versions v cross join lateral (select count(*) filter(where kind='score') as scored,count(*) filter(where kind='advertising') as ads,
    count(distinct category) filter(where kind='score') as categories,jsonb_object_agg(code,weight) as weights from public.digital_rubric_criteria c where c.rubric_version=v.version) x
 union all select 3,'funcoes',coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
  'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'config',p.proconfig,'definition_md5',md5(pg_get_functiondef(p.oid)),
  'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE'),
  'unexpected_acl_entries',(select count(*) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where a.grantee<>p.proowner and not (n.nspname='public' and p.proname='mutate_digital_diagnostic'
      and a.grantee=(select oid from pg_roles where rolname='authenticated') and a.privilege_type='EXECUTE' and not a.is_grantable)))),'[]'::jsonb)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname in ('digital_catalog_guard','digital_diagnostic_guard','digital_child_guard','digital_score','digital_instant'))
  or (n.nspname='public' and p.proname='mutate_digital_diagnostic')
 union all select 4,'politicas',coalesce(jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'roles',roles,'command',cmd,'using',qual,'check',with_check)),'[]'::jsonb)
  from pg_policies where schemaname='public' and tablename in (select relname from objects)
 union all select 5,'triggers',coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',t.tgname,'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid))),'[]'::jsonb)
  from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and t.tgrelid in (select oid from objects)
 union all select 6,'integridade',jsonb_build_object(
  'diagnostics',(select count(*) from public.digital_diagnostics),
  'owned_sequences',(select count(*) from pg_class s where s.relkind='S' and exists(select 1 from pg_depend d
    where d.classid='pg_class'::regclass and d.objid=s.oid and d.refclassid='pg_class'::regclass
      and d.refobjid in (select oid from objects) and d.deptype in ('a','i'))),
  'finalized',(select count(*) from public.digital_diagnostics where status='finalized'),
  'invalid_observation_counts',(select count(*) from public.digital_diagnostics d where (select count(*) from public.digital_diagnostic_observations o where o.diagnostic_id=d.id)<>20),
  'invalid_ads_counts',(select count(*) from public.digital_diagnostics d where (select count(*) from public.digital_diagnostic_ads a where a.diagnostic_id=d.id)<>2),
  'unfounded_findings',(select count(*) from public.digital_diagnostic_findings f where not exists(select 1 from public.digital_finding_basis b where b.finding_id=f.id)),
  'finalized_pending',(select count(*) from public.digital_diagnostics d where d.status='finalized' and exists(select 1 from public.digital_diagnostic_observations o where o.diagnostic_id=d.id and o.evaluation='not_evaluated')),
  'official_total_mismatches',(select count(*) from totals t join public.digital_diagnostics d on d.id=t.id where t.overall is distinct from (d.score_snapshot->>'overall')::numeric))
 union all select 7,'restricoes',coalesce(jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'type',k.contype,'validated',k.convalidated,'definition',pg_get_constraintdef(k.oid))),'[]'::jsonb)
  from pg_constraint k join pg_class c on c.oid=k.conrelid where k.conrelid in (select oid from objects)
)
select ordem,secao,resultado from report order by ordem;
