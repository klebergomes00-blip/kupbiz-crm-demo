-- Somente leitura. Não executa funções da aplicação ou RPCs de consumo.
begin read only;
select jsonb_build_object(
 'executor',current_user,'postgresql',current_setting('server_version'),
 'default_transaction_isolation',current_setting('default_transaction_isolation'),
 'rpc_supported_isolation','read committed',
 'logging_review',jsonb_build_object('log_statement',current_setting('log_statement'),'log_min_error_statement',current_setting('log_min_error_statement'),'log_parameter_max_length',current_setting('log_parameter_max_length'),'log_parameter_max_length_on_error',current_setting('log_parameter_max_length_on_error')),
 'privileged_memberships',(select jsonb_agg(jsonb_build_object('api_role',api.rolname,'inherited_role',priv.rolname)) from pg_roles api cross join pg_roles priv where api.rolname in ('anon','authenticated','service_role') and priv.rolname in ('postgres','supabase_admin') and pg_has_role(api.oid,priv.oid,'MEMBER')),
 'business_roles',(select jsonb_agg(enumlabel order by enumsortorder) from pg_enum where enumtypid=to_regtype('public.member_role')),
 'dependencies',(select jsonb_agg(jsonb_build_object('name',name,'present',to_regclass(name) is not null)) from unnest(array['public.organizations','public.organization_members','public.companies','public.audit_events']) name),
 'role_in',(select jsonb_build_object('definition',pg_get_functiondef(p.oid),'security_definer',p.prosecdef,'owner',pg_get_userbyid(p.proowner),'config',p.proconfig) from pg_proc p where p.oid=to_regprocedure('private.role_in(uuid)')),
 'company_columns',(select jsonb_agg(column_name) from information_schema.columns where table_schema='public' and table_name='companies' and column_name in ('id','organization_id','archived_at')),
 'dependency_constraints',(select jsonb_agg(jsonb_build_object('table',conrelid::regclass::text,'name',conname,'definition',pg_get_constraintdef(oid),'validated',convalidated)) from pg_constraint where conrelid in ('public.companies'::regclass,'public.organization_members'::regclass) and contype in ('p','u')),
 'relation_conflicts',(select jsonb_agg(n.nspname||'.'||c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname like 'places_budget_%'),
 'function_conflicts',(select jsonb_agg(p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and p.proname in ('bootstrap_places_budget','set_places_budget_enabled')) or (n.nspname='public' and p.proname='google_places_control')),
 'defaults',(select jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(defaclrole),'schema',defaclnamespace::regnamespace::text,'type',defaclobjtype,'acl',defaclacl::text)) from pg_default_acl),
 'api_roles',(select jsonb_agg(jsonb_build_object('name',rolname,'private_usage',has_schema_privilege(rolname,'private','USAGE'),'private_create',has_schema_privilege(rolname,'private','CREATE'),'public_create',has_schema_privilege(rolname,'public','CREATE'))) from pg_roles where rolname in ('anon','authenticated','service_role')),
 'api_memberships',(select jsonb_agg(jsonb_build_object('member',pg_get_userbyid(member),'role',pg_get_userbyid(roleid))) from pg_auth_members where member in (select oid from pg_roles where rolname in ('anon','authenticated','service_role')))
) as places_consumption_preflight;
commit;
