-- SOMENTE LEITURA. Detalha a secao 8 e o contexto de permissoes do preflight 05.
-- Uma unica consulta e uma unica linha JSON. Nao expoe senhas/chaves/tokens.
-- Nao chama private.role_in ou qualquer RPC; apenas catalogos e introspeccao.
with api_roles as (
 select oid,rolname,rolsuper,rolinherit,rolcreaterole,rolbypassrls,rolcanlogin
 from pg_roles where rolname in ('anon','authenticated','service_role')
), defaults as (
 select
  pg_get_userbyid(d.defaclrole) as owner,
  case when d.defaclnamespace=0 then '(global)' else n.nspname end as schema_scope,
  d.defaclobjtype as object_type_code,
  case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences'
   when 'f' then 'functions' when 'T' then 'types' when 'n' then 'schemas'
   else d.defaclobjtype::text end as object_type,
  d.defaclacl::text as raw_acl,
  coalesce((
   select jsonb_agg(jsonb_build_object(
    'grantor',pg_get_userbyid(a.grantor),
    'grantee',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
    'privilege',a.privilege_type,'grantable',a.is_grantable
   ) order by a.grantee,a.privilege_type)
   from aclexplode(d.defaclacl) a
  ),'[]'::jsonb) as grants
 from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
 where d.defaclnamespace=0 or n.nspname in ('public','private')
), memberships as (
 select member.rolname as member_role, parent.rolname as granted_role,
  m.admin_option,m.inherit_option,m.set_option
 from pg_auth_members m join api_roles member on member.oid=m.member
 join pg_roles parent on parent.oid=m.roleid
), helper as (
 select p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_userbyid(p.proowner) as owner,p.prosecdef as security_definer,p.proconfig as configuration,
  md5(pg_get_functiondef(p.oid)) as definition_md5,
  has_function_privilege((select oid from api_roles where rolname='anon'),p.oid,'EXECUTE') as anon_execute,
  has_function_privilege((select oid from api_roles where rolname='authenticated'),p.oid,'EXECUTE') as authenticated_execute
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.proname='role_in' and p.prokind='f'
)
select jsonb_build_object(
 'executor',current_user,
 'server_version',current_setting('server_version'),
 'private_schema_present',to_regnamespace('private') is not null,
 'private_schema_owner',(select pg_get_userbyid(nspowner) from pg_namespace where nspname='private'),
 'authenticated_private_usage',has_schema_privilege((select oid from api_roles where rolname='authenticated'),to_regnamespace('private'),'USAGE'),
 'anon_private_usage',has_schema_privilege((select oid from api_roles where rolname='anon'),to_regnamespace('private'),'USAGE'),
 'executor_private_create',has_schema_privilege(to_regnamespace('private'),'CREATE'),
 'default_acl_count',(select count(*) from defaults),
 'default_privileges',coalesce((select jsonb_agg(to_jsonb(d) order by d.owner,d.schema_scope,d.object_type_code) from defaults d),'[]'::jsonb),
 'api_roles',coalesce((select jsonb_agg(to_jsonb(r)-'oid' order by r.rolname) from api_roles r),'[]'::jsonb),
 'api_role_direct_memberships',coalesce((select jsonb_agg(to_jsonb(m) order by m.member_role,m.granted_role) from memberships m),'[]'::jsonb),
 'role_helper',coalesce((select jsonb_agg(to_jsonb(h) order by h.arguments) from helper h),'[]'::jsonb),
 'interpretation_note','pg_default_acl mostra configuracoes explicitas, globais e por schema. Ausencia de linha nao elimina o EXECUTE padrao de PUBLIC em funcoes. Nao confundir defaults com os grants efetivos dos objetos existentes.'
) as resultado;
