-- PREPARADO, NÃO EXECUTADO REMOTAMENTE. Somente leitura; sem RPC ou segredo/hash.
begin read only;
select jsonb_build_object(
 'executor',current_user,
 'database',current_database(),
 'postgresql',current_setting('server_version'),
 'default_isolation',current_setting('default_transaction_isolation'),
 'tls',(select ssl from pg_stat_ssl where pid=pg_backend_pid()),
 'migration',(select jsonb_agg(jsonb_build_object('version',version,'name',name))
   from supabase_migrations.schema_migrations where version='20261115174420'),
 'logging',jsonb_build_object(
   'parameters',current_setting('log_parameter_max_length'),
   'error_parameters',current_setting('log_parameter_max_length_on_error'),
   'verbosity',current_setting('log_error_verbosity'),
   'statements',current_setting('log_statement'),
   'audit_class',current_setting('pgaudit.log',true),
   'audit_parameters',current_setting('pgaudit.log_parameter',true),
   'explain_duration',current_setting('auto_explain.log_min_duration',true),
   'explain_parameters',current_setting('auto_explain.log_parameter_max_length',true)),
 'logging_setting_permissions',(select jsonb_agg(jsonb_build_object(
   'name',name,'context',context,'source',source,'restart_pending',pending_restart,
   'set_privilege',has_parameter_privilege(current_user,name,'SET')))
   from pg_settings where name in ('log_parameter_max_length','log_parameter_max_length_on_error',
     'log_error_verbosity','log_statement','auto_explain.log_parameter_max_length',
     'auto_explain.log_min_duration','pgaudit.log','pgaudit.log_parameter')),
 'owner',(select jsonb_build_object('id',o.id,'name',o.name,'active_administrators',
   (select count(*) from public.organization_members m where m.organization_id=o.id and m.active and m.role='administrador'))
   from public.organizations o where o.id='0d83d6e5-7f3a-4849-8d79-b44bfa845317'),
 'counts',jsonb_build_object(
   'accounts',(select count(*) from private.places_budget_account),
   'policies',(select count(*) from private.places_budget_organizations),
   'cycles',(select count(*) from private.places_budget_cycles),
   'events',(select count(*) from private.places_budget_events)),
 'state',(select jsonb_agg(jsonb_build_object(
   'owner',owner_organization_id,'enabled',enabled,'safety_approved_at',safety_approved_at,
   'external_complete',external_complete,'external_month',external_month,
   'external_observed_at',external_observed_at,'external_reconciled_at',external_reconciled_at,
   'external_mode',external_mode,'external_search',external_search,'external_details',external_details,
   'daily_cycles',daily_cycles,'daily_search',daily_search,'daily_details',daily_details,
   'monthly_search',monthly_search,'monthly_details',monthly_details,
   'hard_daily_cycles',hard_daily_cycles,'hard_daily_search',hard_daily_search,'hard_daily_details',hard_daily_details,
   'hard_monthly_search',hard_monthly_search,'hard_monthly_details',hard_monthly_details,
   'external_guard_search',external_guard_search,'external_guard_details',external_guard_details,
   'external_max_age_seconds',external_max_age_seconds,'row_version',row_version))
   from private.places_budget_account),
 'organization_policies',(select jsonb_agg(jsonb_build_object(
   'organization_id',organization_id,'daily_cycles',daily_cycles,'daily_search',daily_search,
   'daily_details',daily_details,'monthly_search',monthly_search,'monthly_details',monthly_details,'row_version',row_version))
   from private.places_budget_organizations),
 'functions',(select jsonb_agg(jsonb_build_object(
   'name',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
   'security_definer',p.prosecdef,'config',p.proconfig,
   'executor_execute',has_function_privilege(current_user,p.oid,'EXECUTE'),
   'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
   'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
   'service_role_execute',has_function_privilege('service_role',p.oid,'EXECUTE')))
   from pg_proc p where p.oid in (
     'private.bootstrap_places_budget(uuid,text)'::regprocedure,
     'private.set_places_budget_enabled(boolean)'::regprocedure,
     'public.google_places_control(uuid,text,text,jsonb)'::regprocedure))
) as places_bootstrap_readonly;
commit;
