import { readFile, mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const argument = (name) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
};
const output = path.resolve(argument("--out") ?? path.join(here, ".build"));
const sourceCommit =
  argument("--source-commit") ??
  execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
if (!/^[0-9a-f]{40}$/.test(sourceCommit))
  throw new Error("A full source commit is required");
const html = await readFile(path.join(here, "index.html"), "utf8");
const license = await readFile(path.join(root, "LICENSE"), "utf8");
await build({
  root,
  configFile: false,
  logLevel: "warn",
  resolve: {
    alias: {
      "@battlelab/scenario-schema": path.join(
        root,
        "packages/scenario-schema/src/index.ts",
      ),
      "@battlelab/terrain": path.join(root, "packages/terrain/src/index.ts"),
      "@battlelab/simulation-core": path.join(
        root,
        "packages/simulation-core/src/index.ts",
      ),
    },
  },
  define: {
    __PROBE_HTML__: JSON.stringify(html),
    __SOURCE_COMMIT__: JSON.stringify(sourceCommit),
  },
  build: {
    target: "es2022",
    outDir: path.join(output, "server"),
    emptyOutDir: true,
    minify: false,
    sourcemap: false,
    lib: {
      entry: path.join(here, "worker.ts"),
      formats: ["es"],
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: [],
      output: {
        inlineDynamicImports: true,
        banner: "/*!\n" + license.replaceAll("*/", "* /") + "\n*/",
      },
    },
  },
});
await mkdir(output, { recursive: true });
await writeFile(
  path.join(output, "package.json"),
  JSON.stringify({ private: true, type: "module" }) + "\n",
);
console.log(
  JSON.stringify({
    output,
    sourceCommit,
    entry: path.join(output, "server/index.js"),
  }),
);
