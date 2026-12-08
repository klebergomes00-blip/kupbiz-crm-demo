-- VERIFICAÇÃO SOMENTE. NÃO É UMA MIGRAÇÃO. Não foi executado remotamente.
-- Usar após a aplicação AUTORIZADA dos dois arquivos, como operador postgres.
-- Não executa bootstrap, funções da aplicação ou alterações de dados.

with expected(name) as (values ('organizations'),('profiles'),('organization_members'),
 ('companies'),('contacts'),('pipelines'),('pipeline_stages'),('deals'),
 ('activities'),('audit_events'),('organization_invitations'))
select e.name, c.oid is not null as exists, c.relkind, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as force_rls, pg_get_userbyid(c.relowner) as owner
from expected e left join pg_namespace n on n.nspname='public'
left join pg_class c on c.relnamespace=n.oid and c.relname=e.name
order by e.name;

select schemaname,tablename,policyname,roles,cmd,qual,with_check
from pg_policies where schemaname='public'
order by tablename,policyname;

select tablename,indexname,indexdef from pg_indexes
where schemaname='public' order by tablename,indexname;

select c.relname as table_name, con.conname, con.contype,
       pg_get_constraintdef(con.oid) as definition
from pg_constraint con join pg_class c on c.oid=con.conrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' order by c.relname,con.conname;

select e.enumlabel,e.enumsortorder from pg_enum e
join pg_type t on t.oid=e.enumtypid join pg_namespace n on n.oid=t.typnamespace
where n.nspname='public' and t.typname='member_role' order by e.enumsortorder;

-- Esperado: 8 funções da aplicação, todas postgres, security definer, search_path vazio.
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
order by n.nspname,p.proname,arguments;

select grantee,table_name,privilege_type from information_schema.table_privileges
where table_schema='public' and grantee in ('PUBLIC','anon','authenticated','service_role')
order by table_name,grantee,privilege_type;

select grantee,table_name,column_name,privilege_type
from information_schema.column_privileges
where table_schema='public' and table_name='profiles'
  and grantee in ('PUBLIC','anon','authenticated')
order by grantee,column_name,privilege_type;

select r.rolname, has_schema_privilege(r.oid,'private','USAGE') as private_usage,
       has_schema_privilege(r.oid,'private','CREATE') as private_create
from pg_roles r where r.rolname in ('anon','authenticated','service_role','postgres');

select t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) as definition,
       pg_get_userbyid(p.proowner) as function_owner
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where t.tgrelid=to_regclass('auth.users') and t.tgname='auth_user_profile';

-- Backfill: deve retornar zero faltantes, sem retornar dados pessoais.
select count(*) as users_without_profile
from auth.users u left join public.profiles p on p.id=u.id where p.id is null;

-- As migrações não criam organizações, associações, convites ou auditoria administrativa.
select 'organizations' as table_name,count(*) as rows from public.organizations
union all select 'organization_members',count(*) from public.organization_members
union all select 'organization_invitations',count(*) from public.organization_invitations
union all select 'audit_events',count(*) from public.audit_events;
