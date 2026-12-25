// Optional interactive QA: node tests/catan-ux-preview.mjs
import { context } from "esbuild";
import { createServer } from "node:http";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const fixture = process.env.CATAN_QA_FIXTURE ?? "catan-ux.tsx";
const port = Number(process.env.CATAN_QA_PORT ?? 3002);
const outputDir = resolve(root, `.wrangler/ux-preview-${port}`);
const output = resolve(outputDir, "app.js");
const detailStyles = ["online-status.css", "statistics.css", "statistics-charts.css", "island-designs.css", "island-weather.css", "reactions.css", "longest-route.css", "scoreboard.css", "resource-feedback.css", "event-notice.css", "cheat-notice.css", "board-effects.css", "ambient-island.css", "interactions.css", "development-art.css"];
const artwork = new Set([
  "terrain-atlas-v4.jpg", "sea-v4.jpg", "buildings-v4.png", "harbor-atlas-v3.png", "boats-directions-v1.png",
  "building-designs-v1.png", "building-previews-3d-v1.png",
  "robber-v2.png", "ambient-atlas-v1.png", "wildlife-atlas-v1.png", "field-forest-wildlife-v1.png",
  "pasture-v2.png", "clouds-atlas-v1.png", "sailboats-directions-v1.png", "pirate-ships-directions-v1.png",
  "terrain-atlas-winter-v1.jpg", "pasture-winter-v1.jpg", "sea-ice-v1.jpg",
  "ice-actors-v1.png",
  "ambient-atlas-winter-v1.png", "wildlife-atlas-winter-v1.png", "field-forest-wildlife-winter-v1.png", "robber-winter-v1.png",
]);
// Keep the shared stylesheet stable if another check rebuilds dist while QA is open.
const cssDir = resolve(root, "dist/client/_next/static/css");
const stylesheets = (await readdir(cssDir)).filter(file => file.endsWith(".css"));
let globalCssName = stylesheets.find(file => file.startsWith("index."));
if (!globalCssName) {
  // Production builds can emit content hashes without a route prefix.
  for (const file of stylesheets) {
    if ((await readFile(resolve(cssDir, file), "utf8")).includes("tailwindcss")) { globalCssName = file; break; }
  }
}
if (!globalCssName) throw new Error("Build the application before starting Catan QA.");
const globalCss = await readFile(resolve(cssDir, globalCssName));
await mkdir(outputDir, { recursive: true });
const bundle = await context({ entryPoints: [resolve(root, "tests/fixtures", fixture)], outfile: output, bundle: true, platform: "browser", format: "esm", jsx: "automatic", logLevel: "warning" });
await bundle.watch(); await bundle.rebuild();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname;
    if (path === "/api/catan" && url.searchParams.get("clock") === "1") {
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      res.end(JSON.stringify({ serverNow: Date.now() }));
      return;
    }
    if ((path.startsWith("/catan/") && artwork.has(path.slice("/catan/".length))) ||
        /^\/catan\/ground\/(classic|winter)-(wood|grain|brick|ore|wool|desert)-[012]\.jpg$/.test(path)) {
      res.setHeader("content-type", path.endsWith(".png") ? "image/png" : "image/jpeg");
      res.setHeader("cache-control", "no-store");
      res.end(await readFile(resolve(root, "public", path.slice(1))));
    } else if (detailStyles.includes(path.slice(1))) {
      res.setHeader("content-type", "text/css"); res.setHeader("cache-control", "no-store");
      res.end(await readFile(resolve(root, "components/catan", path.slice(1))));
    } else if (path === "/app.js" || path === "/catan.css" || path === "/base.css") {
      res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css");
      res.setHeader("cache-control", "no-store");
      res.end(path === "/base.css" ? globalCss : await readFile(path === "/app.js" ? output : resolve(root, "app/catan/catan.css")));
    } else {
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catan UX-Prüfung</title><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/catan.css">${detailStyles.map((style) => `<link rel="stylesheet" href="/${style}">`).join("")}<style>.qa-controls{position:fixed;z-index:200;right:4px;top:0;color:#fff;background:#334;padding:4px;font:12px Arial}.qa-controls label{display:grid;gap:8px}.qa-controls select{background:#223;padding:8px}body{margin:0}</style></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`);
    }
  } catch (error) { res.statusCode = 500; res.end(error.message); }
});
server.listen(port, "127.0.0.1", () => console.log(`Catan QA ready: http://127.0.0.1:${port}`));
process.once("SIGINT", () => { server.close(); void bundle.dispose().then(() => process.exit(0)); });
