import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const config = { addonInstance: "MyUtil" };

function runModule(path, globals, dependencies) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const context = vm.createContext(
    Object.assign(globals, {
      exports: {},
      require: (name) => dependencies[name] ?? {},
    }),
  );
  vm.runInContext(outputText, context);
  return context;
}

test("loading an updated bundle replaces the old plugin instance", () => {
  const oldInstance = { data: { alive: true }, version: "old" };
  const Zotero = { MyUtil: oldInstance };
  const globals = { Zotero };
  globals._globalThis = globals;
  const toolkit = {};
  class NewAddon {
    data = { ztoolkit: toolkit };
    version = "new";
  }
  class BasicTool {
    getGlobal(name) {
      return globals[name];
    }
  }
  const context = runModule("../src/index.ts", globals, {
    "zotero-plugin-toolkit": { BasicTool },
    "./addon": { default: NewAddon },
    "../package.json": { config },
  });
  assert.notEqual(Zotero.MyUtil, oldInstance);
  assert.equal(Zotero.MyUtil.version, "new");
  assert.equal(context._globalThis.ztoolkit, toolkit);
});

test("shutdown clears its global instance without removing a replacement", async () => {
  for (const replaced of [false, true]) {
    const addon = { data: { alive: true, initialized: true } };
    const replacement = {};
    const Zotero = { MyUtil: replaced ? replacement : addon };
    const context = runModule(
      "../src/hooks.ts",
      { Zotero, addon, ztoolkit: { log() {}, unregisterAll() {} } },
      {
        "../package.json": { config },
        "./modules/passages": { unregisterPassages() {} },
        "./modules/effectiveModifiedTime": {
          effectiveModifiedTimeColumn: { async unregister() {} },
        },
      },
    );
    await context.exports.default.onShutdown();
    assert.equal(addon.data.alive, false);
    assert.equal(addon.data.initialized, false);
    assert.equal(Zotero.MyUtil, replaced ? replacement : undefined);
  }
});
