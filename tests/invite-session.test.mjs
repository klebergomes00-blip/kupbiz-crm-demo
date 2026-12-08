import { test } from "node:test";
import assert from "node:assert/strict";
import { createServerClient } from "@supabase/ssr";
import {
  parseInviteFragment,
  inspectInvite,
  establishInviteSession,
  confirmedInvite,
} from "../src/features/auth/invite-session.ts";

// Identidades e tokens sintéticos, usados somente pelo cliente simulado.
const tokens = {
  access_token: "synthetic-access",
  refresh_token: "synthetic-refresh",
};
const user = {
  id: "invited-user",
  email: "invited@example.test",
  email_confirmed_at: "2026-11-04",
  invited_at: "2026-11-04",
};
function client(overrides = {}) {
  const calls = [];
  return {
    calls,
    auth: {
      async getUser(jwt) {
        calls.push(["getUser", jwt]);
        return { data: { user }, error: null };
      },
      async refreshSession(input) {
        calls.push(["refreshSession", input]);
        return { data: { user }, error: null };
      },
      ...overrides,
    },
  };
}

test("Retorno padrão: fragmento completo, sem confiar em redirects ou papéis", () => {
  assert.deepEqual(
    parseInviteFragment(
      "#" +
        new URLSearchParams({
          ...tokens,
          type: "invite",
          next: "https://untrusted.example",
          role: "administrador",
        }),
    ),
    { kind: "invite", tokens },
  );
  assert.deepEqual(parseInviteFragment(""), { kind: "empty" });
  for (const hash of [
    "#type=invite",
    "#access_token=a&type=invite",
    "#access_token=a&refresh_token=b&type=recovery",
    "#access_token=a&access_token=b&refresh_token=c&type=invite",
    "#type=invite&type=invite&access_token=a&refresh_token=b",
    "#error=access_denied&error_description=secret",
    "#" +
      new URLSearchParams({
        ...tokens,
        access_token: "x".repeat(16385),
        type: "invite",
      }),
  ]) {
    assert.deepEqual(parseInviteFragment(hash), { kind: "error" });
  }
});
test("Inspeção valida identidade remota sem instalar sessão", async () => {
  const { auth, calls } = client();
  assert.equal((await inspectInvite(auth, tokens)).email, user.email);
  assert.deepEqual(calls, [["getUser", tokens.access_token]]);
});
test("Estabelecimento exige consentimento da identidade exibida e valida ambos os tokens", async () => {
  const { auth, calls } = client();
  assert.equal(await establishInviteSession(auth, tokens, user.email), true);
  assert.deepEqual(calls, [
    ["getUser", tokens.access_token],
    ["refreshSession", { refresh_token: tokens.refresh_token }],
    ["getUser", undefined],
  ]);
});
test("Conta sem convite, não confirmada ou metadata forjada não passa", async () => {
  for (const invalid of [
    null,
    { ...user, invited_at: undefined },
    { ...user, email_confirmed_at: undefined },
    {
      id: user.id,
      email: user.email,
      user_metadata: {
        invited_at: "yes",
        email_confirmed_at: "yes",
        role: "administrador",
      },
    },
  ]) {
    const { auth, calls } = client({
      getUser: async () => ({ data: { user: invalid }, error: null }),
    });
    assert.equal(confirmedInvite(invalid), false);
    assert.equal(await establishInviteSession(auth, tokens, user.email), false);
    assert.deepEqual(calls, []);
  }
});
test("E-mail de confirmação divergente, tokens ausentes e token inválido são rejeitados antes do refresh", async () => {
  const { auth, calls } = client();
  assert.equal(
    await establishInviteSession(auth, tokens, "other@example.test"),
    false,
  );
  assert.equal(await establishInviteSession(auth, {}, user.email), false);
  assert.equal(
    calls.some((c) => c[0] === "refreshSession"),
    false,
  );
  const invalid = client({
    getUser: async () => ({
      data: { user: null },
      error: { message: "internal secret" },
    }),
  });
  assert.equal(
    await establishInviteSession(invalid.auth, tokens, user.email),
    false,
  );
});
test("Refresh de outro usuário, expirado ou revogado não estabelece acesso", async () => {
  for (const response of [
    { data: { user: { ...user, id: "another-user" } }, error: null },
    { data: { user: null }, error: { message: "revoked" } },
  ]) {
    const { auth } = client({ refreshSession: async () => response });
    assert.equal(await establishInviteSession(auth, tokens, user.email), false);
  }
});
test("Identidade é revalidada após refresh, e falhas não vazam mensagens do provedor", async () => {
  for (const checked of [
    { ...user, id: "another-user" },
    null,
    { ...user, email_confirmed_at: undefined },
  ]) {
    const { auth } = client({
      getUser: async (jwt) => ({
        data: { user: jwt ? user : checked },
        error: null,
      }),
    });
    assert.equal(await establishInviteSession(auth, tokens, user.email), false);
  }
  const { auth } = client({
    refreshSession: async () => {
      throw new Error("internal secret");
    },
  });
  assert.equal(await establishInviteSession(auth, tokens, user.email), false);
});

test("SDK SSR grava sessão em cookies e revalida com o token renovado (Auth HTTP simulado)", async () => {
  const stored = new Map();
  const requests = [];
  const jwt =
    "header." +
    Buffer.from(
      JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url") +
    ".signature";
  const authUser = {
    ...user,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-11-04",
  };
  const supabase = createServerClient(
    "https://local-test.supabase.co",
    "synthetic-publishable-test-key",
    {
      cookies: {
        getAll: () => [],
        setAll(values) {
          for (const cookie of values) stored.set(cookie.name, cookie);
        },
      },
      global: {
        fetch: async (url, options) => {
          const path = new URL(url).pathname;
          requests.push({
            path,
            authorization: new Headers(options?.headers).get("Authorization"),
          });
          if (path === "/auth/v1/user") return Response.json(authUser);
          if (path === "/auth/v1/token")
            return Response.json({
              access_token: jwt,
              refresh_token: "rotated-synthetic-token",
              token_type: "bearer",
              expires_in: 3600,
              user: authUser,
            });
          throw new Error(
            "Requisição inesperada no teste; rede externa não permitida.",
          );
        },
      },
    },
  );
  assert.equal((await inspectInvite(supabase.auth, tokens)).email, user.email);
  assert.equal(stored.size, 0);
  assert.equal(
    await establishInviteSession(supabase.auth, tokens, user.email),
    true,
  );
  assert.ok([...stored.keys()].some((name) => name.includes("auth-token")));
  assert.equal(requests.at(-1).path, "/auth/v1/user");
  assert.equal(requests.at(-1).authorization, "Bearer " + jwt);
});
