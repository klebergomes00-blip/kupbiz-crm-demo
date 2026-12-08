-- PREFLIGHT CONSOLIDADO: uma unica consulta SELECT, somente leitura.
-- Nao e migracao. Nao foi executado no Supabase pelo assistente.
-- Executar como postgres no SQL Editor do projeto de desenvolvimento conferido.
-- Retorna 15 linhas ordenadas: cada resultado e um objeto/array JSON completo.
-- Arrays vazios significam ausencia de objetos, nunca aprovacao automatica.
with
ambiente as (
 select current_database() as database_name, current_user as executor,
 current_setting('server_version') as postgres_version,
 current_setting('server_version_num')::int >= 130000 as core_uuid_supported
),
roles as (
 select rolname,rolcanlogin,rolbypassrls,rolsuper,rolinherit
 from pg_roles where rolname in ('postgres','anon','authenticated','service_role','supabase_auth_admin')
),
dependencias as (
 select to_regclass('auth.users') as auth_users,
 to_regprocedure('auth.uid()') as auth_uid,
 to_regprocedure('pg_catalog.gen_random_uuid()') as uuid_function,
 to_regprocedure('pg_catalog.sha256(bytea)') as sha256_function,
 has_table_privilege(current_user,to_regclass('auth.users'),'TRIGGER') as can_create_auth_trigger,
 has_table_privilege(current_user,to_regclass('auth.users'),'SELECT') as can_read_auth_users,
 has_table_privilege(current_user,to_regclass('auth.users'),'REFERENCES') as can_reference_auth_users
),
colunas_auth as (
 select column_name,data_type,udt_schema,udt_name
 from information_schema.columns where table_schema='auth' and table_name='users'
 and column_name in ('id','email','email_confirmed_at')
),
schemas as (
 select n.nspname,pg_get_userbyid(n.nspowner) as owner,n.nspacl
 from pg_namespace n where n.nspname in ('public','private','auth')
),
relacoes as (
 select n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) as owner,
 c.relrowsecurity,c.relforcerowsecurity,c.relacl
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','private')
),
tipos as (
 select n.nspname,t.typname,t.typtype,pg_get_userbyid(t.typowner) as owner,t.typacl
 from pg_type t join pg_namespace n on n.oid=t.typnamespace
 where n.nspname='private' or (n.nspname='public' and t.typname='member_role')
),
funcoes as (
 select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
 pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,p.proacl
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private')
),
gatilhos_auth as (
 select t.tgname,t.tgenabled,fn.nspname as function_schema,p.proname as function_name
 from pg_trigger t join pg_proc p on p.oid=t.tgfoid
 join pg_namespace fn on fn.oid=p.pronamespace
 where t.tgrelid=to_regclass('auth.users') and not t.tgisinternal
),
politicas as (
 select schemaname,tablename,policyname,roles,cmd,qual,with_check
 from pg_policies where schemaname in ('public','private')
),
default_acls as (
 select pg_get_userbyid(d.defaclrole) as creator,n.nspname as schema_name,
 d.defaclobjtype,d.defaclacl
 from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
),
acesso_schemas as (
 select r.rolname,n.nspname,
 has_schema_privilege(r.oid,n.oid,'USAGE') as schema_usage,
 has_schema_privilege(r.oid,n.oid,'CREATE') as schema_create
 from pg_roles r cross join pg_namespace n
 where r.rolname in ('anon','authenticated','service_role','postgres')
 and n.nspname in ('public','private')
),
usuarios_auth as (
 -- Requer SELECT em auth.users. Em erro de permissao, parar e conferir executor.
 select count(*) as existing_auth_users,
 'contagem realizada; nenhum dado pessoal retornado'::text as status
 from auth.users
),
historico as (
 select to_regclass('supabase_migrations.schema_migrations') as cli_history,
 'NULL indica apenas ausencia da tabela da CLI; nao prova banco vazio nem ausencia de aplicacao manual.'::text as interpretation
),
membros_roles as (
 select parent.rolname as granted_role,member.rolname as member_role,m.admin_option
 from pg_auth_members m join pg_roles parent on parent.oid=m.roleid
 join pg_roles member on member.oid=m.member
 where member.rolname in ('anon','authenticated','service_role','postgres')
)
select 1 as ordem,'ambiente' as secao,(select to_jsonb(x) from ambiente x) as resultado
union all select 2,'roles',coalesce((select jsonb_agg(to_jsonb(x) order by rolname) from roles x),'[]'::jsonb)
union all select 3,'dependencias',(select to_jsonb(x) from dependencias x)
union all select 4,'colunas_auth',coalesce((select jsonb_agg(to_jsonb(x) order by column_name) from colunas_auth x),'[]'::jsonb)
union all select 5,'schemas',coalesce((select jsonb_agg(to_jsonb(x) order by nspname) from schemas x),'[]'::jsonb)
union all select 6,'relacoes_public_private',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,relname) from relacoes x),'[]'::jsonb)
union all select 7,'tipos_em_conflito_ou_private',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,typname) from tipos x),'[]'::jsonb)
union all select 8,'funcoes_public_private',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,proname,arguments) from funcoes x),'[]'::jsonb)
union all select 9,'gatilhos_auth',coalesce((select jsonb_agg(to_jsonb(x) order by tgname) from gatilhos_auth x),'[]'::jsonb)
union all select 10,'politicas_rls',coalesce((select jsonb_agg(to_jsonb(x) order by schemaname,tablename,policyname) from politicas x),'[]'::jsonb)
union all select 11,'privilegios_padrao',coalesce((select jsonb_agg(to_jsonb(x) order by creator,schema_name,defaclobjtype) from default_acls x),'[]'::jsonb)
union all select 12,'acesso_schemas',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,rolname) from acesso_schemas x),'[]'::jsonb)
union all select 13,'usuarios_auth',(select to_jsonb(x) from usuarios_auth x)
union all select 14,'historico_cli',(select to_jsonb(x) from historico x)
union all select 15,'associacoes_roles',coalesce((select jsonb_agg(to_jsonb(x) order by member_role,granted_role) from membros_roles x),'[]'::jsonb)
order by ordem;
