import { test } from "node:test";
import assert from "node:assert/strict";
import { authenticate, endSession } from "../src/features/auth/credentials.ts";
import { canAccessModule, roles } from "../src/features/auth/permissions.ts";
test("Login valida entrada, normaliza e-mail e trata falhas sem vazar detalhes", async () => {
  let calls = 0;
  const auth = {
    signInWithPassword: async (input) => {
      calls++;
      assert.equal(input.email, "a@example.test");
      return { error: null };
    },
    signOut: async () => ({ error: null }),
  };
  assert.ok(await authenticate(auth, "inválido", "senha"));
  assert.equal(calls, 0);
  assert.equal(await authenticate(auth, " a@example.test ", "senha"), null);
  assert.equal(calls, 1);
  assert.ok(
    await authenticate(
      {
        ...auth,
        signInWithPassword: async () => ({ error: { message: "segredo" } }),
      },
      "a@example.test",
      "senha",
    ),
  );
  assert.ok(
    await authenticate(
      {
        ...auth,
        signInWithPassword: async () => {
          throw new Error("segredo");
        },
      },
      "a@example.test",
      "senha",
    ),
  );
});
test("Logout encerra sessão local e não mascara falha", async () => {
  await endSession({
    signOut: async (input) => {
      assert.deepEqual(input, { scope: "local" });
      return { error: null };
    },
  });
  await assert.rejects(endSession({ signOut: async () => ({ error: {} }) }));
});
test("Matriz de autorização dos 15 módulos", () => {
  const modules = [
    "dashboard",
    "leads",
    "diagnostico-digital",
    "pipeline",
    "comunicacao",
    "propostas",
    "clientes-contratos",
    "projetos",
    "financeiro",
    "agenda",
    "equipe",
    "inteligencia-artificial",
    "automacoes",
    "relatorios",
    "configuracoes",
  ];
  const expected = {
    administrador: 15,
    gestor: 14,
    comercial: 10,
    operacional: 4,
  };
  for (const role of roles)
    assert.equal(
      modules.filter((m) => canAccessModule(role, m)).length,
      expected[role],
    );
  assert.equal(canAccessModule("operacional", "leads"), false);
  assert.equal(canAccessModule("comercial", "financeiro"), false);
  assert.equal(canAccessModule("gestor", "configuracoes"), false);
  assert.equal(canAccessModule("administrador", "inexistente"), false);
});
