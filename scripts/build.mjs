// Builds every folder in apps/ into an installable iPhone web app (PWA) in dist/.
//
// Supported sources (one per folder):
//   apps/<name>/index.html      plain HTML – a full page or just a fragment
//   apps/<name>/App.jsx         a React artifact from Claude (export default component)
//   apps/<name>/dashboard.html  a Claude "Data" dashboard + apps/<name>/data/<id>.json
//   apps/<name>/locked.json     a password-encrypted app, created with `npm run lock`
// Optional:
//   apps/<name>/app.json        {"name","short_name","color","background","icon","lang","hidden"}
//   apps/<name>/icon.png        custom square icon
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { transform } from "esbuild";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const APPS = path.join(ROOT, "apps");
const DIST = path.join(ROOT, "dist");
const RUNTIME = path.join(ROOT, "scripts", "runtime");
const REACT = "18.3.1";

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const titleCase = (slug) => slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const SOURCE_FILES = /^(app\.json|dashboard\.html|locked\.json|(App|app|index)\.(jsx|tsx))$/;

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (SOURCE_FILES.test(e.name)) continue; // sources are compiled, not published
    if (e.isDirectory() && e.name === "data" && fs.existsSync(path.join(src, "dashboard.html"))) continue; // embedded
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join("/")];
  });
}

// --- React artifact (App.jsx) -> app.js + index.html -------------------------
async function buildReact(src, out, cfg) {
  const code = fs.readFileSync(src, "utf8");
  const { code: js } = await transform(code, { loader: "jsx", jsx: "automatic", format: "esm", target: "es2020" });
  fs.writeFileSync(path.join(out, "app.js"), js);

  // Resolve every bare import (lucide-react, recharts, …) through esm.sh, sharing one React.
  const pkgs = new Set();
  for (const m of js.matchAll(/(?:import|export)[^'"]*?from\s*["']([^"'./][^"']*)["']|import\s*["']([^"'./][^"']*)["']/g)) {
    pkgs.add(m[1] || m[2]);
  }
  const imports = {
    react: `https://esm.sh/react@${REACT}`,
    "react-dom": `https://esm.sh/react-dom@${REACT}?external=react`,
    "react-dom/client": `https://esm.sh/react-dom@${REACT}/client?external=react`,
    "react/jsx-runtime": `https://esm.sh/react@${REACT}/jsx-runtime`,
  };
  for (const p of pkgs) {
    if (imports[p] || p.startsWith("react/") || p.startsWith("react-dom")) continue;
    imports[p] = `https://esm.sh/${p}?external=react,react-dom`;
  }

  return `<!DOCTYPE html>
<html lang="${esc(cfg.lang)}">
<head>
<meta charset="utf-8">
<title>${esc(cfg.name)}</title>
<script src="https://cdn.tailwindcss.com"></script>
<script type="importmap">${JSON.stringify({ imports }, null, 2)}</script>
</head>
<body>
<div id="root"></div>
<script type="module">
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import App from "./app.js";
createRoot(document.getElementById("root")).render(createElement(App));
</script>
</body>
</html>`;
}

// --- Claude "Data" dashboard -> standalone page --------------------------------
// apps/<name>/dashboard.html = the dashboard's page, apps/<name>/data/<id>.json = its datasets
function copyRuntime(out, files) {
  fs.copyFileSync(path.join(ROOT, "node_modules", "d3", "dist", "d3.min.js"), path.join(out, "d3.min.js"));
  for (const f of files) fs.copyFileSync(path.join(RUNTIME, f), path.join(out, f));
}

function buildDashboard(src, out, cfg) {
  const dataDir = path.join(src, "data");
  const data = {};
  if (fs.existsSync(dataDir)) {
    for (const f of fs.readdirSync(dataDir).filter((f) => f.endsWith(".json")).sort()) {
      data[f.replace(/\.json$/, "")] = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
    }
  }
  copyRuntime(out, ["dash-runtime.js", "claude-theme.css"]);
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="${esc(cfg.lang)}">
<head>
<meta charset="utf-8">
<title>${esc(cfg.name)}</title>
<link rel="stylesheet" href="claude-theme.css">
<script src="d3.min.js"></script>
<script>window.__DASH_DATA = ${json};</script>
<script src="dash-runtime.js"></script>
</head>
<body>
<div id="dash-root">
${fs.readFileSync(path.join(src, "dashboard.html"), "utf8")}
</div>
</body>
</html>`;
}

// --- Password-encrypted app (apps/<name>/locked.json from `npm run lock`) ---------
function buildLocked(src, out, cfg) {
  const locked = JSON.parse(fs.readFileSync(path.join(src, "locked.json"), "utf8"));
  copyRuntime(out, ["dash-runtime.js", "unlock.js", "claude-theme.css"]);
  return `<!DOCTYPE html>
<html lang="${esc(cfg.lang)}">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>${esc(cfg.name)}</title>
<link rel="stylesheet" href="claude-theme.css">
<style>
  .pa-lock { max-width: 340px; margin: 18vh auto 0; display: flex; flex-direction: column; gap: 14px; text-align: center; font-family: var(--font-anthropic-sans); }
  .pa-lock-icon { font-size: 40px; } .pa-lock h1 { font-size: 22px; margin: 0; } .pa-lock p { margin: 0; color: var(--color-fg-muted); font-size: 15px; line-height: 1.4; }
  .pa-lock input, .pa-lock button { font-size: 17px; padding: 13px 14px; border-radius: 12px; border: 1px solid var(--color-border-line); background: var(--color-panel); color: var(--color-fg); }
  .pa-lock button { background: var(--dash-c1); color: #fff; border: 0; font-weight: 600; }
</style>
<script src="d3.min.js"></script>
<script>window.__LOCKED = ${JSON.stringify(locked)};</script>
<script src="dash-runtime.js"></script>
<script src="unlock.js"></script>
</head>
<body>
<div id="dash-root"></div>
</body>
</html>`;
}

// --- iPhone tags ------------------------------------------------------------------
function injectHead(html, cfg) {
  if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html><html lang="${esc(cfg.lang)}"><head><meta charset="utf-8"><title>${esc(cfg.name)}</title></head><body>${html}</body></html>`;
  } else if (!/<head[\s>]/i.test(html)) {
    html = html.replace(/<html[^>]*>/i, (m) => `${m}<head></head>`);
  }
  // Replace existing viewport/theme tags with iPhone-ready ones.
  html = html.replace(/<meta[^>]+name=["'](viewport|theme-color)["'][^>]*>/gi, "");
  const tags = `
<!-- pocket-artifacts -->
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="${esc(cfg.short_name)}">
<meta name="theme-color" content="${esc(cfg.background)}">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png?v=${cfg.iconVersion}">
<link rel="icon" href="icon-192.png?v=${cfg.iconVersion}">
<style>
  html { background: ${esc(cfg.background)}; }
  body { padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); box-sizing: border-box; min-height: 100dvh; -webkit-tap-highlight-color: transparent; }
</style>
<script>if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js"));</script>
`;
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, tags + "</head>") : html.replace(/<head[^>]*>/i, (m) => m + tags);
}

// --- Icons --------------------------------------------------------------------------
async function makeIcons(out, cfg, customIcon) {
  let base;
  if (customIcon) {
    base = await sharp(customIcon).resize(1024, 1024, { fit: "cover" }).flatten({ background: cfg.color }).png().toBuffer();
  } else {
    const label = esc(cfg.icon || [...cfg.short_name][0].toUpperCase());
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${esc(cfg.color)}"/><stop offset="1" stop-color="${esc(cfg.color)}" stop-opacity=".72"/>
      </linearGradient></defs>
      <rect width="1024" height="1024" fill="#111"/><rect width="1024" height="1024" fill="url(#g)"/>
      <text x="512" y="512" dy=".35em" text-anchor="middle" font-family="DejaVu Sans, Helvetica, Arial, sans-serif"
        font-weight="700" font-size="${[520, 380][label.length - 1] || 260}" fill="#fff">${label}</text></svg>`;
    base = await sharp(Buffer.from(svg)).png().toBuffer();
  }
  for (const s of [180, 192, 512]) {
    await sharp(base).resize(s, s).png().toFile(path.join(out, `icon-${s}.png`));
  }
}

// --- Service worker: works offline ----------------------------------------------------
function serviceWorker(files, version) {
  return `const CACHE = "pa-${version}";
const PRECACHE = ${JSON.stringify(["./", ...files])};
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith("pa-") && k !== CACHE).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});
// Network first, cache as fallback: fresh when online, still works offline (CDN libraries too).
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  if (/(^|\\.)(githubusercontent\\.com|api\\.github\\.com)$/.test(new URL(e.request.url).hostname)) return; // live data: never cached
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok || res.type === "opaque") {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
`;
}

// --- Main loop ----------------------------------------------------------------------------
const built = [];
for (const slug of fs.readdirSync(APPS).sort()) {
  const src = path.join(APPS, slug);
  if (!fs.statSync(src).isDirectory() || slug.startsWith(".")) continue;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    console.warn(`⚠︎ skipped "${slug}": use lowercase letters, digits and dashes only (e.g. my-app)`);
    continue;
  }
  const cfgFile = path.join(src, "app.json");
  const user = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : {};
  const name = user.name || titleCase(slug);
  const cfg = {
    name,
    short_name: user.short_name || name.slice(0, 14),
    color: user.color || "#3b5bdb",
    background: user.background || "#ffffff",
    icon: user.icon,
    lang: user.lang || "en",
    hidden: !!user.hidden,
    description: user.description || "",
    version: user.version,
  };

  const out = path.join(DIST, slug);
  copyDir(src, out);

  let html;
  const jsx = ["App.jsx", "app.jsx", "App.tsx", "index.jsx"].map((f) => path.join(src, f)).find(fs.existsSync);
  if (fs.existsSync(path.join(src, "index.html"))) html = fs.readFileSync(path.join(src, "index.html"), "utf8");
  else if (fs.existsSync(path.join(src, "locked.json"))) html = buildLocked(src, out, cfg);
  else if (fs.existsSync(path.join(src, "dashboard.html"))) html = buildDashboard(src, out, cfg);
  else if (jsx) html = await buildReact(jsx, out, cfg);
  else {
    console.warn(`⚠︎ skipped "${slug}": no index.html, App.jsx, dashboard.html or locked.json`);
    fs.rmSync(out, { recursive: true });
    continue;
  }

  await makeIcons(out, cfg, fs.existsSync(path.join(src, "icon.png")) ? path.join(src, "icon.png") : null);
  cfg.iconVersion = crypto.createHash("sha1").update(fs.readFileSync(path.join(out, "icon-180.png"))).digest("hex").slice(0, 8);
  fs.writeFileSync(path.join(out, "index.html"), injectHead(html, cfg));

  fs.writeFileSync(path.join(out, "manifest.webmanifest"), JSON.stringify({
    name: cfg.name, short_name: cfg.short_name, description: cfg.description, lang: cfg.lang, version: cfg.version,
    start_url: "./", scope: "./", id: `./${slug}/`, display: "standalone",
    background_color: cfg.background, theme_color: cfg.background,
    icons: [192, 512].map((s) => ({ src: `icon-${s}.png?v=${cfg.iconVersion}`, sizes: `${s}x${s}`, type: "image/png", purpose: "any" })),
  }, null, 2));

  const files = listFiles(out).filter((f) => f !== "sw.js");
  const hash = crypto.createHash("sha1");
  for (const f of files) hash.update(f).update(fs.readFileSync(path.join(out, f)));
  fs.writeFileSync(path.join(out, "sw.js"), serviceWorker(files, hash.digest("hex").slice(0, 10)));

  built.push({ slug, ...cfg });
  console.log(`✓ ${slug}  →  dist/${slug}/${cfg.hidden ? "  (hidden from start page)" : ""}`);
}

// --- Web installer: add apps from the browser (dist/add/) -------------------------------------
const INSTALLER = path.join(ROOT, "installer");
if (fs.existsSync(INSTALLER)) copyDir(INSTALLER, path.join(DIST, "add"));

// --- Start page: all apps that are not hidden ---------------------------------------------
const listed = built.filter((a) => !a.hidden);
const cards = listed.map((a) => `
  <a class="app" href="./${a.slug}/">
    <img src="./${a.slug}/icon-180.png?v=${a.iconVersion}" alt="">
    <span>${esc(a.name)}</span>
  </a>`).join("");
fs.writeFileSync(path.join(DIST, "index.html"), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Pocket Artifacts</title>
<style>
  :root { color-scheme: light dark; font-family: -apple-system, system-ui, sans-serif; }
  body { margin: 0; padding: calc(env(safe-area-inset-top) + 24px) 20px 40px; max-width: 640px; margin-inline: auto; }
  h1 { font-size: 28px; margin: 0 0 4px; } p { opacity: .7; margin: 0 0 24px; line-height: 1.45; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 22px 12px; }
  .app { display: flex; flex-direction: column; align-items: center; gap: 8px; text-decoration: none; color: inherit; font-size: 13px; text-align: center; }
  .app img { width: 64px; height: 64px; border-radius: 15px; box-shadow: 0 2px 8px #0003; }
  .tip { margin-top: 36px; padding: 14px 16px; border-radius: 14px; background: #8881; font-size: 14px; line-height: 1.5; }
</style></head><body>
<h1>Pocket Artifacts</h1>
<p>Open an app, then in Safari tap <b>Share → Add to Home Screen</b>.</p>
<div class="grid">${cards || "<p>No apps yet. Add one to <code>apps/</code>.</p>"}</div>
<div class="tip">Installed apps open full screen without the Safari bar and keep working offline after the first launch.</div>
<p style="margin-top:20px"><a href="./add/" style="color:inherit;font-weight:600">＋ Add an app</a></p>
</body></html>`);
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
console.log(`\nDone: ${built.length} app(s) in dist/ (${built.length - listed.length} hidden)`);
