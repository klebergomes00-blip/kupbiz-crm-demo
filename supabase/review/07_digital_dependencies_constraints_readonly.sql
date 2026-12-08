-- SOMENTE LEITURA. Detalha exatamente as restricoes da secao 7 do preflight 05.
-- Uma unica consulta e uma unica linha JSON. Nao consulta registros comerciais.
-- Nao chama funcoes da aplicacao, nao executa DDL/DML nem modifica a sessao.
with details as (
 select
  n.nspname as schema_name, c.relname as table_name,
  pg_get_userbyid(c.relowner) as table_owner, c.relrowsecurity as rls_enabled,
  k.conname as constraint_name, k.contype as constraint_type,
  k.convalidated as validated, k.condeferrable as deferrable,
  k.condeferred as initially_deferred,
  pg_get_constraintdef(k.oid,true) as definition,
  coalesce((
   select jsonb_agg(jsonb_build_object('position',a.ordinality,'name',p.attname,
    'type',format_type(p.atttypid,p.atttypmod),'not_null',p.attnotnull) order by a.ordinality)
   from unnest(k.conkey) with ordinality a(attnum,ordinality)
   join pg_attribute p on p.attrelid=c.oid and p.attnum=a.attnum
  ),'[]'::jsonb) as columns,
  rn.nspname as referenced_schema, rc.relname as referenced_table,
  coalesce((
   select jsonb_agg(jsonb_build_object('position',a.ordinality,'name',p.attname,
    'type',format_type(p.atttypid,p.atttypmod)) order by a.ordinality)
   from unnest(k.confkey) with ordinality a(attnum,ordinality)
   join pg_attribute p on p.attrelid=k.confrelid and p.attnum=a.attnum
  ),'[]'::jsonb) as referenced_columns,
  i.indisunique as supporting_index_unique, i.indisvalid as supporting_index_valid,
  i.indisready as supporting_index_ready,
  case when k.conindid<>0 then pg_get_indexdef(k.conindid) end as supporting_index_definition
 from pg_constraint k
 join pg_class c on c.oid=k.conrelid
 join pg_namespace n on n.oid=c.relnamespace
 left join pg_class rc on rc.oid=k.confrelid
 left join pg_namespace rn on rn.oid=rc.relnamespace
 left join pg_index i on i.indexrelid=k.conindid
 where n.nspname='public' and c.relname in ('companies','organization_members')
  and k.contype in ('p','u','f')
)
select jsonb_build_object(
 'executor',current_user,
 'server_version',current_setting('server_version'),
 'constraint_count',(select count(*) from details),
 'constraints',coalesce((select jsonb_agg(to_jsonb(d) order by d.table_name,d.constraint_name) from details d),'[]'::jsonb)
) as resultado;
