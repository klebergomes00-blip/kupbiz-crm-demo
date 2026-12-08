import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, createHash, createHmac } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const secret = "fixture-control-secret-not-real-0123456789";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const placeHash = (text) =>
  createHmac("sha256", secret).update(`place:${text}`).digest("hex");
const base = new URL("../src/features/google-places/", import.meta.url);
const aliases = { zod: import.meta.resolve("zod") };
async function load(file) {
  let source = (await readFile(new URL(file, base), "utf8")).replace(
    'import "server-only";',
    "",
  );
  for (const [key, value] of Object.entries(aliases))
    source = source.replaceAll(JSON.stringify(key), JSON.stringify(value));
  const code = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    })
    .outputText.replaceAll(
      '"react/jsx-runtime"',
      JSON.stringify(import.meta.resolve("react/jsx-runtime")),
    );
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return { url, module: await import(url) };
}
const schemas = await load("schemas.ts");
aliases["./schemas"] = schemas.url;
const usageSchemas = await load("consumption-schemas.ts");
aliases["./consumption-schemas"] = usageSchemas.url;
const repository = (await load("consumption-repository.ts")).module;
const config = await load("config.ts");
aliases["./config"] = config.url;
const service = (await load("service.ts")).module;

test("Consumo Places: SQL aditivo, reservas atômicas, RBAC, reconciliação e orçamento entre organizações", async (t) => {
  const db = new PGlite();
  const org = id(1),
    orgB = id(2),
    company = id(3),
    companyB = id(4),
    admin = id(10),
    otherAdmin = id(11),
    commercial = id(12),
    operational = id(13);
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`,
    );
    for (const path of [
      "migrations/202611030001_core.sql",
      "migrations/202611030002_access.sql",
      "proposed-migrations/202611040001_leads.sql",
      "proposed-migrations/202611090001_digital_diagnostics.sql",
    ])
      await db.exec(
        await readFile(new URL(`../supabase/${path}`, import.meta.url), "utf8"),
      );
    const baseline = (
      await db.query(
        "select md5(string_agg(pg_get_functiondef(p.oid),'|' order by p.oid)) hash from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('private','public') and p.prokind='f'",
      )
    ).rows[0].hash;
    const oldOids = (
      await db.query(
        "select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('private','public') and p.prokind='f'",
      )
    ).rows.map((x) => Number(x.oid));
    await db.exec(
      "create role fixture_default_grantee;alter default privileges for role postgres grant all on tables to fixture_default_grantee;alter default privileges for role postgres grant all on functions to fixture_default_grantee;",
    );
    await db.exec(
      await readFile(
        new URL(
          "../supabase/proposed-migrations/202611150001_google_places_consumption.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const after = (
      await db.query(
        "select md5(string_agg(pg_get_functiondef(oid),'|' order by oid)) hash from pg_proc where oid=any($1::oid[])",
        [oldOids],
      )
    ).rows[0].hash;
    assert.equal(after, baseline);
    for (let n = 10; n < 45; n++)
      await db.query("insert into auth.users values($1,$2,now())", [
        id(n),
        `fixture-${n}@example.test`,
      ]);
    await db.query(
      "insert into public.organizations(id,name) values($1,'Fixture A'),($2,'Fixture B')",
      [org, orgB],
    );
    for (let n = 10; n < 45; n++)
      await db.query(
        "insert into public.organization_members(organization_id,user_id,role) values($1,$2,$3)",
        [
          n === 11 ? orgB : org,
          id(n),
          n === 10 || n === 11
            ? "administrador"
            : n === 13
              ? "operacional"
              : "comercial",
        ],
      );
    await db.query(
      "insert into public.companies(id,organization_id,name) values($1,$2,'Fixture empresa A'),($3,$4,'Fixture empresa B')",
      [company, org, companyB, orgB],
    );

    const run = (
      actor,
      organization,
      action,
      payload = {},
      suppliedSecret = secret,
    ) =>
      db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          actor ?? "",
        ]);
        return (
          await tx.query(
            "select public.google_places_control($1,$2,$3,$4::jsonb) result",
            [organization, suppliedSecret, action, JSON.stringify(payload)],
          )
        ).rows[0].result;
      });
    const report = () => run(admin, org, "report");
    const reset = async () => {
      await db.exec(
        "delete from private.places_budget_events;delete from private.places_budget_cycles;delete from private.places_budget_organizations;update private.places_budget_account set hard_daily_cycles=10,hard_daily_search=10,hard_daily_details=10,hard_monthly_search=5000,hard_monthly_details=1000,enabled=true,daily_cycles=10,daily_search=10,daily_details=10,monthly_search=5000,monthly_details=1000,free_search=5000,free_details=1000,safety_approved_at=now(),external_complete=true,external_observed_at=clock_timestamp(),external_guard_search=0,external_guard_details=0,external_month=date_trunc('month',now() at time zone 'UTC')::date,external_search=0,external_details=0",
      );
    };
    const search = (
      actor = admin,
      organization = org,
      cid = company,
      request = randomUUID(),
    ) =>
      run(actor, organization, "reserve_search", {
        company_id: cid,
        request_id: request,
        query_hash: hash(request),
      });
    const finish = (actor, organization, r, ids = ["fixture_place"]) =>
      run(actor, organization, "finish", {
        request_id: r.request_id,
        outcome: "success",
        candidate_hashes: ids.map(placeHash),
      });
    const details = (
      actor,
      organization,
      r,
      cid = company,
      place = "fixture_place",
    ) =>
      run(actor, organization, "reserve_details", {
        request_id: randomUUID(),
        company_id: cid,
        cycle_id: r.cycle_id,
        place_hash: placeHash(place),
      });
    const cooldown = () =>
      db.exec(
        "update private.places_budget_events set created_at=created_at-interval '6 seconds'",
      );

    await t.test(
      "pós-migração: conta vazia bloqueia report e reservas sem inicialização automática",
      async () => {
        assert.equal(
          (
            await db.query(
              "select count(*) n from private.places_budget_account",
            )
          ).rows[0].n,
          0,
        );
        await assert.rejects(report(), (e) => e.code === "42501");
        await assert.rejects(search(), (e) => e.code === "42501");
        const client = {
          rpc: async (_name, args) => {
            try {
              return {
                data: await run(
                  admin,
                  args.p_org,
                  args.p_action,
                  args.p_payload,
                  args.p_secret,
                ),
                error: null,
              };
            } catch (error) {
              return {
                data: null,
                error: {
                  code: error.code,
                  message: "internal detail must not be exposed",
                },
              };
            }
          },
        };
        await assert.rejects(
          repository.sharedPlacesControl(client, org, secret).report(),
          (e) =>
            e.code === "FORBIDDEN" && !e.message.includes("internal detail"),
        );
        assert.equal(
          (
            await db.query(
              "select count(*) n from private.places_budget_account",
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (
            await db.query(
              "select count(*) n from private.places_budget_cycles",
            )
          ).rows[0].n,
          0,
        );
      },
    );
    await db.query("select private.bootstrap_places_budget($1,$2)", [
      org,
      hash(secret),
    ]);
    await t.test(
      "bootstrap desativado, RLS/ACL mínima e funções antigas intactas",
      async () => {
        assert.equal((await report()).enabled, false);
        assert.equal((await report()).limits.row_version, 0);
        await assert.rejects(search(), (e) => e.code === "55000");
        const tables = (
          await db.query(
            "select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relname like 'places_budget_%' and relkind='r'",
          )
        ).rows;
        assert.equal(tables.length, 4);
        assert.ok(tables.every((x) => x.relrowsecurity));
        assert.equal(
          (
            await db.query(
              "select has_table_privilege('fixture_default_grantee','private.places_budget_account','SELECT') ok",
            )
          ).rows[0].ok,
          false,
        );
        assert.equal(
          (
            await db.query(
              "select has_function_privilege('fixture_default_grantee','public.google_places_control(uuid,text,text,jsonb)','EXECUTE') ok",
            )
          ).rows[0].ok,
          false,
        );
        assert.equal(
          (
            await db.query(
              "select has_function_privilege('anon','public.google_places_control(uuid,text,text,jsonb)','EXECUTE') ok",
            )
          ).rows[0].ok,
          false,
        );
        assert.equal(
          (
            await db.query(
              "select has_table_privilege('authenticated','private.places_budget_account','SELECT') ok",
            )
          ).rows[0].ok,
          false,
        );
        assert.equal(
          (
            await db.query(
              "select has_table_privilege('authenticated','private.places_budget_cycles','INSERT') ok",
            )
          ).rows[0].ok,
          false,
        );
        await assert.rejects(
          run(
            admin,
            org,
            "report",
            {},
            "invalid-secret-0000000000000000000000",
          ),
          (e) => e.code === "42501",
        );
        await assert.rejects(
          run(null, org, "report"),
          (e) => e.code === "42501",
        );
        await assert.rejects(
          run(commercial, org, "report"),
          (e) => e.code === "42501",
        );
        await assert.rejects(
          run(operational, org, "reserve_search"),
          (e) => e.code === "42501",
        );
        await assert.rejects(
          run(otherAdmin, org, "report"),
          (e) => e.code === "42501",
        );
      },
    );
    await t.test(
      "reserva par antes da API e separa chamadas, sucessos e falhas",
      async () => {
        await reset();
        const r = await search();
        await finish(admin, org, r);
        await cooldown();
        const d = await details(admin, org, r);
        await run(admin, org, "finish", {
          request_id: d.request_id,
          outcome: "success",
        });
        const snapshot = await report();
        assert.equal(snapshot.organization.day_search, 1);
        assert.equal(snapshot.organization.day_details, 1);
        assert.equal(snapshot.organization.completed_cycles, 1);
        assert.equal(snapshot.organization.month_reserved_pairs, 1);
        await cooldown();
        await assert.rejects(details(admin, org, r), (e) => e.code === "23505");
        const failed = await search(commercial);
        await run(commercial, org, "finish", {
          request_id: failed.request_id,
          outcome: "failed",
        });
        assert.equal((await report()).organization.day_cycles, 2);
        assert.equal((await report()).organization.failed, 1);
      },
    );
    await t.test(
      "fila PGlite valida dez reservas globais (não prova concorrência MVCC), sem refund",
      async () => {
        await reset();
        const results = await Promise.allSettled(
          Array.from({ length: 12 }, (_, n) => search(id(20 + n))),
        );
        assert.equal(
          results.filter((x) => x.status === "fulfilled").length,
          10,
        );
        assert.ok(
          results
            .filter((x) => x.status === "rejected")
            .every((x) => x.reason.code === "54000"),
        );
        assert.equal((await report()).account.day_cycles, 10);
        await assert.rejects(
          search(otherAdmin, orgB, companyB),
          (e) => e.code === "54000",
        );
        const r = results[0].value;
        await run(id(20), org, "finish", {
          request_id: r.request_id,
          outcome: "failed",
        });
        await assert.rejects(search(id(40)), (e) => e.code === "54000");
      },
    );
    await t.test(
      "cada limite diário/mensal e franquia externa bloqueia preventivamente",
      async () => {
        for (const field of [
          "daily_cycles",
          "daily_search",
          "daily_details",
          "monthly_search",
          "monthly_details",
          "free_search",
          "free_details",
        ]) {
          await reset();
          await db.exec(
            `update private.places_budget_account set ${field}=1${field.startsWith("free_") ? `,hard_monthly_${field.slice(5)}=1,monthly_${field.slice(5)}=1` : ""}`,
          );
          await search();
          await assert.rejects(search(commercial), (e) => e.code === "54000");
        }
        for (const field of [
          "daily_cycles",
          "daily_search",
          "daily_details",
          "monthly_search",
          "monthly_details",
        ]) {
          await reset();
          await db.query(
            "insert into private.places_budget_organizations(organization_id) values($1)",
            [org],
          );
          await db.exec(
            `update private.places_budget_organizations set ${field}=0`,
          );
          await assert.rejects(search(), (e) => e.code === "54000");
        }
        await reset();
        await db.exec(
          "update private.places_budget_account set external_details=1000",
        );
        await assert.rejects(search(), (e) => e.code === "54000");
        await db.exec(
          "update private.places_budget_account set external_details=0,external_complete=false,external_month=null",
        );
        await assert.rejects(search(), (e) => e.code === "55000");
      },
    );
    await t.test(
      "idempotência, repetição, candidatos, expiração, tenant e desativação",
      async () => {
        await reset();
        const req = randomUUID(),
          r = await search(admin, org, company, req);
        await finish(admin, org, r);
        await cooldown();
        await assert.rejects(
          search(admin, org, company, req),
          (e) => e.code === "23505",
        );
        await assert.rejects(
          run(admin, org, "reserve_search", {
            company_id: company,
            request_id: randomUUID(),
            query_hash: hash(req),
          }),
          (e) => e.code === "23505",
        );
        await assert.rejects(
          details(admin, org, r, company, "arbitrario"),
          (e) => e.code === "22023",
        );
        await assert.rejects(
          details(otherAdmin, orgB, r, companyB),
          (e) => e.code === "22023",
        );
        await assert.rejects(
          details(commercial, org, r),
          (e) => e.code === "22023",
        );
        await db.exec(
          "update private.places_budget_cycles set created_at=created_at-interval '20 minutes',expires_at=expires_at-interval '20 minutes',period_day=((created_at-interval '20 minutes') at time zone 'UTC')::date",
        );
        await assert.rejects(details(admin, org, r), (e) => e.code === "22023");
        await db.query(
          "update public.organization_members set active=false where organization_id=$1 and user_id=$2",
          [org, commercial],
        );
        await assert.rejects(search(commercial), (e) => e.code === "42501");
        await db.query(
          "update public.organization_members set active=true where organization_id=$1 and user_id=$2",
          [org, commercial],
        );
        const rows = await db.transaction(async (tx) => {
          await tx.exec("set local role authenticated");
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
            otherAdmin,
          ]);
          return (await tx.query("select * from private.places_budget_cycles"))
            .rows;
        });
        assert.equal(rows.length, 0);
      },
    );
    await t.test(
      "configuração administrativa versionada não ativa API nem expõe segredo/tenants",
      async () => {
        await reset();
        const initial = await report();
        assert.ok(!JSON.stringify(initial).includes(hash(secret)));
        assert.ok(!JSON.stringify(initial).includes(secret));
        await run(admin, org, "configure", {
          scope: "organization",
          row_version: 0,
          limits: { daily_cycles: 2 },
        });
        await assert.rejects(
          run(admin, org, "configure", {
            scope: "organization",
            row_version: 0,
            limits: { daily_cycles: 3 },
          }),
          (e) => e.code === "40001",
        );
        assert.equal((await report()).limits.daily_cycles, 2);
        const account = (await report()).account_limits;
        await run(admin, org, "configure", {
          scope: "account",
          row_version: account.row_version,
          limits: { daily_search: 3 },
        });
        assert.equal((await report()).account_limits.daily_search, 3);
        await assert.rejects(
          run(otherAdmin, orgB, "configure", {
            scope: "account",
            row_version: 1,
            limits: { daily_cycles: 99 },
          }),
          (e) => e.code === "42501",
        );
        assert.equal((await run(otherAdmin, orgB, "report")).account, null);
        await assert.rejects(
          run(admin, org, "configure", {
            scope: "account",
            row_version: (await report()).account_limits.row_version,
            limits: { enabled: true },
          }),
          (e) => e.code === "22023",
        );
        await assert.rejects(
          run(commercial, org, "configure", {
            scope: "organization",
            row_version: 1,
            limits: { daily_cycles: 9 },
          }),
          (e) => e.code === "42501",
        );
        assert.equal(
          (
            await db.query(
              "select count(*) n from public.audit_events where action='places.limits.changed'",
            )
          ).rows[0].n,
          2,
        );
      },
    );
    await t.test(
      "adaptador usa RPC compartilhada, conta antes do provedor e mantém reserva com resposta perdida",
      async () => {
        await reset();
        let rpcCalls = 0,
          providerCalls = 0;
        const client = {
          rpc: async (name, args) => {
            rpcCalls++;
            assert.equal(name, "google_places_control");
            try {
              return {
                data: await run(
                  admin,
                  args.p_org,
                  args.p_action,
                  args.p_payload,
                  args.p_secret,
                ),
                error: null,
              };
            } catch (error) {
              return { data: null, error: { code: error.code } };
            }
          },
        };
        const control = repository.sharedPlacesControl(client, org, secret);
        const deps = {
          config: {
            apiKey: "fixture-not-real",
            enabled: true,
            costApproved: true,
            termsUrl: "https://example.test/terms",
            privacyUrl: "https://example.test/privacy",
            controlSecret: secret,
          },
          control,
          provider: {
            search: async () => {
              providerCalls++;
              assert.equal((await report()).organization.day_search, 1);
              throw new Error("upstream-private-error");
            },
            details: async () => {
              throw new Error("não chamar");
            },
          },
        };
        const context = {
          userId: admin,
          organizationId: org,
          role: "administrador",
          company: async () => ({
            id: company,
            organization_id: org,
            archived_at: null,
          }),
        };
        const result = await service.executePlacesQuery(
          context,
          {
            company_id: company,
            name: "Fixture empresa",
            location: "Brasília DF",
          },
          "search",
          deps,
        );
        assert.equal(result.success, false);
        assert.ok(!JSON.stringify(result).includes("upstream-private-error"));
        assert.equal(providerCalls, 1);
        assert.equal((await report()).organization.failed, 1);
        await assert.rejects(
          control.reserve(
            { userId: admin, organizationId: orgB, companyId: company },
            "search",
            "não autorizado",
          ),
        );
        assert.equal(rpcCalls, 2);
        const broken = repository.sharedPlacesControl(
          { rpc: async () => ({ data: null, error: { code: "42883" } }) },
          org,
          secret,
        );
        deps.control = broken;
        await service.executePlacesQuery(
          context,
          { company_id: company, name: "Fixture", location: "Cidade" },
          "search",
          deps,
        );
        assert.equal(providerCalls, 1);
      },
    );
    await t.test(
      "reserva/desfecho com resposta perdida mantêm orçamento sem repetir Google",
      async () => {
        for (const lostAction of ["reserve_search", "finish"]) {
          await reset();
          let googleCalls = 0;
          const client = {
            rpc: async (_name, args) => {
              const data = await run(
                admin,
                args.p_org,
                args.p_action,
                args.p_payload,
                args.p_secret,
              );
              return args.p_action === lostAction
                ? { data: null, error: { code: "NETWORK" } }
                : { data, error: null };
            },
          };
          const control = repository.sharedPlacesControl(client, org, secret);
          const context = {
            userId: admin,
            organizationId: org,
            role: "administrador",
            company: async () => ({
              id: company,
              organization_id: org,
              archived_at: null,
            }),
          };
          const result = await service.executePlacesQuery(
            context,
            { company_id: company, name: "Fixture", location: "Cidade" },
            "search",
            {
              config: {
                apiKey: "fixture-not-real",
                enabled: true,
                costApproved: true,
                termsUrl: "https://example.test/terms",
                privacyUrl: "https://example.test/privacy",
                controlSecret: secret,
              },
              control,
              provider: {
                search: async () => {
                  googleCalls++;
                  return [
                    {
                      placeId: "fixture_place",
                      name: null,
                      address: null,
                      attributions: [],
                    },
                  ];
                },
                details: async () => {
                  throw new Error("não chamar");
                },
              },
            },
          );
          assert.equal(result.success, false);
          assert.equal(googleCalls, lostAction === "finish" ? 1 : 0);
          assert.equal((await report()).organization.day_cycles, 1);
          assert.equal((await report()).organization.day_search, 1);
        }
      },
    );
    await t.test(
      "auditoria: tetos imutáveis à API, cobertura externa e expiração por configuração",
      async () => {
        await reset();
        for (const field of [
          "free_search",
          "hard_daily_cycles",
          "safety_approved_at",
          "external_search",
          "enabled",
        ]) {
          await assert.rejects(
            run(admin, org, "configure", {
              scope: "account",
              row_version: (await report()).account_limits.row_version,
              limits: { [field]: 999999 },
            }),
            (e) => e.code === "22023",
          );
        }
        await assert.rejects(
          run(admin, org, "configure", {
            scope: "organization",
            row_version: 0,
            limits: { daily_cycles: 11 },
          }),
          (e) => e.code === "22023",
        );
        const reconcile = async (changes = {}) =>
          run(admin, org, "reconcile", {
            row_version: (await report()).account_limits.row_version,
            mode: "outside_crm_only",
            external_month: (await report()).month,
            external_search: 50,
            external_details: 20,
            external_observed_at: new Date().toISOString(),
            external_complete: true,
            ...changes,
          });
        await assert.rejects(
          reconcile({ mode: "google_total" }),
          (e) => e.code === "22023",
        );
        await reconcile();
        await assert.rejects(
          reconcile({ external_search: 49 }),
          (e) => e.code === "22023",
        );
        const r = await search();
        await finish(admin, org, r);
        await cooldown();
        await run(admin, org, "configure", {
          scope: "account",
          row_version: (await report()).account_limits.row_version,
          limits: { daily_cycles: 1 },
        });
        await assert.rejects(details(admin, org, r), (e) => e.code === "40001");
        await assert.rejects(search(commercial), (e) => e.code === "54000");
        for (const invalid of [
          "external_complete=false",
          "external_observed_at=now()-interval '2 hours'",
          "safety_approved_at=null",
        ]) {
          await reset();
          await db.exec("update private.places_budget_account set " + invalid);
          await assert.rejects(search(), (e) => e.code === "55000");
        }
        await reset();
        await db.exec(
          "update private.places_budget_account set monthly_details=121,external_details=20,external_guard_details=100",
        );
        await search();
        await assert.rejects(search(commercial), (e) => e.code === "54000");
        // Unequal actual Search/Details counts do not cause TOTAL-based subtraction.
        assert.equal((await report()).account.month_reserved_pairs, 1);
      },
    );
    await t.test(
      "preflight e postflight são leituras válidas sem dados/segredo de conta",
      async () => {
        for (const [path, key] of [
          [
            "09_places_consumption_preflight_readonly.sql",
            "places_consumption_preflight",
          ],
          [
            "10_places_consumption_postflight_readonly.sql",
            "places_consumption_postflight",
          ],
        ]) {
          const sql = await readFile(
            new URL(`../supabase/review/${path}`, import.meta.url),
            "utf8",
          );
          const rows = await db.exec(sql);
          const data = rows.flatMap((r) => r.rows ?? []).find((r) => r[key])?.[
            key
          ];
          assert.ok(data);
          assert.ok(!JSON.stringify(data).includes(secret));
          if (key.includes("postflight")) {
            assert.equal(data.tables.length, 4);
            assert.equal(data.functions.length, 3);
            assert.equal(data.policies.length, 3);
          }
        }
      },
    );
  } finally {
    await db.close();
  }
});

aliases.react = import.meta.resolve("react");
aliases["next/navigation"] =
  `data:text/javascript;base64,${Buffer.from("export const useRouter=()=>({refresh(){}});").toString("base64")}`;
const native = (tag) =>
  `data:text/javascript;base64,${Buffer.from(`import{createElement}from ${JSON.stringify(aliases.react)};export function GlassPanel({variant,...props}){return createElement(${JSON.stringify(tag)},props)};export const GlassButton=GlassPanel;export const GlassInput=GlassPanel;`).toString("base64")}`;
aliases["@/components/ui/glass-surface"] = native("section");
aliases["@/components/ui/glass-button"] = native("button");
aliases["@/components/ui/glass-input"] = native("input");
aliases["./consumption-actions"] =
  `data:text/javascript;base64,${Buffer.from('export async function reconcilePlacesConsumption(){throw new Error("não chamar ao renderizar")};export async function updatePlacesLimits(){throw new Error("não deve gravar ao renderizar")};').toString("base64")}`;
const { ConsumptionPanel } = (await load("consumption-panel.tsx")).module;
const stats = {
  day_cycles: 8,
  month_reserved_pairs: 100,
  day_search: 8,
  day_details: 5,
  month_search: 100,
  month_details: 60,
  last_query: "2026-11-15T12:00:00Z",
};
const limits = {
  daily_cycles: 10,
  daily_search: 10,
  daily_details: 10,
  monthly_search: 5000,
  monthly_details: 1000,
  row_version: 1,
};
const reportFixture = {
  day: "2026-11-15",
  month: "2026-11-01",
  enabled: false,
  external_fresh: true,
  safety_approved: true,
  owner_admin: true,
  organization: { ...stats, completed_cycles: 5, pending: 1, failed: 1 },
  limits,
  account: stats,
  account_limits: {
    ...limits,
    hard_daily_cycles: 10,
    hard_daily_search: 10,
    hard_daily_details: 10,
    hard_monthly_search: 5000,
    hard_monthly_details: 1000,
    safety_approved_at: "2026-11-15T10:00:00Z",
    external_mode: "outside_crm_only",
    external_complete: true,
    external_observed_at: "2026-11-15T12:00:00Z",
    external_reconciled_at: "2026-11-15T12:00:00Z",
    external_max_age_seconds: 3600,
    external_guard_search: 100,
    external_guard_details: 100,
    free_search: 5000,
    free_details: 1000,
    external_month: "2026-11-01",
    external_search: 0,
    external_details: 50,
  },
};
test("Painel de consumo: métricas por SKU, estimativa, UTC, configuração e alertas sem chamadas", () => {
  const html = renderToStaticMarkup(
    createElement(ConsumptionPanel, { report: reportFixture }),
  );
  const doc = new JSDOM(html).window.document;
  assert.match(doc.body.textContent, /Text Search Pro hoje/);
  assert.match(doc.body.textContent, /Place Details Enterprise no mês/);
  assert.match(doc.body.textContent, /80%/);
  assert.match(doc.body.textContent, /250 \/ 1000/);
  assert.equal(doc.querySelectorAll("progress").length, 2);
  assert.equal(doc.querySelectorAll("form").length, 3);
  assert.match(doc.body.textContent, /UTC/);
  assert.match(doc.body.textContent, /não ativa/);
  const full = renderToStaticMarkup(
    createElement(ConsumptionPanel, {
      report: {
        ...reportFixture,
        organization: { ...reportFixture.organization, day_cycles: 10 },
      },
    }),
  );
  assert.match(full, /Limite atingido/);
});
test("Painel de consumo: outra organização não recebe métricas da conta nem sua configuração", () => {
  const html = renderToStaticMarkup(
    createElement(ConsumptionPanel, {
      report: {
        ...reportFixture,
        owner_admin: false,
        account: null,
        account_limits: null,
      },
    }),
  );
  const doc = new JSDOM(html).window.document;
  assert.equal(doc.querySelectorAll("form").length, 1);
  assert.equal(doc.querySelectorAll("progress").length, 0);
  assert.match(doc.body.textContent, /restrita ao administrador/);
  assert.ok(!doc.querySelector('[name="external_search"]'));
});

test("Painel: tetos somente leitura e reconciliação explicitamente externa, sem confirmação automática", () => {
  const doc = new JSDOM(
    renderToStaticMarkup(
      createElement(ConsumptionPanel, { report: reportFixture }),
    ),
  ).window.document;
  assert.equal(doc.querySelector('[name="free_search"]'), null);
  assert.equal(doc.querySelector('[name="hard_daily_cycles"]'), null);
  assert.equal(doc.querySelector('[name="external_observed_at"]').value, "");
  assert.equal(doc.querySelector('[name="external_complete"]').checked, false);
  assert.match(doc.body.textContent, /Não informe o TOTAL/);
});
test("Zod: configuração não aceita tetos, reconciliação exige modo externo e cobertura explícita", () => {
  const { usageConfigurationSchema, reconciliationSchema } =
    usageSchemas.module;
  assert.equal(
    usageConfigurationSchema.safeParse({
      scope: "account",
      row_version: 1,
      limits: { ...limits, free_search: 99999 },
    }).success,
    false,
  );
  assert.equal(
    reconciliationSchema.safeParse({
      row_version: 1,
      mode: "google_total",
      external_month: "2026-11-01",
      external_search: 0,
      external_details: 0,
      external_observed_at: null,
      external_complete: true,
    }).success,
    false,
  );
  assert.equal(
    reconciliationSchema.safeParse({
      row_version: 1,
      mode: "outside_crm_only",
      external_month: "2026-11-01",
      external_search: 0,
      external_details: 0,
      external_observed_at: null,
      external_complete: true,
    }).success,
    false,
  );
});
