import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";

const fixture = {};
globalThis.__placesPostmigrationFixture = fixture;
const data = (source) =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const aliases = {
  zod: import.meta.resolve("zod"),
  "react/jsx-runtime": import.meta.resolve("react/jsx-runtime"),
};
async function load(path) {
  let source = (
    await readFile(new URL(`../${path}`, import.meta.url), "utf8")
  ).replace('import "server-only";', "");
  for (const [key, value] of Object.entries(aliases))
    source = source.replaceAll(JSON.stringify(key), JSON.stringify(value));
  const output = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    })
    .outputText.replaceAll(
      '"react/jsx-runtime"',
      JSON.stringify(aliases["react/jsx-runtime"]),
    );
  const url = data(output);
  return { url, module: await import(url) };
}
const schemas = await load("src/features/google-places/schemas.ts");
aliases["./schemas"] = schemas.url;
aliases["@/features/google-places/schemas"] = schemas.url;
const consumptionSchemas = await load(
  "src/features/google-places/consumption-schemas.ts",
);
aliases["./consumption-schemas"] = consumptionSchemas.url;
const repository = await load(
  "src/features/google-places/consumption-repository.ts",
);
aliases["@/features/google-places/consumption-repository"] = repository.url;
aliases["@/features/auth/access"] = data(
  `export async function requireMembership(module){const f=globalThis.__placesPostmigrationFixture;f.modules.push(module);if(f.authError)throw f.authError;return f.access}`,
);
aliases["@/features/google-places/config"] = data(
  `export function placesConfig(){return globalThis.__placesPostmigrationFixture.config}`,
);
aliases["@/features/google-places/consumption-panel"] = data(
  `export function ConsumptionPanel(){throw new Error("Não renderizar painel sem relatório")}`,
);
aliases["@/features/leads/components"] = data(
  `import{createElement}from ${JSON.stringify(import.meta.resolve("react"))};export function LeadsHeading({title,description}){return createElement("header",null,createElement("h1",null,title),createElement("p",null,description))}`,
);
aliases["next/link"] = data(
  `import{createElement}from ${JSON.stringify(import.meta.resolve("react"))};export default function Link(props){return createElement("a",props)}`,
);
const Page = (await load("src/app/(crm)/configuracoes/google-places/page.tsx"))
  .module.default;
const secret = "synthetic-postmigration-server-only-0123456789";
function reset() {
  fixture.modules = [];
  fixture.calls = [];
  fixture.authError = null;
  fixture.config = {
    controlSecret: "",
    enabled: false,
    costApproved: false,
    apiKey: "",
  };
  fixture.access = {
    organizationId: "00000000-0000-4000-8000-000000000001",
    supabase: {
      rpc: async (name, args) => {
        fixture.calls.push({ name, args });
        return {
          data: null,
          error: {
            code: "42501",
            message: secret,
            details: "database internal detail",
          },
        };
      },
    },
  };
}
async function document() {
  return new JSDOM(renderToStaticMarkup(await Page())).window.document;
}

test("Pós-migração: sem segredo mostra Configuração pendente e não chama RPC", async () => {
  reset();
  const doc = await document();
  assert.match(doc.body.textContent, /Configuração pendente/);
  assert.match(doc.body.textContent, /Nenhuma consulta Google/);
  assert.equal(fixture.calls.length, 0);
  assert.equal(doc.querySelectorAll("form").length, 0);
  assert.deepEqual(fixture.modules, ["configuracoes"]);
  assert.ok(!doc.body.textContent.includes("revise a migração proposta"));
});
test("Pós-migração: conta vazia/42501 mostra pendência, sem revelar segredo ou inicializar", async () => {
  reset();
  fixture.config.controlSecret = secret;
  const doc = await document();
  assert.match(doc.body.textContent, /Configuração pendente/);
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].name, "google_places_control");
  assert.equal(fixture.calls[0].args.p_action, "report");
  assert.equal(fixture.calls[0].args.p_org, fixture.access.organizationId);
  assert.ok(!doc.documentElement.outerHTML.includes(secret));
  assert.ok(!doc.body.textContent.includes("database internal"));
  assert.equal(doc.querySelectorAll("form").length, 0);
});
test("Pós-migração: exceção de transporte gera estado indisponível e mensagem segura", async () => {
  reset();
  fixture.config.controlSecret = secret;
  fixture.access.supabase.rpc = async () => {
    throw Error(secret);
  };
  const doc = await document();
  assert.match(doc.body.textContent, /Consumo indisponível/);
  assert.ok(!doc.body.textContent.includes(secret));
  assert.match(doc.body.textContent, /Não foi possível ler/);
});
test("Pós-migração: barreira de autenticação é preservada antes de ler o controle", async () => {
  reset();
  const redirect = new Error("fixture auth redirect");
  fixture.authError = redirect;
  await assert.rejects(Page(), (error) => error === redirect);
  assert.equal(fixture.calls.length, 0);
});
test("Pós-migração: flags ausentes continuam falsas e configuração pública não divulga segredo", async () => {
  const config = (await load("src/features/google-places/config.ts")).module;
  const keys = [
    "GOOGLE_PLACES_API_KEY",
    "GOOGLE_PLACES_CONTROL_SECRET",
    "GOOGLE_PLACES_ENABLED",
    "GOOGLE_PLACES_COST_APPROVED",
    "GOOGLE_PLACES_TERMS_URL",
    "GOOGLE_PLACES_PRIVACY_URL",
  ];
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    assert.equal(config.placesConfig().enabled, false);
    assert.equal(config.placesConfig().costApproved, false);
    process.env.GOOGLE_PLACES_CONTROL_SECRET = secret;
    const publicState = config.publicPlacesAvailability();
    assert.equal(publicState.enabled, false);
    assert.ok(!JSON.stringify(publicState).includes(secret));
    assert.ok(!("controlSecret" in publicState));
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
