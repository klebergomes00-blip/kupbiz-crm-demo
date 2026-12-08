import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("Migrações e isolamento RLS em PostgreSQL local efêmero", async () => {
  const db = new PGlite();
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const scalar = async (sql, args = []) =>
    Object.values((await query(sql, args))[0])[0];
  const as = async (n) => {
    await db.exec("reset role");
    await query("select set_config('request.jwt.claim.sub',$1,false)", [
      n ? id(n) : "",
    ]);
    await db.exec(n ? "set role authenticated" : "set role anon");
  };
  const owner = () => db.exec("reset role");
  const deny = async (sql, args = []) => assert.rejects(query(sql, args));
  try {
    // Contrato mínimo do Supabase Auth, sem rede e sem usuários reais.
    await db.exec(`create role anon; create role authenticated; create schema auth;
  create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
    for (const file of (
      await readdir(new URL("../supabase/migrations/", import.meta.url))
    ).sort()) {
      await db.exec(
        await readFile(
          new URL(`../supabase/migrations/${file}`, import.meta.url),
          "utf8",
        ),
      );
    }
    for (let n = 1; n <= 8; n++)
      await query("insert into auth.users values($1,$2,$3)", [
        id(n),
        `u${n}@example.test`,
        n === 8 ? null : new Date().toISOString(),
      ]);
    const a = await scalar(
      "select private.bootstrap_organization('Agência A',$1)",
      [id(1)],
    );
    const b = await scalar(
      "select private.bootstrap_organization('Agência B',$1)",
      [id(2)],
    );
    for (const [n, role] of [
      [3, "gestor"],
      [4, "comercial"],
      [5, "operacional"],
    ])
      await query(
        "insert into public.organization_members values($1,$2,$3,true,now())",
        [a, id(n), role],
      );
    assert.equal(await scalar("select count(*)::int from public.profiles"), 8);
    assert.equal(
      await scalar(
        "select count(*)::int from pg_tables where schemaname='public' and rowsecurity",
      ),
      11,
    );
    await as(0);
    await deny("select * from public.companies");
    await deny(
      "select public.create_invitation($1,'x@example.test','administrador')",
      [a],
    );
    await as(6);
    assert.equal(
      await scalar("select count(*)::int from public.organizations"),
      0,
    );
    await deny("select private.bootstrap_organization('Invasão',$1)", [id(6)]);
    await deny(
      "insert into public.organization_members(organization_id,user_id,role) values($1,$2,'administrador')",
      [a, id(6)],
    );
    await as(1);
    assert.equal(
      await scalar("select count(*)::int from public.organization_members"),
      4,
    ); // Sem recursão.
    const company = await scalar(
      "insert into public.companies(organization_id,name) values($1,'Cliente A') returning id",
      [a],
    );
    await deny(
      "insert into public.companies(organization_id,name) values($1,'Ataque')",
      [b],
    );
    await as(2);
    assert.equal(
      await scalar("select count(*)::int from public.companies where id=$1", [
        company,
      ]),
      0,
    );
    await deny(
      "insert into public.contacts(organization_id,company_id,full_name) values($1,$2,'Outra empresa')",
      [b, company],
    );
    await as(4);
    assert.equal(await scalar("select count(*)::int from public.companies"), 1);
    await query("update public.companies set name='Atualizado' where id=$1", [
      company,
    ]);
    await deny("update public.companies set organization_id=$1 where id=$2", [
      b,
      company,
    ]);
    assert.equal(
      (
        await query("delete from public.companies where id=$1 returning id", [
          company,
        ])
      ).length,
      0,
    );
    await deny(
      "insert into public.pipelines(organization_id,name) values($1,'Vendas')",
      [a],
    );
    await as(3);
    const pipeline = await scalar(
      "insert into public.pipelines(organization_id,name) values($1,'Vendas') returning id",
      [a],
    );
    const stage = await scalar(
      "insert into public.pipeline_stages(organization_id,pipeline_id,name,position) values($1,$2,'Novo',0) returning id",
      [a, pipeline],
    );
    const other = await scalar(
      "insert into public.pipelines(organization_id,name) values($1,'Outro') returning id",
      [a],
    );
    await deny(
      "insert into public.deals(organization_id,pipeline_id,stage_id,title) values($1,$2,$3,'Inconsistente')",
      [a, other, stage],
    );
    await query(
      "insert into public.deals(organization_id,pipeline_id,stage_id,title,owner_id) values($1,$2,$3,'Negócio',$4)",
      [a, pipeline, stage, id(4)],
    );
    await deny(
      "select public.create_invitation($1,'x@example.test','administrador')",
      [a],
    );
    await as(5);
    assert.equal(await scalar("select count(*)::int from public.deals"), 0);
    assert.equal(await scalar("select count(*)::int from public.companies"), 0);
    await query(
      "insert into public.activities(organization_id,assigned_to,title) values($1,$2,'Minha tarefa')",
      [a, id(5)],
    );
    await deny(
      "insert into public.activities(organization_id,assigned_to,title) values($1,$2,'Outra tarefa')",
      [a, id(4)],
    );
    await as(1);
    await query(
      "insert into public.activities(organization_id,assigned_to,title) values($1,$2,'Tarefa comercial')",
      [a, id(4)],
    );
    await as(5);
    assert.equal(
      await scalar("select count(*)::int from public.activities"),
      1,
    );
    await as(1);
    await deny("select public.change_member($1,$2,'gestor',true)", [a, id(1)]);
    await deny(
      "update public.organization_members set role='administrador' where user_id=$1",
      [id(4)],
    );
    await deny(
      "insert into public.audit_events(organization_id,action) values($1,'forjado')",
      [a],
    );
    await deny("delete from public.audit_events");
    await deny("update public.profiles set id=$1 where id=$2", [id(6), id(1)]);
    assert.equal(await scalar("select count(*)::int from public.profiles"), 1);
    const token = await scalar(
      "select public.create_invitation($1,'u6@example.test','comercial')",
      [a],
    );
    await as(7);
    await deny("select public.accept_invitation($1)", [token]);
    await as(6);
    await query("select public.accept_invitation($1)", [token]);
    await deny("select public.accept_invitation($1)", [token]);
    assert.equal(
      await scalar(
        "select role from public.organization_members where user_id=$1",
        [id(6)],
      ),
      "comercial",
    );
    await as(1);
    await query("select public.change_member($1,$2,'operacional',false)", [
      a,
      id(6),
    ]);
    await as(6);
    assert.equal(await scalar("select count(*)::int from public.companies"), 0);
    await as(1);
    const revoked = await scalar(
      "select public.create_invitation($1,'u7@example.test','gestor')",
      [a],
    );
    const invite = await scalar(
      "select id from public.organization_invitations where email='u7@example.test'",
    );
    await query("select public.revoke_invitation($1,$2)", [a, invite]);
    await as(7);
    await deny("select public.accept_invitation($1)", [revoked]);
    await as(1);
    const expired = await scalar(
      "select public.create_invitation($1,'u7@example.test','gestor')",
      [a],
    );
    await owner();
    await db.exec(
      "update public.organization_invitations set expires_at=now()-interval '1 day'",
    );
    await as(7);
    await deny("select public.accept_invitation($1)", [expired]);
    await as(1);
    const unconfirmed = await scalar(
      "select public.create_invitation($1,'u8@example.test','gestor')",
      [a],
    );
    await as(8);
    await deny("select public.accept_invitation($1)", [unconfirmed]);
    await as(2);
    await deny("select public.change_member($1,$2,'administrador',true)", [
      a,
      id(4),
    ]);
    assert.equal(
      await scalar(
        "select count(*)::int from public.audit_events where organization_id=$1",
        [a],
      ),
      0,
    );
    await as(1);
    assert.ok(
      (await scalar("select count(*)::int from public.audit_events")) >= 7,
    );
  } finally {
    await db.close();
  }
});
