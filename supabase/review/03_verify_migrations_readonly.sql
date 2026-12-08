-- VERIFICACAO CONSOLIDADA APOS CORE E NOVAMENTE APOS ACCESS.
-- Uma unica consulta somente leitura; nao e migracao e nao executa bootstrap.
-- Usar como postgres depois do COMMIT, nao dentro da transacao de aplicacao.
with
expected(name) as (values ('organizations'),('profiles'),('organization_members'),
 ('companies'),('contacts'),('pipelines'),('pipeline_stages'),('deals'),
 ('activities'),('audit_events'),('organization_invitations')),
tables as (
 select e.name,c.oid,c.relkind,c.relrowsecurity,c.relforcerowsecurity,
 pg_get_userbyid(c.relowner) as owner,c.relacl
 from expected e left join pg_namespace n on n.nspname='public'
 left join pg_class c on c.relnamespace=n.oid and c.relname=e.name
),
functions as (
 select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
 pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute,
 exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='private' and p.proname in ('role_in','new_profile','lock_admin','bootstrap_organization'))
 or (n.nspname='public' and p.proname in ('change_member','create_invitation','revoke_invitation','accept_invitation'))
),
policies as (
 select schemaname,tablename,policyname,roles,cmd,qual,with_check
 from pg_policies where schemaname='public' and tablename in (select name from expected)
),
indexes as (
 select tablename,indexname,indexdef from pg_indexes
 where schemaname='public' and tablename in (select name from expected)
),
constraints as (
 select c.relname as table_name,con.conname,con.contype,pg_get_constraintdef(con.oid) as definition
 from pg_constraint con join pg_class c on c.oid=con.conrelid
 join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname in (select name from expected)
),
schema_permissions as (
 select r.rolname,n.nspname,pg_get_userbyid(n.nspowner) as owner,
 has_schema_privilege(r.oid,n.oid,'USAGE') as schema_usage,
 has_schema_privilege(r.oid,n.oid,'CREATE') as schema_create
 from pg_roles r cross join pg_namespace n
 where r.rolname in ('postgres','anon','authenticated','service_role') and n.nspname in ('public','private')
),
table_permissions as (
 select t.name,r.rolname,
 has_table_privilege(r.oid,t.oid,'SELECT') as can_select,
 has_table_privilege(r.oid,t.oid,'INSERT') as can_insert,
 has_table_privilege(r.oid,t.oid,'UPDATE') as can_update,
 has_table_privilege(r.oid,t.oid,'DELETE') as can_delete,
 has_table_privilege(r.oid,t.oid,'TRUNCATE') as can_truncate,
 has_table_privilege(r.oid,t.oid,'TRIGGER') as can_trigger,
 has_table_privilege(r.oid,t.oid,'REFERENCES') as can_reference,
 has_any_column_privilege(r.oid,t.oid,'SELECT') as any_column_select,
 has_any_column_privilege(r.oid,t.oid,'INSERT') as any_column_insert,
 has_any_column_privilege(r.oid,t.oid,'UPDATE') as any_column_update
 from tables t cross join pg_roles r where r.rolname in ('anon','authenticated','service_role')
),
profile_columns as (
 select r.rolname,a.attname,
 has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') as can_update
 from pg_roles r cross join pg_class c join pg_namespace n on n.oid=c.relnamespace
 join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
 where r.rolname in ('anon','authenticated') and n.nspname='public' and c.relname='profiles'
),
trigger_check as (
 select t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) as definition,
 pg_get_userbyid(p.proowner) as function_owner
 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
 where t.tgrelid=to_regclass('auth.users') and t.tgname='auth_user_profile'
),
enum_values as (
 select e.enumlabel,e.enumsortorder from pg_enum e join pg_type t on t.oid=e.enumtypid
 join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='member_role'
),
row_counts as (
 select 'organizations' as table_name,count(*) as row_count from public.organizations
 union all select 'profiles',count(*) from public.profiles
 union all select 'organization_members',count(*) from public.organization_members
 union all select 'companies',count(*) from public.companies
 union all select 'contacts',count(*) from public.contacts
 union all select 'pipelines',count(*) from public.pipelines
 union all select 'pipeline_stages',count(*) from public.pipeline_stages
 union all select 'deals',count(*) from public.deals
 union all select 'activities',count(*) from public.activities
 union all select 'audit_events',count(*) from public.audit_events
 union all select 'organization_invitations',count(*) from public.organization_invitations
),
auth_counts as (
 select (select count(*) from auth.users) as auth_users,
 (select count(*) from auth.users u left join public.profiles p on p.id=u.id where p.id is null) as users_without_profile
),
summary as (
 select current_database() as database_name,current_user as executor,
 (select count(*) from tables where oid is not null) as tables_found,
 (select count(*) from tables where relrowsecurity) as tables_with_rls,
 (select count(*) from policies) as policies_found,
 (select count(*) from indexes) as indexes_found,
 (select count(*) from functions) as functions_found,
 (select count(*) from functions where nspname='public') as public_functions_found,
 (select count(*) from functions where nspname='private') as private_functions_found
)
select 1 as ordem,'resumo' as secao,(select to_jsonb(x) from summary x) as resultado
union all select 2,'tabelas',(select jsonb_agg(to_jsonb(x) order by name) from tables x)
union all select 3,'funcoes',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,proname,arguments) from functions x),'[]'::jsonb)
union all select 4,'politicas',coalesce((select jsonb_agg(to_jsonb(x) order by tablename,policyname) from policies x),'[]'::jsonb)
union all select 5,'indices',coalesce((select jsonb_agg(to_jsonb(x) order by tablename,indexname) from indexes x),'[]'::jsonb)
union all select 6,'constraints',coalesce((select jsonb_agg(to_jsonb(x) order by table_name,conname) from constraints x),'[]'::jsonb)
union all select 7,'acesso_schemas',(select jsonb_agg(to_jsonb(x) order by nspname,rolname) from schema_permissions x)
union all select 8,'acesso_tabelas',(select jsonb_agg(to_jsonb(x) order by name,rolname) from table_permissions x)
union all select 9,'update_colunas_profiles',(select jsonb_agg(to_jsonb(x) order by rolname,attname) from profile_columns x)
union all select 10,'trigger_auth',coalesce((select jsonb_agg(to_jsonb(x) order by tgname) from trigger_check x),'[]'::jsonb)
union all select 11,'enum',coalesce((select jsonb_agg(to_jsonb(x) order by enumsortorder) from enum_values x),'[]'::jsonb)
union all select 12,'contagens',(select jsonb_agg(to_jsonb(x) order by table_name) from row_counts x)
union all select 13,'auth_backfill',(select to_jsonb(x) from auth_counts x)
order by ordem;
