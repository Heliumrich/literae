import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "src");
const ALLOWED_DYNAMIC_ROUTE = "src/pages/api/bible/verses.ts";
// Each page hydrates at most one Svelte island, mounted in the browser only.
const ISLANDS = new Map([
  ["src/pages/scriptorium/comparateur.astro", /<Comparator\b[^>]*client:only=["']svelte["']/],
  ["src/pages/frise.astro", /<Timeline\b[^>]*client:only=["']svelte["']/],
]);

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const target = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(target) : [target];
    }),
  );
  return files.flat();
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

const sourceFiles = await walk(SOURCE);
const textFiles = sourceFiles.filter((file) => /\.(astro|svelte|ts|js)$/.test(file));
const contents = await Promise.all(
  textFiles.map(async (file) => ({ file: relative(file), source: await readFile(file, "utf8") })),
);

const errors = [];
const dynamicRoutes = contents
  .filter(({ source }) => /export\s+const\s+prerender\s*=\s*false/.test(source))
  .map(({ file }) => file);

if (dynamicRoutes.length !== 1 || dynamicRoutes[0] !== ALLOWED_DYNAMIC_ROUTE) {
  errors.push(
    `Routes dynamiques attendues: ${ALLOWED_DYNAMIC_ROUTE}; trouvées: ${dynamicRoutes.join(", ") || "aucune"}`,
  );
}

const islands = contents.flatMap(({ file, source }) =>
  [...source.matchAll(/client:(?:load|idle|visible|media|only)/g)].map(() => file),
);

for (const file of new Set(islands)) {
  if (!ISLANDS.has(file)) errors.push(`Îlot hydraté inattendu dans ${file}.`);
}
for (const [file, island] of ISLANDS) {
  const page = contents.find((item) => item.file === file)?.source || "";
  if (islands.filter((item) => item === file).length !== 1 || !island.test(page)) {
    errors.push(`${file} doit hydrater un seul îlot Svelte avec client:only="svelte".`);
  }
}

for (const { file, source } of contents.filter(({ file }) => file.endsWith(".json.ts"))) {
  if (!/export\s+const\s+prerender\s*=\s*true/.test(source)) {
    errors.push(`${file} doit déclarer prerender = true.`);
  }
}

const astroConfig = await readFile(path.join(ROOT, "astro.config.mjs"), "utf8");
if (!/output:\s*["']static["']/.test(astroConfig)) {
  errors.push('astro.config.mjs doit conserver output: "static".');
}

if (errors.length) {
  console.error("Frontière statique invalide:\n");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log("Frontière statique vérifiée:");
console.log(`- ${ISLANDS.size} îlots Svelte, un par page: ${[...ISLANDS.keys()].join(", ")}`);
console.log(`- 1 route serveur: ${ALLOWED_DYNAMIC_ROUTE}`);
console.log("- catalogues JSON prérendus au build");
