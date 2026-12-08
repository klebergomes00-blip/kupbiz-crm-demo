import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

for (const autoExpose of [true, false])
  test(`Proposta Leads: compatibilidade, CRUD, RLS e preflight local (exposição automática ${autoExpose ? "ativa" : "desativada"})`, async () => {
    const db = new PGlite();
    const uuid = (n) =>
      `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const query = async (sql, args = []) => (await db.query(sql, args)).rows;
    const scalar = async (sql, args = []) =>
      Object.values((await query(sql, args))[0])[0];
    const asUser = async (n) => {
      await db.exec("reset role");
      await query("select set_config('request.jwt.claim.sub',$1,false)", [
        n ? uuid(n) : "",
      ]);
      await db.exec(n ? "set role authenticated" : "set role anon");
    };
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
      alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
      for (const file of ["202611030001_core.sql", "202611030002_access.sql"])
        await db.exec(
          await readFile(
            new URL(`../supabase/migrations/${file}`, import.meta.url),
            "utf8",
          ),
        );
      for (let n = 1; n <= 5; n++)
        await query("insert into auth.users values($1,$2,now())", [
          uuid(n),
          `synthetic${n}@example.test`,
        ]);
      const a = await scalar(
        "select private.bootstrap_organization('Empresa teste A',$1)",
        [uuid(1)],
      );
      const b = await scalar(
        "select private.bootstrap_organization('Empresa teste B',$1)",
        [uuid(2)],
      );
      await query(
        "insert into public.organization_members(organization_id,user_id,role) values($1,$2,'comercial'),($1,$3,'operacional'),($1,$4,'gestor')",
        [a, uuid(3), uuid(4), uuid(5)],
      );
      const legacy = await scalar(
        "insert into public.companies(organization_id,name) values($1,'Anterior') returning id",
        [a],
      );
      // Simula a opção desativada para novos objetos, preservando os grants existentes.
      // O EXECUTE global de PUBLIC permanece, como no PostgreSQL/Supabase.
      if (!autoExpose)
        await db.exec(`
      alter default privileges in schema public revoke select,insert,update,delete on tables from anon,authenticated,service_role;
      alter default privileges in schema public revoke execute on functions from anon,authenticated,service_role;
    `);
      const verification = await readFile(
        new URL(
          "../supabase/review/04_leads_proposal_readonly.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await db.exec("begin read only");
      const preflight = await query(verification);
      assert.equal(preflight.length, 8);
      assert.equal(preflight[0].resultado.new_columns_found, 0);
      assert.equal(preflight[2].resultado.length, 0);
      await db.exec("rollback");
      await db.exec(
        await readFile(
          new URL(
            "../supabase/proposed-migrations/202611040001_leads.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await db.exec("begin read only");
      const postflight = await query(verification);
      assert.equal(postflight.length, 8);
      assert.equal(postflight[0].resultado.new_columns_found, 25);
      assert.equal(postflight[2].resultado.length, 5);
      assert.equal(postflight[4].resultado.length, 5);
      await db.exec("rollback");
      assert.equal(
        await scalar("select has_schema_privilege('anon','private','USAGE')"),
        false,
      );
      assert.equal(
        await scalar(
          "select has_schema_privilege('authenticated','private','USAGE')",
        ),
        true,
      );
      assert.equal(
        await scalar(
          "select has_table_privilege('authenticated','public.lead_interactions','SELECT')",
        ),
        true,
      );
      for (const privilege of ["UPDATE", "DELETE", "INSERT", "TRUNCATE"])
        assert.equal(
          await scalar(
            "select has_table_privilege('authenticated','public.lead_interactions',$1)",
            [privilege],
          ),
          false,
        );
      for (const column of [
        "organization_id",
        "company_id",
        "contact_id",
        "kind",
        "summary",
        "occurred_at",
      ])
        assert.equal(
          await scalar(
            "select has_column_privilege('authenticated','public.lead_interactions',$1,'INSERT')",
            [column],
          ),
          true,
        );
      for (const column of ["id", "created_by", "created_at"])
        assert.equal(
          await scalar(
            "select has_column_privilege('authenticated','public.lead_interactions',$1,'INSERT')",
            [column],
          ),
          false,
        );
      for (const fn of [
        "public.lead_assignees(uuid,boolean)",
        "public.create_company_lead(uuid,jsonb,jsonb)",
      ]) {
        assert.equal(
          await scalar("select has_function_privilege('anon',$1,'EXECUTE')", [
            fn,
          ]),
          false,
        );
        assert.equal(
          await scalar(
            "select has_function_privilege('authenticated',$1,'EXECUTE')",
            [fn],
          ),
          true,
        );
      }
      for (const fn of [
        "private.touch_lead_row()",
        "private.check_company_owner()",
        "private.check_activity_company()",
      ])
        assert.equal(
          await scalar(
            "select has_function_privilege('authenticated',$1,'EXECUTE')",
            [fn],
          ),
          false,
        );
      for (const column of ["industry", "row_version", "owner_id"])
        assert.equal(
          await scalar(
            "select has_column_privilege('authenticated','public.companies',$1,'UPDATE')",
            [column],
          ),
          true,
        );
      const prior = (
        await query(
          "select name,priority,commercial_status from public.companies where id=$1",
          [legacy],
        )
      )[0];
      assert.deepEqual(prior, {
        name: "Anterior",
        priority: "nao_definida",
        commercial_status: "nao_classificado",
      });

      await asUser(0);
      await assert.rejects(query("select * from public.lead_interactions"));
      await assert.rejects(query("select public.lead_assignees($1)", [a]));
      await asUser(3);
      const lead = await scalar(
        "select public.create_company_lead($1,$2::jsonb,$3::jsonb)",
        [
          a,
          JSON.stringify({
            name: "Lead de teste",
            industry: "Serviços",
            city: "Brasília",
            state: "DF",
            email: "synthetic@example.test",
            whatsapp: "61999999999",
            instagram: "https://instagram.com/example",
            priority: "alta",
            commercial_status: "novo",
            owner_id: uuid(3),
            organization_id: b,
          }),
          JSON.stringify({
            full_name: "Contato de teste",
            position: "Diretor",
          }),
        ],
      );
      assert.equal(
        await scalar(
          "select organization_id from public.companies where id=$1",
          [lead],
        ),
        a,
      );
      const contact = await scalar(
        "select id from public.contacts where company_id=$1",
        [lead],
      );
      assert.ok(contact);
      const before = Number(
        await scalar("select row_version from public.companies where id=$1", [
          lead,
        ]),
      );
      const changed = await query(
        "update public.companies set notes='Anotação real em teste' where id=$1 and row_version=$2 returning row_version",
        [lead, before],
      );
      assert.equal(Number(changed[0].row_version), before + 1);
      assert.equal(
        (
          await query(
            "update public.companies set notes='Edição antiga' where id=$1 and row_version=$2 returning id",
            [lead, before],
          )
        ).length,
        0,
      );
      assert.equal(
        Number(
          await scalar(
            "select count(*) from public.companies where organization_id=$1 and search_text ilike $2",
            [a, "%brasília%"],
          ),
        ),
        1,
      );
      await assert.rejects(
        query(
          "update public.companies set priority='inexistente' where id=$1",
          [lead],
        ),
      );
      await assert.rejects(
        query("update public.companies set owner_id=$1 where id=$2", [
          uuid(2),
          lead,
        ]),
      );
      await assert.rejects(
        query("update public.companies set owner_id=$1 where id=$2", [
          uuid(4),
          lead,
        ]),
      );
      await assert.rejects(
        query("update public.companies set organization_id=$1 where id=$2", [
          b,
          lead,
        ]),
      );
      await assert.rejects(
        query("select public.create_company_lead($1,$2::jsonb,$3::jsonb)", [
          a,
          JSON.stringify({ name: "Deve reverter" }),
          JSON.stringify({ full_name: "" }),
        ]),
      );
      assert.equal(
        Number(
          await scalar(
            "select count(*) from public.companies where name='Deve reverter'",
          ),
        ),
        0,
      );
      await query(
        "insert into public.lead_interactions(organization_id,company_id,contact_id,kind,summary) values($1,$2,$3,'whatsapp','Interação sintética do teste')",
        [a, lead, contact],
      );
      assert.equal(
        await scalar(
          "select created_by from public.lead_interactions where company_id=$1",
          [lead],
        ),
        uuid(3),
      );
      await assert.rejects(
        query(
          "update public.lead_interactions set summary='Adulteração' where company_id=$1",
          [lead],
        ),
      );
      await assert.rejects(
        query("delete from public.lead_interactions where company_id=$1", [
          lead,
        ]),
      );
      await assert.rejects(
        query(
          "insert into public.lead_interactions(organization_id,company_id,kind,summary,created_by) values($1,$2,'nota','Autor forjado',$3)",
          [a, lead, uuid(1)],
        ),
      );
      await query(
        "insert into public.activities(organization_id,company_id,assigned_to,title) values($1,$2,$3,'Atividade comercial')",
        [a, lead, uuid(4)],
      );
      await query(
        "insert into public.activities(organization_id,assigned_to,title) values($1,$2,'Tarefa operacional anterior')",
        [a, uuid(4)],
      );
      // O nome é do profile real da identidade; os demais perfis continuam privados.
      await query(
        "update public.profiles set full_name='Pessoa comercial' where id=$1",
        [uuid(3)],
      );
      assert.equal(
        (
          await query(
            "update public.profiles set full_name='Tentativa' where id=$1 returning id",
            [uuid(1)],
          )
        ).length,
        0,
      );
      assert.equal(
        (
          await query("select full_name from public.profiles where id=$1", [
            uuid(1),
          ])
        ).length,
        0,
      );
      await assert.rejects(
        query("update public.profiles set created_at=now() where id=$1", [
          uuid(3),
        ]),
      );
      const options = await query("select * from public.lead_assignees($1)", [
        a,
      ]);
      assert.equal(options.length, 3);
      assert.equal(
        options.find((m) => m.user_id === uuid(3)).full_name,
        "Pessoa comercial",
      );
      assert.ok(
        options.every((m) => m.user_id !== uuid(2) && m.user_id !== uuid(4)),
      );
      await assert.rejects(query("select public.lead_assignees($1)", [b]));
      await asUser(2);
      assert.equal(
        Number(
          await scalar("select count(*) from public.companies where id=$1", [
            lead,
          ]),
        ),
        0,
      );
      assert.equal(
        Number(
          await scalar(
            "select count(*) from public.lead_interactions where company_id=$1",
            [lead],
          ),
        ),
        0,
      );
      await assert.rejects(
        query(
          "insert into public.lead_interactions(organization_id,company_id,kind,summary) values($1,$2,'nota','Ataque')",
          [b, lead],
        ),
      );
      const other = await scalar(
        "select public.create_company_lead($1,$2::jsonb,$3::jsonb)",
        [b, '{"name":"Outro lead"}', '{"full_name":"Outro contato"}'],
      );
      const otherContact = await scalar(
        "select id from public.contacts where company_id=$1",
        [other],
      );
      await asUser(3);
      await assert.rejects(
        query(
          "insert into public.lead_interactions(organization_id,company_id,contact_id,kind,summary) values($1,$2,$3,'nota','Contato de outro tenant')",
          [a, lead, otherContact],
        ),
      );
      await asUser(4);
      assert.equal(
        Number(await scalar("select count(*) from public.companies")),
        0,
      );
      assert.equal(
        Number(await scalar("select count(*) from public.lead_interactions")),
        0,
      );
      assert.equal(
        Number(await scalar("select count(*) from public.activities")),
        1,
      );
      await assert.rejects(query("select public.lead_assignees($1)", [a]));
      await assert.rejects(
        query(
          'select public.create_company_lead($1,\'{"name":"Negado"}\'::jsonb)',
          [a],
        ),
      );
      await assert.rejects(
        query(
          "insert into public.activities(organization_id,company_id,assigned_to,title) values($1,$2,$3,'Tentativa')",
          [a, lead, uuid(4)],
        ),
      );
      await asUser(1);
      await query("select public.change_member($1,$2,'comercial',false)", [
        a,
        uuid(3),
      ]);
      await assert.rejects(
        query("update public.companies set owner_id=$1 where id=$2", [
          uuid(3),
          legacy,
        ]),
      );
      // Atribuição anterior é preservada; desativação não remove histórico.
      await query("update public.companies set archived_at=now() where id=$1", [
        lead,
      ]);
      await assert.rejects(
        query("delete from public.companies where id=$1", [lead]),
      );
      assert.equal(
        (
          await query("delete from public.companies where id=$1 returning id", [
            legacy,
          ])
        ).length,
        1,
      );
      await asUser(3);
      assert.equal(
        Number(await scalar("select count(*) from public.companies")),
        0,
      );
    } finally {
      await db.close();
    }
  });
