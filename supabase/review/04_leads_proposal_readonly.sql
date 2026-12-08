-- Uma consulta somente leitura, para conferir estado ANTES e DEPOIS da proposta Leads.
-- Nao aplica a proposta nem chama RPCs. Usar como postgres no projeto conferido.
with
column_targets(table_name,column_name) as (values
 ('companies','industry'),('companies','city'),('companies','state'),('companies','phone'),
 ('companies','whatsapp'),('companies','email'),('companies','instagram'),('companies','notes'),
 ('companies','priority'),('companies','commercial_status'),('companies','owner_id'),
 ('companies','archived_at'),('companies','updated_at'),('companies','row_version'),('companies','search_text'),
 ('contacts','position'),('contacts','whatsapp'),('contacts','notes'),('contacts','archived_at'),
 ('contacts','updated_at'),('contacts','row_version'),('activities','company_id'),
 ('activities','description'),('activities','updated_at'),('activities','row_version')),
columns_found as (
 select t.*,c.data_type,c.is_nullable,c.column_default,c.is_generated,c.generation_expression,
 c.column_name is not null as present
 from column_targets t left join information_schema.columns c
 on c.table_schema='public' and c.table_name=t.table_name and c.column_name=t.column_name
),
new_functions as (
 select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
 pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='private' and p.proname in ('touch_lead_row','check_company_owner','check_activity_company'))
 or (n.nspname='public' and p.proname in ('lead_assignees','create_company_lead'))
),
target_relations as (
 select c.relname,c.relkind,c.relrowsecurity,pg_get_userbyid(c.relowner) as owner,c.relacl
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'
 and c.relname in ('companies','contacts','activities','lead_interactions','companies_leads_page_idx',
 'companies_leads_status_idx','companies_leads_owner_idx','companies_leads_location_idx',
 'contacts_lead_company_identity','activities_leads_timeline_idx','lead_interactions_timeline_idx',
 'lead_interactions_contact_idx','lead_interactions_author_idx')
),
new_triggers as (
 select c.relname as table_name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) as definition
 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and not t.tgisinternal and
 t.tgname in ('companies_lead_version','contacts_lead_version','activities_lead_version','companies_lead_owner','activities_lead_context')
),
target_policies as (
 select tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname='public'
 and tablename in ('companies','contacts','activities','lead_interactions')
),
target_constraints as (
 select c.relname as table_name,k.conname,k.contype,pg_get_constraintdef(k.oid) as definition
 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname in ('companies','contacts','activities','lead_interactions')
),
interaction_grants as (
 select grantee,table_name,column_name,privilege_type from information_schema.column_privileges
 where table_schema='public' and table_name='lead_interactions' and grantee in ('PUBLIC','anon','authenticated')
),
baseline as (
 select current_user as executor,current_setting('server_version') as version,
 to_regclass('public.companies') as companies,to_regclass('public.contacts') as contacts,
 to_regclass('public.activities') as activities,to_regclass('public.lead_interactions') as lead_interactions,
 to_regprocedure('private.role_in(uuid)') as role_helper,
 (select count(*) from public.companies) as companies_count,
 (select count(*) from public.contacts) as contacts_count,
 (select count(*) from public.activities) as activities_count,
 (select count(*) from columns_found where present) as new_columns_found
)
select 1 as ordem,'baseline' as secao,(select to_jsonb(x) from baseline x) as resultado
union all select 2,'colunas',coalesce((select jsonb_agg(to_jsonb(x) order by table_name,column_name) from columns_found x),'[]'::jsonb)
union all select 3,'funcoes',coalesce((select jsonb_agg(to_jsonb(x) order by nspname,proname) from new_functions x),'[]'::jsonb)
union all select 4,'relacoes_e_indices',coalesce((select jsonb_agg(to_jsonb(x) order by relname) from target_relations x),'[]'::jsonb)
union all select 5,'triggers',coalesce((select jsonb_agg(to_jsonb(x) order by table_name,tgname) from new_triggers x),'[]'::jsonb)
union all select 6,'politicas',coalesce((select jsonb_agg(to_jsonb(x) order by tablename,policyname) from target_policies x),'[]'::jsonb)
union all select 7,'constraints',coalesce((select jsonb_agg(to_jsonb(x) order by table_name,conname) from target_constraints x),'[]'::jsonb)
union all select 8,'grants_colunas_interacoes',coalesce((select jsonb_agg(to_jsonb(x) order by grantee,column_name,privilege_type) from interaction_grants x),'[]'::jsonb)
order by ordem;
