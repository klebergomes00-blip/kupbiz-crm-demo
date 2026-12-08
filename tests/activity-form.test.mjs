import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { JSDOM } from "jsdom";

test("Formulário de atividade: clique inválido tem feedback e envio válido preserva empresa e prazo", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost/" });
  const keys = [
    "window",
    "document",
    "HTMLElement",
    "HTMLInputElement",
    "Event",
    "SubmitEvent",
    "FormData",
    "IS_REACT_ACT_ENVIRONMENT",
  ];
  const descriptors = keys.map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]);
  for (const key of keys.filter((key) => key !== "IS_REACT_ACT_ENVIRONMENT"))
    globalThis[key] = dom.window[key];
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const require = createRequire(import.meta.url);
  const reactUrl = pathToFileURL(require.resolve("react")).href;
  const { createElement, act } = await import(reactUrl);
  const { createRoot } = await import("react-dom/client");
  const moduleUrl = (code) =>
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  const spy = moduleUrl(
    "export const calls=[];export async function saveLead(prev,form){calls.push(Object.fromEntries(form));return {success:true,message:'Salvo'};}",
  );
  const { calls } = await import(spy);
  const primitives = moduleUrl(
    `import {createElement} from ${JSON.stringify(reactUrl)};export const GlassInput=p=>createElement('input',p);export const GlassButton=({variant,...p})=>createElement('button',p);export default p=>createElement('a',p);`,
  );
  let source = await readFile(
    new URL("../src/features/leads/forms.tsx", import.meta.url),
    "utf8",
  );
  for (const name of [
    "next/link",
    "@/components/ui/glass-button",
    "@/components/ui/glass-input",
  ])
    source = source.replaceAll(
      JSON.stringify(name),
      JSON.stringify(primitives),
    );
  source = source
    .replaceAll('"./actions"', JSON.stringify(spy))
    .replaceAll('"react"', JSON.stringify(reactUrl));
  for (const name of ["schemas", "activity-dates"])
    source = source.replaceAll(
      JSON.stringify(`./${name}`),
      JSON.stringify(
        new URL(`../src/features/leads/${name}.ts`, import.meta.url).href,
      ),
    );
  const code = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    })
    .outputText.replaceAll(
      '"react/jsx-runtime"',
      JSON.stringify(pathToFileURL(require.resolve("react/jsx-runtime")).href),
    );
  const { ActivityForm } = await import(moduleUrl(code));
  const root = createRoot(document.getElementById("root"));
  const companyId = "00000000-0000-4000-8000-000000000001";
  const ownerId = "00000000-0000-4000-8000-000000000002";
  try {
    await act(async () =>
      root.render(
        createElement(ActivityForm, {
          hidden: { company_id: companyId },
          assignees: [{ value: ownerId, label: "Colaborador" }],
        }),
      ),
    );
    await act(async () =>
      document.querySelector('button[type="submit"]').click(),
    );
    assert.equal(calls.length, 0);
    assert.match(
      document.querySelector('[role="alert"]')?.textContent ?? "",
      /Revise os campos/,
    );
    async function change(name, value) {
      const input = document.querySelector(`[name="${name}"]`);
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(input),
          "value",
        ).set.call(input, value);
        input.dispatchEvent(
          new Event(name === "assigned_to" ? "change" : "input", {
            bubbles: true,
          }),
        );
      });
    }
    await change("title", "Follow-up local");
    await change("due_at", "2026-11-09T10:30");
    await change("assigned_to", ownerId);
    await change("description", "Descrição local");
    assert.equal(document.querySelector('[role="alert"]'), null);
    await act(async () =>
      document.querySelector('button[type="submit"]').click(),
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].intent, "activity");
    assert.equal(calls[0].company_id, companyId);
    assert.equal(calls[0].title, "Follow-up local");
    assert.equal(calls[0].assigned_to, ownerId);
    assert.equal(calls[0].description, "Descrição local");
    assert.equal(calls[0].due_at, new Date(2026, 10, 9, 10, 30).toISOString());
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of descriptors)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
  }
});
