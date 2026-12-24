import { defineConfig } from "zotero-plugin-scaffold";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import pkg from "./package.json";

const sketch = "vendor/scholar-sketch";

export default defineConfig({
  source: [
    "src",
    "addon",
    `${sketch}/src`,
    `${sketch}/addon`,
    `${sketch}/packages`,
  ],
  dist: ".scaffold/build",
  name: pkg.config.addonName,
  id: pkg.config.addonID,
  namespace: pkg.config.addonRef,
  updateURL: `https://github.com/{{owner}}/{{repo}}/releases/download/release/${
    pkg.version.includes("-") ? "update-beta.json" : "update.json"
  }`,
  xpiDownloadLink:
    "https://github.com/{{owner}}/{{repo}}/releases/download/v{{version}}/{{xpiName}}.xpi",

  build: {
    hooks: {
      "build:bundle": ({ dist }) => {
        // Run Scholar Sketch's scaffold in its own workspace so its Fluent
        // messages, preferences and toolkit stay independent of MyToolkit.
        execFileSync(process.execPath, ["embed.mjs", resolve(dist, "addon")], {
          cwd: sketch,
          stdio: "inherit",
        });
      },
    },
    assets: ["addon/**/*.*"],
    define: {
      ...pkg.config,
      author: pkg.author,
      description: pkg.description,
      homepage: pkg.homepage,
      buildVersion: pkg.version,
      buildTime: "{{buildTime}}",
    },
    prefs: {
      prefix: pkg.config.prefsPrefix,
    },
    esbuildOptions: [
      {
        entryPoints: ["src/index.ts"],
        define: {
          __env__: `"${process.env.NODE_ENV}"`,
        },
        bundle: true,
        target: "firefox115",
        outfile: `.scaffold/build/addon/content/scripts/${pkg.config.addonRef}.js`,
      },
    ],
  },

  server: {
    // Reserve the interactive debugger for development sessions.
    devtools: process.env.NODE_ENV !== "test",
  },

  test: {
    waitForPlugin: `() => Zotero.${pkg.config.addonInstance}.data.initialized`,
  },

  // If you need to see a more detailed log, uncomment the following line:
  // logLevel: "trace",
});
