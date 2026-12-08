-- PREPARAÇÃO SOMENTE. NÃO É UMA MIGRAÇÃO. Não foi executado remotamente.
-- Rodar apenas após autorização, no SQL Editor do projeto de DESENVOLVIMENTO.
-- Todas as instruções abaixo são SELECT de catálogo/contagem, sem alterar o banco.

select current_database() as database_name, current_user as executor,
       current_setting('server_version') as postgres_version,
       current_setting('server_version_num')::int >= 130000 as core_uuid_supported;

select rolname, rolcanlogin, rolbypassrls, rolsuper
from pg_roles
where rolname in ('postgres','anon','authenticated','service_role','supabase_auth_admin')
order by rolname;

select to_regclass('auth.users') as auth_users,
       to_regprocedure('auth.uid()') as auth_uid,
       to_regprocedure('pg_catalog.gen_random_uuid()') as uuid_function,
       to_regprocedure('pg_catalog.sha256(bytea)') as sha256_function,
       has_table_privilege(current_user, to_regclass('auth.users'), 'TRIGGER') as can_create_auth_trigger,
       has_table_privilege(current_user, to_regclass('auth.users'), 'SELECT') as can_read_auth_users,
       has_table_privilege(current_user, to_regclass('auth.users'), 'REFERENCES') as can_reference_auth_users;

select column_name, data_type, udt_schema, udt_name
from information_schema.columns
where table_schema='auth' and table_name='users'
  and column_name in ('id','email','email_confirmed_at')
order by column_name;

-- PUBLIC e AUTH já devem existir. PRIVATE ausente é o cenário inicial esperado.
select n.nspname, pg_get_userbyid(n.nspowner) as owner, n.nspacl
from pg_namespace n where n.nspname in ('public','private','auth');

-- Se houver qualquer objeto de aplicação abaixo, interromper e revisar conflito.
-- Inclui tabelas, views, sequências e índices, não só o Table Editor.
select n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner) as owner,
       c.relrowsecurity, c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','private')
order by n.nspname,c.relname;

select n.nspname, t.typname, t.typtype, pg_get_userbyid(t.typowner) as owner
from pg_type t join pg_namespace n on n.oid=t.typnamespace
where n.nspname='private' or (n.nspname='public' and t.typname='member_role')
order by n.nspname,t.typname;

select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_userbyid(p.proowner) as owner, p.prosecdef, p.proconfig, p.proacl
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','private')
order by n.nspname,p.proname,arguments;

-- Todos os gatilhos de usuário existentes em Auth, mesmo com outro nome.
select t.tgname, t.tgenabled, fn.nspname as function_schema, p.proname as function_name
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
join pg_namespace fn on fn.oid=p.pronamespace
where t.tgrelid=to_regclass('auth.users') and not t.tgisinternal
order by t.tgname;

select schemaname,tablename,policyname,roles,cmd,qual,with_check
from pg_policies where schemaname in ('public','private')
order by schemaname,tablename,policyname;

-- Privilégios padrão são por criador/schema. NULL no schema significa default global.
select pg_get_userbyid(d.defaclrole) as creator, n.nspname as schema_name,
       d.defaclobjtype, d.defaclacl
from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
order by creator,schema_name,d.defaclobjtype;

select r.rolname,
       has_schema_privilege(r.oid,'public','USAGE') as public_usage,
       has_schema_privilege(r.oid,'public','CREATE') as public_create
from pg_roles r where r.rolname in ('anon','authenticated','service_role','postgres');

-- Contagem somente: não retorna e-mails, UUIDs ou outros dados dos usuários.
select count(*) as existing_auth_users from auth.users;

-- Apenas detectar a existência de histórico da CLI; não presumir que exista.
select to_regclass('supabase_migrations.schema_migrations') as cli_history;
-- Se cli_history existir, consultar seu histórico separadamente, após conferir o projeto:
-- select version from supabase_migrations.schema_migrations order by version;
