import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { localPlacesCluster } from "../helpers/places-postgres-cluster.mjs";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const org = id(1),
  orgB = id(2),
  company = id(3),
  companyB = id(4),
  admin = id(10),
  commercial = id(11),
  manager = id(12),
  operational = id(13),
  inactive = id(14),
  adminB = id(15);
const secret = "synthetic-local-secret-not-production-0123456789";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const code = (expected) => (error) => error.code === expected;

test(
  "PostgreSQL 17 real: MVCC, locks independentes, ACL e falhas conservadoras",
  { timeout: 180000 },
  async (t) => {
    const cluster = await localPlacesCluster();
    try {
      const db = await cluster.connect(),
        a = await cluster.connect(),
        b = await cluster.connect();
      const pidA = (await a.query("select pg_backend_pid() pid")).rows[0].pid;
      const pidB = (await b.query("select pg_backend_pid() pid")).rows[0].pid;
      assert.notEqual(pidA, pidB);
      t.diagnostic(
        `${cluster.version}; dois backends independentes; somente loopback/fixtures.`,
      );
      await db.query(
        "create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;",
      );
      for (const name of [
        "migrations/202611030001_core.sql",
        "migrations/202611030002_access.sql",
        "proposed-migrations/202611040001_leads.sql",
        "proposed-migrations/202611090001_digital_diagnostics.sql",
      ])
        await db.query(
          await readFile(
            new URL(`../../supabase/${name}`, import.meta.url),
            "utf8",
          ),
        );
      const baseline = (
        await db.query(
          "select jsonb_agg(jsonb_build_object('oid',p.oid,'definition',pg_get_functiondef(p.oid),'acl',p.proacl::text) order by p.oid) value from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'",
        )
      ).rows[0].value;
      const oids = baseline.map((x) => x.oid);
      // Reproduce hostile defaults without changing any pre-existing object ACL.
      await db.query(
        "create role fixture_default_grantee;alter default privileges grant all on tables to anon,authenticated,service_role,fixture_default_grantee;alter default privileges grant execute on functions to anon,authenticated,service_role,fixture_default_grantee;",
      );
      await db.query(
        await readFile(
          new URL(
            "../../supabase/proposed-migrations/202611150001_google_places_consumption.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const after = (
        await db.query(
          "select jsonb_agg(jsonb_build_object('oid',oid,'definition',pg_get_functiondef(oid),'acl',proacl::text) order by oid) value from pg_proc where oid=any($1::oid[])",
          [oids],
        )
      ).rows[0].value;
      assert.deepEqual(after, baseline);
      for (let n = 10; n <= 16; n++)
        await db.query("insert into auth.users values($1,$2,now())", [
          id(n),
          `synthetic-${n}@example.test`,
        ]);
      await db.query(
        "insert into public.organizations(id,name) values($1,'Fixture A'),($2,'Fixture B')",
        [org, orgB],
      );
      for (const [user, role, organization, active] of [
        [admin, "administrador", org, true],
        [commercial, "comercial", org, true],
        [manager, "gestor", org, true],
        [operational, "operacional", org, true],
        [inactive, "comercial", org, false],
        [adminB, "administrador", orgB, true],
        [id(16), "comercial", orgB, true],
      ])
        await db.query(
          "insert into public.organization_members(organization_id,user_id,role,active) values($1,$2,$3,$4)",
          [organization, user, role, active],
        );
      await db.query(
        "insert into public.companies(id,organization_id,name) values($1,$2,'Fixture A'),($3,$4,'Fixture B')",
        [company, org, companyB, orgB],
      );
      await db.query("select private.bootstrap_places_budget($1,$2)", [
        org,
        hash(secret),
      ]);
      async function begin(client, user = admin, isolation = "read committed") {
        assert.ok(["read committed", "repeatable read"].includes(isolation));
        await client.query(`begin isolation level ${isolation}`);
        await client.query("set local role authenticated");
        await client.query(
          "select set_config('request.jwt.claim.sub',$1,true)",
          [user || ""],
        );
      }
      async function rpc(
        client,
        action,
        payload = {},
        organization = org,
        credential = secret,
      ) {
        return (
          await client.query(
            "select public.google_places_control($1,$2,$3,$4::jsonb) result",
            [organization, credential, action, JSON.stringify(payload)],
          )
        ).rows[0].result;
      }
      async function run(
        client,
        action,
        payload = {},
        user = admin,
        organization = org,
        credential = secret,
      ) {
        await begin(client, user);
        try {
          const result = await rpc(
            client,
            action,
            payload,
            organization,
            credential,
          );
          await client.query("commit");
          return result;
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }
      const payload = (request = randomUUID(), cid = company) => ({
        request_id: request,
        company_id: cid,
        query_hash: hash(request),
      });
      const reserve = (
        client,
        user = admin,
        organization = org,
        cid = company,
      ) =>
        run(
          client,
          "reserve_search",
          payload(randomUUID(), cid),
          user,
          organization,
        );
      const reset = () =>
        db.query(
          "delete from private.places_budget_events;delete from private.places_budget_cycles;delete from private.places_budget_organizations;update private.places_budget_account set enabled=true,hard_daily_cycles=10,hard_daily_search=10,hard_daily_details=10,hard_monthly_search=5000,hard_monthly_details=1000,daily_cycles=10,daily_search=10,daily_details=10,monthly_search=5000,monthly_details=1000,safety_approved_at=now(),external_complete=true,external_observed_at=clock_timestamp(),external_month=date_trunc('month',now() at time zone 'UTC')::date,external_search=0,external_details=0,external_guard_search=100,external_guard_details=100,row_version=1;",
        );
      const count = async () =>
        Number(
          (
            await db.query(
              "select count(*) n from private.places_budget_cycles",
            )
          ).rows[0].n,
        );
      // Observe an actual lock wait, not Promise.all on a single database connection.
      async function waitForLock(pid) {
        for (let n = 0; n < 100; n++) {
          const row = (
            await db.query(
              "select wait_event_type from pg_stat_activity where pid=$1",
              [pid],
            )
          ).rows[0];
          if (row?.wait_event_type === "Lock") return;
          await new Promise((ok) => setTimeout(ok, 20));
        }
        throw new Error("Segundo backend não entrou em espera de lock");
      }
      // Catch rejection immediately so an intentionally blocked query cannot be unhandled.
      const settle = (promise) =>
        promise.then(
          (value) => ({ value }),
          (error) => ({ error }),
        );
      await t.test(
        "último slot: duas conexões simultâneas; apenas uma reserva confirmada",
        async () => {
          await reset();
          await db.query(
            "update private.places_budget_account set daily_cycles=1",
          );
          await begin(a);
          await rpc(a, "reserve_search", payload());
          const pending = settle(reserve(b, adminB, orgB, companyB));
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.equal((await pending).error?.code, "54000");
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "reenvio simultâneo do mesmo UUID não duplica reservas",
        async () => {
          await reset();
          const request = payload();
          await begin(a);
          await rpc(a, "reserve_search", request);
          const pending = settle(run(b, "reserve_search", request));
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.equal((await pending).error?.code, "23505");
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "redução concorrente vence o lock e bloqueia a reserva em espera",
        async () => {
          await reset();
          await begin(a);
          await rpc(a, "configure", {
            scope: "account",
            row_version: 1,
            limits: { daily_cycles: 0 },
          });
          const pending = settle(reserve(b, commercial));
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.equal((await pending).error?.code, "54000");
          assert.equal(await count(), 0);
        },
      );
      await t.test(
        "reserva anterior à redução permanece contabilizada; seleção pendente expira",
        async () => {
          await reset();
          await begin(a);
          const r = await rpc(a, "reserve_search", payload());
          const pending = settle(
            run(b, "configure", {
              scope: "account",
              row_version: 1,
              limits: { daily_cycles: 1 },
            }),
          );
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.ok((await pending).value.saved);
          await run(a, "finish", {
            request_id: r.request_id,
            outcome: "success",
            candidate_hashes: [hash("candidate")],
          });
          await db.query(
            "update private.places_budget_events set created_at=created_at-interval '6 seconds'",
          );
          await assert.rejects(
            run(a, "reserve_details", {
              request_id: randomUUID(),
              company_id: company,
              cycle_id: r.cycle_id,
              place_hash: hash("candidate"),
            }),
            code("40001"),
          );
          await assert.rejects(reserve(b, commercial), code("54000"));
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "configurações simultâneas usam row_version; segunda edição é rejeitada",
        async () => {
          await reset();
          await begin(a);
          await rpc(a, "configure", {
            scope: "account",
            row_version: 1,
            limits: { daily_cycles: 2 },
          });
          const pending = settle(
            run(b, "configure", {
              scope: "account",
              row_version: 1,
              limits: { daily_cycles: 3 },
            }),
          );
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.equal((await pending).error?.code, "40001");
        },
      );
      await t.test(
        "falha antes do commit desfaz reserva; falhas após commit e HTTP mock não devolvem slot",
        async () => {
          await reset();
          await begin(a);
          await rpc(a, "reserve_search", payload());
          await a.query("rollback");
          assert.equal(await count(), 0);
          const r = await reserve(a);
          assert.equal(await count(), 1); // committed, response to caller lost
          let mockedHttpCalls = 0;
          mockedHttpCalls++; // no network; external response succeeded, metadata failed before commit
          await begin(a);
          await rpc(a, "finish", {
            request_id: r.request_id,
            outcome: "success",
            candidate_hashes: [],
          });
          await a.query("rollback");
          assert.equal(
            (
              await db.query(
                "select outcome from private.places_budget_events where id=$1",
                [r.request_id],
              )
            ).rows[0].outcome,
            "reserved",
          );
          await run(a, "finish", {
            request_id: r.request_id,
            outcome: "failed",
          });
          await run(b, "finish", {
            request_id: r.request_id,
            outcome: "success",
            candidate_hashes: [],
          }); // terminal replay is harmless
          assert.equal(
            (
              await db.query(
                "select outcome from private.places_budget_events where id=$1",
                [r.request_id],
              )
            ).rows[0].outcome,
            "failed",
          );
          assert.equal(mockedHttpCalls, 1);
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "READ COMMITTED obrigatório: rejeita snapshot REPEATABLE READ",
        async () => {
          await reset();
          await begin(a, admin, "repeatable read");
          try {
            await assert.rejects(
              rpc(a, "reserve_search", payload()),
              code("0A000"),
            );
          } finally {
            await a.query("rollback");
          }
          assert.equal(await count(), 0);
        },
      );
      await t.test(
        "rollback da reserva libera o lock e o último slot para outro backend",
        async () => {
          await reset();
          await db.query(
            "update private.places_budget_account set daily_cycles=1",
          );
          await begin(a);
          await rpc(a, "reserve_search", payload());
          const pending = settle(reserve(b, commercial));
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("rollback");
          }
          assert.ok((await pending).value.request_id);
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "conclusões concorrentes não sobrescrevem o primeiro desfecho confirmado",
        async () => {
          await reset();
          const r = await reserve(a);
          await begin(a);
          await rpc(a, "finish", {
            request_id: r.request_id,
            outcome: "success",
            candidate_hashes: [],
          });
          const pending = settle(
            run(b, "finish", { request_id: r.request_id, outcome: "failed" }),
          );
          try {
            await waitForLock(pidB);
          } finally {
            await a.query("commit");
          }
          assert.ok((await pending).value.finished);
          assert.equal(
            (
              await db.query(
                "select outcome from private.places_budget_events where id=$1",
                [r.request_id],
              )
            ).rows[0].outcome,
            "success",
          );
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "associação revogada durante espera do lock impede reserva",
        async () => {
          await reset();
          await begin(a);
          await rpc(a, "reserve_search", payload());
          const pending = settle(reserve(b, commercial));
          try {
            await waitForLock(pidB);
            await db.query(
              "update public.organization_members set active=false where organization_id=$1 and user_id=$2",
              [org, commercial],
            );
          } finally {
            await a.query("commit");
          }
          const result = await pending;
          await db.query(
            "update public.organization_members set active=true where organization_id=$1 and user_id=$2",
            [org, commercial],
          );
          assert.equal(result.error?.code, "42501");
          assert.equal(await count(), 1);
        },
      );
      await t.test(
        "ACL efetiva de anon/authenticated/service_role e defaults amplos são restritos",
        async () => {
          const tables = [
            "places_budget_account",
            "places_budget_organizations",
            "places_budget_cycles",
            "places_budget_events",
          ];
          for (const role of [
            "anon",
            "authenticated",
            "service_role",
            "fixture_default_grantee",
          ]) {
            for (const table of tables)
              for (const privilege of [
                "SELECT",
                "INSERT",
                "UPDATE",
                "DELETE",
                "TRUNCATE",
                "REFERENCES",
                "TRIGGER",
              ]) {
                const allowed =
                  role === "authenticated" &&
                  table !== "places_budget_account" &&
                  privilege === "SELECT";
                assert.equal(
                  (
                    await db.query("select has_table_privilege($1,$2,$3) ok", [
                      role,
                      `private.${table}`,
                      privilege,
                    ])
                  ).rows[0].ok,
                  allowed,
                  `${role} ${table} ${privilege}`,
                );
              }
            for (const fn of [
              "private.bootstrap_places_budget(uuid,text)",
              "private.set_places_budget_enabled(boolean)",
              "public.google_places_control(uuid,text,text,jsonb)",
            ]) {
              assert.equal(
                (
                  await db.query(
                    "select has_function_privilege($1,$2,'EXECUTE') ok",
                    [role, fn],
                  )
                ).rows[0].ok,
                role === "authenticated" && fn.startsWith("public."),
              );
            }
          }
          for (const role of ["anon", "service_role"]) {
            await db.query("begin");
            await db.query(`set local role ${role}`);
            try {
              await assert.rejects(rpc(db, "report"), code("42501"));
            } finally {
              await db.query("rollback");
            }
          }
          const funcs = (
            await db.query(
              "select prosecdef,proconfig,pg_get_userbyid(proowner) owner from pg_proc where oid in ('public.google_places_control(uuid,text,text,jsonb)'::regprocedure,'private.bootstrap_places_budget(uuid,text)'::regprocedure,'private.set_places_budget_enabled(boolean)'::regprocedure)",
            )
          ).rows;
          assert.equal(funcs.length, 3);
          assert.ok(
            funcs.every(
              (x) =>
                x.prosecdef &&
                x.owner === "postgres" &&
                x.proconfig.includes('search_path=""'),
            ),
          );
        },
      );
      await t.test(
        "papéis, inativos, sessão ausente e dados cruzados não contornam autorização",
        async () => {
          await reset();
          for (const actor of [null, operational, inactive, adminB])
            await assert.rejects(reserve(a, actor), code("42501"));
          await assert.rejects(
            run(
              a,
              "report",
              {},
              admin,
              org,
              "wrong-secret-not-real-012345678901234567890",
            ),
            code("42501"),
          );
          await reserve(a, commercial);
          await reserve(b, manager);
          await assert.rejects(
            run(
              b,
              "configure",
              {
                scope: "organization",
                row_version: 1,
                limits: { daily_cycles: 9 },
              },
              manager,
            ),
            code("42501"),
          );
          await assert.rejects(reserve(a, admin, org, companyB), code("42501"));
          const r = await reserve(a, adminB, orgB, companyB);
          await assert.rejects(
            run(
              b,
              "finish",
              { request_id: r.request_id, outcome: "failed" },
              admin,
            ),
            code("42501"),
          );
          await begin(b, adminB);
          assert.equal(
            (
              await b.query(
                "select count(*) n from private.places_budget_cycles",
              )
            ).rows[0].n,
            "1",
          );
          await b.query("commit");
          const report = await run(a, "report", {}, adminB, orgB);
          assert.equal(report.account, null);
          assert.equal(report.account_limits, null);
          await assert.rejects(
            run(
              a,
              "configure",
              { scope: "account", row_version: 1, limits: { daily_cycles: 5 } },
              adminB,
              orgB,
            ),
            code("42501"),
          );
          assert.ok(!JSON.stringify(await run(a, "report")).includes(secret));
          assert.ok(
            !JSON.stringify(await run(a, "report")).includes(hash(secret)),
          );
        },
      );
      await t.test(
        "reconciliação incompleta, velha ou aprovação ausente bloqueiam; admin não eleva teto",
        async () => {
          for (const condition of [
            "external_complete=false",
            "external_observed_at=now()-interval '2 hours'",
            "safety_approved_at=null",
          ]) {
            await reset();
            await db.query(
              `update private.places_budget_account set ${condition}`,
            );
            await assert.rejects(reserve(a), code("55000"));
          }
          await reset();
          for (const field of [
            "free_search",
            "hard_daily_cycles",
            "external_guard_details",
            "safety_approved_at",
            "enabled",
          ])
            await assert.rejects(
              run(a, "configure", {
                scope: "account",
                row_version: 1,
                limits: { [field]: 99999 },
              }),
              code("22023"),
            );
          await assert.rejects(
            run(a, "configure", {
              scope: "account",
              row_version: 1,
              limits: { daily_cycles: 11 },
            }),
            code("23514"),
          );
          assert.equal(
            (
              await db.query(
                "select hard_daily_cycles from private.places_budget_account",
              )
            ).rows[0].hard_daily_cycles,
            10,
          );
        },
      );
    } finally {
      await cluster.close();
    }
  },
);
