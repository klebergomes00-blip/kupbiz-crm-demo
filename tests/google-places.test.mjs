import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { JSDOM } from "jsdom";
import { createElement, act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const base = new URL("../src/features/google-places/", import.meta.url);
const url = (code) =>
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const modules = {
  zod: import.meta.resolve("zod"),
  react: import.meta.resolve("react"),
  "react/jsx-runtime": import.meta.resolve("react/jsx-runtime"),
  "lucide-react": import.meta.resolve("lucide-react"),
};
async function load(file, extra = {}) {
  let source = (await readFile(new URL(file, base), "utf8")).replace(
    'import "server-only";',
    "",
  );
  for (const [name, value] of Object.entries({ ...modules, ...extra }))
    source = source.replaceAll(JSON.stringify(name), JSON.stringify(value));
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
      JSON.stringify(modules["react/jsx-runtime"]),
    );
  const path = url(code);
  return { module: await import(path), url: path };
}
const schema = await load("schemas.ts");
modules["./schemas"] = schema.url;
modules["../../src/features/google-places/schemas"] = schema.url;
const configModule = await load("config.ts");
modules["./config"] = configModule.url;
const guardModule = await load(
  "../../../tests/helpers/google-places-memory-guards.ts",
);
const providerModule = await load("provider.ts");
modules["./provider"] = providerModule.url;
const { executePlacesQuery } = (await load("service.ts")).module;
const { createPlacesGuards } = guardModule.module;
const { googlePlacesProvider, SEARCH_MASK, DETAILS_MASK } =
  providerModule.module;
const { assertPlacesEnabled, publicPlacesAvailability } = configModule.module;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const key = "unit-secret-never-real";
const config = {
  apiKey: key,
  enabled: true,
  costApproved: true,
  controlSecret: "unit-control-secret-not-real-32-characters",
  termsUrl: "https://crm.example.test/termos",
  privacyUrl: "https://crm.example.test/privacidade",
};
const candidates = [1, 2].map((n) => ({
  id: `fixture_place_${n}`,
  displayName: { text: `Empresa sintética · unidade ${n}` },
  formattedAddress: `Rua de teste, ${n}`,
  attributions: [
    { provider: "Fonte sintética", providerUri: "https://example.test/fonte" },
  ],
}));
const searchInput = {
  company_id: id(1),
  name: "Empresa sintética",
  location: "Brasília, DF",
};
function setup(overrides = {}) {
  let time = Date.parse("2026-11-15T15:00:00Z");
  const requests = [];
  const companyReads = [];
  const context = {
    userId: id(2),
    organizationId: id(3),
    role: "administrador",
    company: async (value) => {
      companyReads.push(value);
      return { id: value, organization_id: id(3), archived_at: null };
    },
    ...overrides.context,
  };
  const request = async (address, options) => {
    requests.push({ address, options });
    return new Response(
      JSON.stringify(
        options.method === "POST"
          ? { places: candidates }
          : {
              ...candidates[1],
              primaryTypeDisplayName: { text: "Serviço de teste" },
              nationalPhoneNumber: "telefone sintético",
              websiteUri: "https://example.test",
              rating: 4.5,
              userRatingCount: 0,
              regularOpeningHours: {
                weekdayDescriptions: ["Segunda-feira: 09:00–18:00"],
              },
              googleMapsUri: "https://maps.google.com/?cid=fixture",
              businessStatus: "OPERATIONAL",
              reviews: [{ text: "Não transportar" }],
              photos: [{ name: "Não transportar" }],
            },
      ),
      { status: 200 },
    );
  };
  const guards = createPlacesGuards(() => time);
  const mockReservations = new Map(),
    mockTokens = new Map();
  const control = {
    async reserve(identity, operation, value, selection) {
      if (selection)
        guards.confirm(
          identity,
          mockTokens.get(selection.token) ?? selection.token,
          selection.id,
        );
      const release = guards.reserve(identity, operation, value);
      const request_id = randomUUID(),
        cycle_id = selection?.token ?? request_id;
      mockReservations.set(request_id, {
        identity,
        operation,
        release,
        cycle_id,
      });
      return { request_id, cycle_id };
    },
    async finish(reservation, outcome, ids) {
      const row = mockReservations.get(reservation.request_id);
      if (outcome === "success" && row.operation === "search")
        mockTokens.set(row.cycle_id, guards.issue(row.identity, ids));
      row.release();
    },
  };
  const deps = {
    config: { ...config, ...overrides.config },
    guards,
    control,
    provider: googlePlacesProvider(
      { ...config, ...overrides.config },
      overrides.request ?? request,
    ),
    now: () => time,
  };
  return {
    context,
    deps,
    requests,
    companyReads,
    advance: (milliseconds) => {
      time += milliseconds;
    },
    search: (raw = searchInput) =>
      executePlacesQuery(context, raw, "search", deps),
    details: (raw) => executePlacesQuery(context, raw, "details", deps),
  };
}

test("Places: busca usa endpoint New, máscara Pro explícita e até cinco candidatos sem consultar detalhes", async () => {
  const s = setup();
  const result = await s.search();
  assert.equal(result.success, true);
  assert.equal(result.data.candidates.length, 2);
  assert.equal(result.data.candidates[1].name, candidates[1].displayName.text);
  assert.equal(s.requests.length, 1);
  const request = s.requests[0];
  assert.equal(
    request.address,
    "https://places.googleapis.com/v1/places:searchText",
  );
  assert.equal(request.options.headers["X-Goog-FieldMask"], SEARCH_MASK);
  assert.deepEqual(JSON.parse(request.options.body), {
    textQuery: "Empresa sintética, Brasília, DF",
    pageSize: 5,
    languageCode: "pt-BR",
    regionCode: "BR",
  });
  assert.equal(request.options.cache, "no-store");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers["X-Goog-Api-Key"], key);
  assert.ok(!request.address.includes(key));
  assert.ok(!JSON.stringify(result).includes(key));
  assert.ok(!SEARCH_MASK.includes("*"));
  assert.ok(!SEARCH_MASK.includes("rating"));
  const many = setup({
    request: async () =>
      new Response(
        JSON.stringify({
          places: [
            ...Array.from({ length: 8 }, (_, n) => ({ id: `fixture_${n}` })),
            { id: "fixture_0" },
          ],
        }),
      ),
  });
  assert.equal((await many.search()).data.candidates.length, 5);
});
test("Places: resultado vazio e campos ausentes permanecem inconclusivos", async () => {
  for (const reply of [{}, { places: [{ id: "fixture_minimal" }] }]) {
    const s = setup({
      request: async () => new Response(JSON.stringify(reply)),
    });
    const result = await s.search();
    assert.equal(result.success, true);
    assert.equal(result.data.candidates.length, reply.places?.length ?? 0);
    if (reply.places) {
      assert.equal(result.data.candidates[0].name, null);
      assert.equal(result.data.candidates[0].address, null);
    }
  }
});
test("Places: confirmação explícita, candidato da busca e vínculo usuário/empresa/tenant são obrigatórios", async () => {
  const s = setup();
  const search = await s.search();
  s.advance(6000);
  const input = {
    company_id: id(1),
    place_id: "fixture_place_2",
    selection_token: search.data.selectionToken,
    confirmed: true,
  };
  for (const patch of [
    { confirmed: false },
    { selection_token: id(90) },
    { place_id: "outro_local" },
    { company_id: id(9) },
  ]) {
    const result = await s.details({ ...input, ...patch });
    assert.equal(result.success, false);
  }
  const secondTenant = {
    ...s.context,
    organizationId: id(9),
    company: async () => ({
      id: id(1),
      organization_id: id(9),
      archived_at: null,
    }),
  };
  assert.equal(
    (await executePlacesQuery(secondTenant, input, "details", s.deps)).code,
    "CONFIRMATION_REQUIRED",
  );
  assert.equal(
    (
      await executePlacesQuery(
        { ...s.context, userId: id(9) },
        input,
        "details",
        s.deps,
      )
    ).code,
    "CONFIRMATION_REQUIRED",
  );
  assert.equal(s.requests.length, 1);
  const result = await s.details(input);
  assert.equal(result.success, true);
  assert.equal(result.data.place.placeId, "fixture_place_2");
  assert.equal(result.data.place.ratingCount, 0);
  assert.equal(s.requests.length, 2);
  assert.equal(s.requests[1].options.headers["X-Goog-FieldMask"], DETAILS_MASK);
  assert.ok(
    s.requests[1].address.startsWith(
      "https://places.googleapis.com/v1/places/fixture_place_2?",
    ),
  );
  assert.ok(!DETAILS_MASK.includes("reviews"));
  assert.ok(!JSON.stringify(result).includes("Não transportar"));
  assert.equal(result.data.place.hours.length, 1);
});
test("Places: detalhes incompletos não inventam informações, nem aceitam identificador divergente", async () => {
  const identity = { userId: id(2), organizationId: id(3), companyId: id(1) };
  for (const providerId of ["fixture_minimal", "outro_local"]) {
    const s = setup({
      request: async () =>
        new Response(
          JSON.stringify({
            id: providerId,
            websiteUri: "javascript:alert(1)",
            googleMapsUri: "https://secret@example.test",
            attributions: [
              { provider: "Fonte", providerUri: "data:text/html,teste" },
            ],
          }),
        ),
    });
    const result = await s.details({
      company_id: id(1),
      place_id: "fixture_minimal",
      selection_token: s.deps.guards.issue(identity, ["fixture_minimal"]),
      confirmed: true,
    });
    if (providerId !== "fixture_minimal") {
      assert.equal(result.code, "UNAVAILABLE");
      continue;
    }
    assert.equal(result.success, true);
    assert.equal(result.data.place.rating, null);
    assert.deepEqual(result.data.place.hours, []);
    assert.equal(result.data.place.website, null);
    assert.equal(result.data.place.mapsUrl, null);
    assert.equal(result.data.place.attributions[0].uri, null);
  }
});
test("Places: desativação, ausência de chave, custo não aprovado, termos ausentes e produção não validada impedem fetch", async () => {
  for (const change of [
    { apiKey: "" },
    { enabled: false },
    { costApproved: false },
    { termsUrl: "" },
    { privacyUrl: "http://example.test" },
    { controlSecret: "" },
  ]) {
    const s = setup({ config: change });
    const result = await s.search();
    assert.equal(result.success, false);
    assert.equal(s.requests.length, 0);
    await assert.rejects(() =>
      googlePlacesProvider({ ...config, ...change }, async () => {
        throw new Error("não deve chamar fetch");
      }).search("Empresa", "Cidade"),
    );
  }
  assert.doesNotThrow(() => assertPlacesEnabled(config));
  assert.ok(!JSON.stringify(publicPlacesAvailability()).includes("apiKey"));
});
test("Places: sessão, perfil, empresa arquivada e organização são verificados antes da rede", async () => {
  for (const change of [
    { userId: "" },
    { role: "operacional" },
    { role: "forjado" },
    { company: async () => null },
    {
      company: async () => ({
        id: id(1),
        organization_id: id(9),
        archived_at: null,
      }),
    },
    {
      company: async () => ({
        id: id(1),
        organization_id: id(3),
        archived_at: "2026-11-15",
      }),
    },
  ]) {
    const s = setup({ context: change });
    assert.equal((await s.search()).success, false);
    assert.equal(s.requests.length, 0);
  }
  const s = setup();
  assert.equal(
    (await s.search({ ...searchInput, organization_id: id(9) })).code,
    "VALIDATION",
  );
  assert.equal(s.companyReads.length, 0);
});
test("Places: 401, 403, 429, 5xx, JSON inválido e erro de rede não vazam chave nem repetem chamadas", async () => {
  for (const [status, code] of [
    [401, "AUTHENTICATION"],
    [403, "BILLING_OR_PERMISSION"],
    [429, "QUOTA"],
    [500, "UNAVAILABLE"],
    [503, "UNAVAILABLE"],
    [404, "NOT_FOUND"],
  ]) {
    let calls = 0,
      bodyRead = false;
    const s = setup({
      request: async () => {
        calls++;
        return {
          status,
          ok: false,
          json: async () => {
            bodyRead = true;
            return { error: key };
          },
        };
      },
    });
    const result = await s.search();
    assert.equal(result.code, code);
    assert.equal(calls, 1);
    assert.equal(bodyRead, false);
    assert.ok(!JSON.stringify(result).includes(key));
  }
  for (const request of [
    async () => {
      throw new Error(key);
    },
    async () => new Response("{json inválido"),
    async () => new Response(JSON.stringify({ places: [{ id: 3 }] })),
  ]) {
    const result = await setup({ request }).search();
    assert.equal(result.code, "UNAVAILABLE");
    assert.ok(!JSON.stringify(result).includes(key));
  }
});
test("Fixture de transporte: simula limites, concorrência e expiração sem banco remoto", () => {
  let time = 1000;
  const guards = createPlacesGuards(() => time);
  const identity = { userId: id(2), organizationId: id(3), companyId: id(1) };
  const release = guards.reserve(identity, "search", "Empresa, Cidade");
  assert.throws(
    () => guards.reserve(identity, "search", "Outra empresa"),
    (e) => e.code === "DUPLICATE",
  );
  release();
  time += 6000;
  assert.throws(
    () => guards.reserve(identity, "search", "  EMPRESA,  CIDADE  "),
    (e) => e.code === "DUPLICATE",
  );
  for (let n = 1; n < 20; n++) {
    guards.reserve(
      { ...identity, organizationId: id(9) },
      "search",
      `consulta ${n}`,
    )();
    time += 6000;
  }
  assert.throws(
    () => guards.reserve(identity, "details", "novo_local"),
    (e) => e.code === "RATE_LIMIT",
  );
  const token = guards.issue(identity, ["place_local"]);
  time += 600001;
  assert.throws(
    () => guards.confirm(identity, token, "place_local"),
    (e) => e.code === "CONFIRMATION_REQUIRED",
  );
  time += 3600001;
  guards.reserve(identity, "search", "nova janela")();
  const global = createPlacesGuards(() => time);
  for (let n = 0; n < 100; n++)
    global.reserve({ ...identity, userId: id(n + 50) }, "search", "consulta")();
  assert.throws(
    () =>
      global.reserve({ ...identity, userId: id(999) }, "search", "consulta"),
    (e) => e.code === "RATE_LIMIT",
  );
});
test("Fixture de transporte: simula repetição entre buscas alternadas", () => {
  let time = 1000;
  const guards = createPlacesGuards(() => time);
  const identity = { userId: id(2), organizationId: id(3), companyId: id(1) };
  guards.reserve(identity, "search", "Empresa A")();
  time += 6000;
  guards.reserve(identity, "search", "Empresa B")();
  time += 6000;
  assert.throws(
    () => guards.reserve(identity, "search", "Empresa A"),
    (e) => e.code === "DUPLICATE",
  );
  time += 60000;
  guards.reserve(identity, "search", "Empresa A")();
});
test("Places: erros também consomem orçamento e consultas equivalentes não são repetidas", async () => {
  let calls = 0;
  const s = setup({
    request: async () => {
      calls++;
      throw new Error("rede");
    },
  });
  assert.equal((await s.search()).code, "UNAVAILABLE");
  assert.equal((await s.search()).code, "DUPLICATE");
  assert.equal(calls, 1);
});
test("Places: fronteiras server-only, autorização SSR e ausência de persistência de conteúdo restrito", async () => {
  for (const file of [
    "provider.ts",
    "config.ts",
    "service.ts",
    "consumption-repository.ts",
  ])
    assert.ok(
      (await readFile(new URL(file, base), "utf8")).includes(
        'import "server-only";',
      ),
    );
  const action = await readFile(new URL("actions.ts", base), "utf8");
  assert.match(action, /requireMembership\("leads"\)/);
  assert.match(
    action,
    /leadRepository\(\s*access.supabase,\s*access.organizationId,?\s*\).company/,
  );
  const panel = await readFile(new URL("panel.tsx", base), "utf8");
  assert.ok(!panel.includes("GOOGLE_PLACES_API_KEY"));
  assert.ok(!/localStorage|sessionStorage|indexedDB|fetch\(/.test(panel));
  for (const file of ["service.ts", "provider.ts", "actions.ts"])
    assert.ok(
      !/\.insert\(|\.upsert\(|\.rpc\(|mutate_digital_diagnostic|service_role|console\./.test(
        await readFile(new URL(file, base), "utf8"),
      ),
    );
  const example = await readFile(
    new URL("../.env.example", import.meta.url),
    "utf8",
  );
  assert.ok(!/NEXT_PUBLIC_GOOGLE/.test(example));
});

const native = (tag) =>
  url(
    `import{createElement}from ${JSON.stringify(modules.react)};export default function Component({variant,unoptimized,...props}){return createElement(${JSON.stringify(tag)},props)};export const GlassButton=Component;export const GlassInput=Component;export const GlassPanel=Component;`,
  );
const panel = (
  await load("panel.tsx", {
    "next/image": native("img"),
    "@/components/ui/glass-surface": native("section"),
    "@/components/ui/glass-button": native("button"),
    "@/components/ui/glass-input": native("input"),
    "./actions": url(
      "export async function searchGooglePlaces(input){globalThis.__placesUI.search.push(input);return globalThis.__placesUI.searchResult}export async function getGooglePlaceDetails(input){globalThis.__placesUI.details.push(input);return globalThis.__placesUI.detailsResult}",
    ),
  })
).module.GooglePlacesPanel;
const panelProps = {
  company: {
    id: id(1),
    name: "Empresa sintética",
    city: "Brasília",
    state: "DF",
    archived: false,
  },
  availability: {
    enabled: true,
    message: "Consulta de teste",
    termsUrl: null,
    privacyUrl: null,
  },
};
test("Places UI: chave ausente e integração desativada mantêm os controles bloqueados", () => {
  for (const changed of [{ apiKey: "" }, { enabled: false }]) {
    let message;
    try {
      assertPlacesEnabled({ ...config, ...changed });
    } catch (error) {
      message = error.message;
    }
    assert.ok(message);
    const html = renderToStaticMarkup(
      createElement(panel, {
        ...panelProps,
        availability: {
          ...panelProps.availability,
          enabled: false,
          message,
        },
      }),
    );
    const doc = new JSDOM(html).window.document;
    assert.ok(doc.querySelector("fieldset").disabled);
    assert.ok(doc.body.textContent.includes(message));
    assert.ok(!doc.querySelector(".gp-results"));
  }
});
test("Places UI: carregamento não consulta; seleção humana precede detalhes; atualização é explícita", async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://localhost/leads/empresa",
    pretendToBeVisual: true,
  });
  const names = [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "HTMLTextAreaElement",
    "Event",
    "MouseEvent",
    "SubmitEvent",
    "FormData",
    "IS_REACT_ACT_ENVIRONMENT",
  ];
  const saved = names.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]);
  for (const name of names)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: name === "IS_REACT_ACT_ENVIRONMENT" ? true : dom.window[name],
    });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  globalThis.__placesUI = {
    search: [],
    details: [],
    searchResult: {
      success: true,
      data: {
        candidates: candidates.map((c) => ({
          placeId: c.id,
          name: c.displayName.text,
          address: c.formattedAddress,
          attributions: [],
        })),
        selectionToken: id(77),
        queriedAt: "2026-11-15T15:00:00Z",
      },
    },
    detailsResult: {
      success: true,
      data: {
        place: {
          placeId: "fixture_place_2",
          name: "Unidade sintética 2",
          address: null,
          category: null,
          phone: null,
          website: null,
          hours: [],
          rating: null,
          ratingCount: 0,
          mapsUrl: null,
          businessStatus: null,
          attributions: [],
        },
        queriedAt: "2026-11-15T15:01:00Z",
      },
    },
  };
  const button = (text) =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent.includes(text),
    );
  const click = async (element) =>
    act(async () => {
      element.click();
    });
  try {
    await act(async () => root.render(createElement(panel, panelProps)));
    assert.equal(globalThis.__placesUI.search.length, 0);
    assert.equal(globalThis.__placesUI.details.length, 0);
    const searchResponse = globalThis.__placesUI.searchResult;
    let releaseSearch;
    const delayedSearch = new Promise((resolve) => {
      releaseSearch = resolve;
    });
    globalThis.__placesUI.searchResult = delayedSearch;
    await act(async () => {
      button("Buscar no Google").click();
      button("Buscar no Google").click();
    });
    assert.equal(globalThis.__placesUI.search.length, 1);
    assert.ok(button("Consultando…"));
    assert.equal(document.querySelector("fieldset").disabled, true);
    assert.equal(document.querySelector(".gp-results"), null);
    await act(async () => {
      releaseSearch(searchResponse);
      await delayedSearch;
    });
    globalThis.__placesUI.searchResult = searchResponse;
    assert.ok(button("Buscar no Google"));
    assert.equal(document.querySelector("fieldset").disabled, false);
    assert.equal(
      document.querySelectorAll('input[type="radio"]:checked').length,
      0,
    );
    assert.equal(button("Confirmar empresa").disabled, true);
    assert.equal(globalThis.__placesUI.details.length, 0);
    await click(document.querySelectorAll('input[type="radio"]')[1]);
    assert.equal(globalThis.__placesUI.details.length, 0);
    await click(button("Confirmar empresa"));
    assert.deepEqual(globalThis.__placesUI.details[0], {
      company_id: id(1),
      place_id: "fixture_place_2",
      selection_token: id(77),
      confirmed: true,
    });
    assert.match(document.body.textContent, /Não informado pelo Google/);
    assert.ok(document.querySelector('img[alt="Google Maps"]'));
    await click(button("Atualizar consulta"));
    assert.equal(globalThis.__placesUI.details.length, 1);
    assert.equal(globalThis.__placesUI.search.length, 2);
    assert.equal(
      document.querySelectorAll('input[type="radio"]:checked').length,
      0,
    );
    globalThis.__placesUI.searchResult = {
      success: true,
      data: {
        candidates: [],
        selectionToken: id(78),
        queriedAt: "2026-11-15T15:02:00Z",
      },
    };
    await click(button("Buscar no Google"));
    assert.match(document.body.textContent, /não comprova ausência de perfil/);
    assert.ok(!document.querySelector(".gp-details"));
    globalThis.__placesUI.searchResult = {
      success: false,
      code: "QUOTA",
      message: "Quota atingida",
    };
    await click(button("Buscar no Google"));
    assert.equal(
      document.querySelector('[role="alert"]').textContent,
      "Quota atingida",
    );
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.__placesUI;
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
  }
});
