/**
 * Most of this code is from Zotero team's official Make It Red example[1]
 * or the Zotero 7 documentation[2].
 * [1] https://github.com/zotero/make-it-red
 * [2] https://www.zotero.org/support/dev/zotero_7_for_developers
 */

var chromeHandle;
var sketchChromeHandle;
var scholarSketch;

function install(data, reason) {}

async function startup({ id, version, resourceURI, rootURI }, reason) {
  var aomStartup = Components.classes[
    "@mozilla.org/addons/addon-manager-startup;1"
  ].getService(Components.interfaces.amIAddonManagerStartup);
  var manifestURI = Services.io.newURI(rootURI + "manifest.json");
  chromeHandle = aomStartup.registerChrome(manifestURI, [
    ["content", "__addonRef__", rootURI + "content/"],
  ]);

  /**
   * Global variables for plugin code.
   * The `_globalThis` is the global root variable of the plugin sandbox environment
   * and all child variables assigned to it is globally accessible.
   * See `src/index.ts` for details.
   */
  const ctx = { rootURI };
  ctx._globalThis = ctx;

  Services.scriptloader.loadSubScript(
    `${rootURI}/content/scripts/__addonRef__.js`,
    ctx,
  );
  let handler;
  try {
    handler = Services.io.getProtocolHandler?.("zotero")?.wrappedJSObject;
  } catch (error) {
    Zotero.logError(error);
  }
  // A cold-start URL can arrive before the bundled Markdown reader is available.
  let ready;
  const readersReady = new Promise((resolve) => { ready = resolve; });
  try {
    await Zotero.__addonInstance__.hooks.onStartup(handler, readersReady);
    await startScholarSketch(aomStartup, manifestURI, rootURI);
  } finally {
    ready();
  }
}

async function startScholarSketch(aomStartup, manifestURI, rootURI) {

  // Keep the original toolkit available on versions before Scholar Sketch.
  if (Number.parseInt(Zotero.version, 10) >= 9) {
    try {
      const { AddonManager } = ChromeUtils.importESModule(
        "resource://gre/modules/AddonManager.sys.mjs",
      );
      const standalone = await AddonManager.getAddonByID("bamboo@@linxzh.com");
      if (standalone?.isActive || Zotero.ScholarSketch) return;

      // Give the second bundle its own addon and ztoolkit globals. Both
      // bundles read Fluent resources from the root of the same XPI.
      const content = rootURI + "scholar-sketch/content/";
      sketchChromeHandle = aomStartup.registerChrome(manifestURI, [
        ["content", "bamboo", content],
      ]);
      const sketchContext = { rootURI };
      sketchContext._globalThis = sketchContext;
      Services.scriptloader.loadSubScript(
        content + "scripts/bamboo.js",
        sketchContext,
      );
      scholarSketch = sketchContext.addon;
      await scholarSketch.hooks.onStartup();
    } catch (error) {
      Zotero.logError(error);
      await shutdownScholarSketch(false);
    }
  }
}

async function onMainWindowLoad({ window }, reason) {
  await Zotero.__addonInstance__?.hooks.onMainWindowLoad(window);
  await scholarSketch?.hooks.onMainWindowLoad(window);
}

async function onMainWindowUnload({ window }, reason) {
  try {
    await scholarSketch?.hooks.onMainWindowUnload(window);
  } finally {
    await Zotero.__addonInstance__?.hooks.onMainWindowUnload(window);
  }
}

async function shutdownScholarSketch(isAppShutdown) {
  try {
    await scholarSketch?.hooks.onShutdown(isAppShutdown);
  } catch (error) {
    Zotero.logError(error);
  } finally {
    scholarSketch = null;
    if (!isAppShutdown) {
      sketchChromeHandle?.destruct();
      sketchChromeHandle = null;
    }
  }
}

async function shutdown({ id, version, resourceURI, rootURI }, reason) {
  await shutdownScholarSketch(reason === APP_SHUTDOWN);
  if (reason === APP_SHUTDOWN) {
    return;
  }

  await Zotero.__addonInstance__?.hooks.onShutdown();

  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

async function uninstall(data, reason) {}
