import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("Preflight consolidado retorna todas as seções em transação somente leitura", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;`);
    const sql = await readFile(
      new URL("../supabase/review/01_preflight_readonly.sql", import.meta.url),
      "utf8",
    );
    const run = async () => {
      await db.exec("begin read only");
      const result = await db.query(sql);
      await db.exec("commit");
      assert.equal(result.rows.length, 15);
      assert.deepEqual(
        result.rows.map((r) => r.ordem),
        Array.from({ length: 15 }, (_, i) => i + 1),
      );
      return Object.fromEntries(result.rows.map((r) => [r.secao, r.resultado]));
    };
    const empty = await run();
    assert.equal(empty.historico_cli.cli_history, null);
    assert.equal(Number(empty.usuarios_auth.existing_auth_users), 0);
    assert.deepEqual(empty.relacoes_public_private, []);
    assert.equal(empty.dependencias.can_read_auth_users, true);
    // Estado sintético com conflito e usuário anterior; nada é enviado ao Supabase.
    await db.exec(`create table public.organizations(id uuid primary key);
      create schema private;
      create type public.member_role as enum ('existing');
      create function private.lock_admin(uuid) returns void language sql as $$select$$;
      insert into auth.users(id,email) values('00000000-0000-4000-8000-000000000001','synthetic@example.test');`);
    const existing = await run();
    assert.equal(existing.historico_cli.cli_history, null);
    assert.equal(Number(existing.usuarios_auth.existing_auth_users), 1);
    assert.ok(
      existing.relacoes_public_private.some(
        (r) => r.relname === "organizations",
      ),
    );
    assert.ok(
      existing.tipos_em_conflito_ou_private.some(
        (r) => r.typname === "member_role",
      ),
    );
    assert.ok(
      existing.funcoes_public_private.some((r) => r.proname === "lock_admin"),
    );
    assert.ok(existing.schemas.some((r) => r.nspname === "private"));
    assert.equal(
      JSON.stringify(existing).includes("synthetic@example.test"),
      false,
    );
  } finally {
    await db.close();
  }
});
