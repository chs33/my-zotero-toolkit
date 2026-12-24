// Build from this workspace so the upstream entry points and asset paths work.
import { Build, Config } from "zotero-plugin-scaffold";
import { appendFile, cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyPatch, parsePatch } from "diff";
import host from "../../package.json" with { type: "json" };

const target = process.argv[2];
const ctx = await Config.loadConfig();
if (ctx.id !== host.config.addonID) {
  throw new Error("Scholar Sketch registrations must use the MyToolkit ID");
}

// Apply the upstream pnpm patch in memory. Never edit the npm installation.
const patches = parsePatch(
  await readFile("patches/@lezer__markdown@1.7.2.patch", "utf8"),
);
const lezerPatch = {
  name: "scholar-sketch-lezer",
  setup(build) {
    build.onLoad(
      { filter: /@lezer[/\\]markdown[/\\]dist[/\\]index\.c?js$/ },
      async ({ path }) => {
        const patch = patches.find((p) =>
          path.endsWith(p.newFileName.split("/").pop()),
        );
        const contents = applyPatch(await readFile(path, "utf8"), patch);
        if (contents === false) throw new Error("Lezer Markdown patch failed");
        return { contents, loader: "js" };
      },
    );
  },
};
for (const options of ctx.build.esbuildOptions) {
  (options.plugins ??= []).push(lezerPatch);
}

// The config has already captured the parent build mode. Skip the second XPI.
process.env.NODE_ENV = "development";
await new Build(ctx).run();
const source = join(ctx.dist, "addon");
await cp(join(source, "content"), join(target, "scholar-sketch/content"), {
  recursive: true,
});
await cp(join(source, "locale"), join(target, "locale"), { recursive: true });
await appendFile(
  join(target, "prefs.js"),
  "\n" + (await readFile(join(source, "prefs.js"), "utf8")),
);
for (const file of ["LICENSE", "NOTICE.md"]) {
  await cp(file, join(target, "scholar-sketch", file));
}
