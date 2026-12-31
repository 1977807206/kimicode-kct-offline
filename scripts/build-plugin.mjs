import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");
const require = createRequire(import.meta.url);
const esbuildEntry = process.env.KCT_ESBUILD_PATH || "esbuild";

let build;
if (esbuildEntry.includes("/") || esbuildEntry.includes("\\")) {
  ({ build } = await import(pathToFileURL(resolve(esbuildEntry)).href));
} else {
  ({ build } = require(esbuildEntry));
}

const outDir = join(repoRoot, "plugin");
mkdirSync(outDir, { recursive: true });
const outputs = [];
for (const name of ["renderer", "settings"]) {
  const result = await build({
    absWorkingDir: repoRoot,
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "browser",
    target: ["chrome110", "safari16"],
    charset: "utf8",
    minify: false,
    loader: { ".css": "text" },
    entryPoints: [join(repoRoot, "src", "entry", `${name}.js`)],
    banner: { js: "/* 由 scripts/build-plugin.mjs 生成（基于思考翻译 1.0.13 修改） */" },
  });
  if (result.outputFiles.length !== 1) throw new Error(`${name} 未打包成单个自包含文件`);
  const text = result.outputFiles[0].text;
  if (/^\s*import\s/m.test(text)) throw new Error(`${name} 含有未打包的外部 import`);
  const outfile = join(outDir, `${name}.js`);
  const bytes = Buffer.from(text, "utf8");
  if (checkOnly) {
    if (!readFileSync(outfile).equals(bytes)) throw new Error(`${outfile} 与构建结果不一致`);
  } else {
    writeFileSync(outfile, bytes);
  }
  outputs.push(`${name}.js`);
}
console.log(`${outputs.join(", ")} -> ${checkOnly ? "verified" : outDir}`);
