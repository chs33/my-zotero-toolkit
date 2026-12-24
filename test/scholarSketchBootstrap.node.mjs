import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import vm from "node:vm";

const bootstrap = readFileSync(
  new URL("../addon/bootstrap.js", import.meta.url),
  "utf8",
)
  .replaceAll("__addonRef__", "myutil")
  .replaceAll("__addonInstance__", "MyUtil");

function host({ version = "10", standalone = false, fail = false } = {}) {
  const events = [];
  const Zotero = { version, logError: (error) => events.push(error.message) };
  const registrar = {
    registerChrome(uri, [[, name]]) {
      events.push("register " + name);
      return { destruct: () => events.push("release " + name) };
    },
  };
  const sandbox = vm.createContext({
    Zotero,
    APP_SHUTDOWN: 2,
    ChromeUtils: {
      importESModule: () => ({
        AddonManager: {
          getAddonByID: async () => ({ isActive: standalone }),
        },
      }),
    },
    Components: {
      classes: {
        "@mozilla.org/addons/addon-manager-startup;1": {
          getService: () => registrar,
        },
      },
      interfaces: {},
    },
    Services: {
      io: { newURI: (uri) => uri },
      scriptloader: {
        loadSubScript(uri, ctx) {
          const sketch = uri.endsWith("bamboo.js");
          const name = sketch ? "ScholarSketch" : "MyUtil";
          assert.equal(ctx._globalThis, ctx);
          assert.equal(ctx.addon, undefined);
          ctx.addon = Zotero[name] = {
            hooks: {
              onStartup() {
                if (sketch && fail) throw new Error("startup failed");
                events.push("start " + name);
              },
              onMainWindowLoad: () => events.push("open " + name),
              onMainWindowUnload: () => events.push("close " + name),
              onShutdown: (app) =>
                events.push("stop " + name + (app ? " on quit" : "")),
            },
          };
        },
      },
    },
  });
  vm.runInContext(bootstrap, sandbox);
  return { sandbox, events };
}

test("older Zotero and standalone installations run only MyToolkit", async () => {
  for (const options of [{ version: "8" }, { standalone: true }]) {
    const { sandbox, events } = host(options);
    await sandbox.startup({ rootURI: "root/" });
    await sandbox.shutdown({}, 4);
    assert.deepEqual(events, [
      "register myutil",
      "start MyUtil",
      "stop MyUtil",
      "release myutil",
    ]);
  }
});

test("window and shutdown callbacks reach only the bundled instance", async () => {
  const { sandbox, events } = host();
  await sandbox.startup({ rootURI: "root/" });
  sandbox.Zotero.ScholarSketch = {};
  await sandbox.onMainWindowLoad({ window: {} });
  await sandbox.onMainWindowUnload({ window: {} });
  await sandbox.shutdown({}, 2);
  assert.deepEqual(events, [
    "register myutil",
    "start MyUtil",
    "register bamboo",
    "start ScholarSketch",
    "open MyUtil",
    "open ScholarSketch",
    "close ScholarSketch",
    "close MyUtil",
    "stop ScholarSketch on quit",
  ]);
});

test("failure to start Scholar Sketch leaves the host operational", async () => {
  const { sandbox, events } = host({ fail: true });
  await sandbox.startup({ rootURI: "root/" });
  await sandbox.onMainWindowLoad({ window: {} });
  await sandbox.shutdown({}, 4);
  assert.deepEqual(events.slice(3), [
    "startup failed",
    "stop ScholarSketch",
    "release bamboo",
    "open MyUtil",
    "stop MyUtil",
    "release myutil",
  ]);
});
