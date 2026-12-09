// Encrypts a private app so it can be hosted publicly without anyone being able to read it.
//
//   PASSWORD="..." npm run lock -- <app-name>
//
// Reads    private/<app-name>/index.html                      (any full HTML page or artifact)
//      or  private/<app-name>/dashboard.html + data/*.json     (a Claude "Data" dashboard)
//          private/ is in .gitignore and never committed.
// Writes   apps/<app-name>/locked.json   (AES-256-GCM, key derived from the password with PBKDF2-SHA256)
//
// Optional: LOCK_LOCALE=de-DE  sets the language of the __APP_VERSION__ date placed into the page.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const slug = process.argv[2];
const pw = process.env.PASSWORD || process.env.PASSWORT;
if (!slug || !pw) {
  console.error('Usage: PASSWORD="your-password" npm run lock -- <app-name>');
  process.exit(1);
}
const src = path.join(ROOT, "private", slug);
const pagePath = ["index.html", "page.html"].map((f) => path.join(src, f)).find(fs.existsSync);
const dashPath = path.join(src, "dashboard.html");
if (!pagePath && !fs.existsSync(dashPath)) {
  console.error(`Nothing to lock: put an index.html (or dashboard.html + data/) into private/${slug}/`);
  process.exit(1);
}
const stamp = new Date().toLocaleString(process.env.LOCK_LOCALE || "en-GB", {
  timeZone: process.env.TZ || "Europe/Berlin", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});
const html = fs.readFileSync(pagePath || dashPath, "utf8").replaceAll("__APP_VERSION__", stamp);
const data = {};
const dataDir = path.join(src, "data");
if (!pagePath && fs.existsSync(dataDir)) {
  for (const f of fs.readdirSync(dataDir).filter((f) => f.endsWith(".json")).sort()) {
    data[f.replace(/\.json$/, "")] = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
  }
}

// One salt for all apps: the same password gives the same key everywhere, so another machine can
// encrypt live data that an app reads with the key it saved (see examples/live-sync).
const vaultPath = path.join(ROOT, "private", "vault.json");
if (!fs.existsSync(vaultPath)) {
  fs.mkdirSync(path.dirname(vaultPath), { recursive: true });
  fs.writeFileSync(vaultPath, JSON.stringify({ salt: crypto.randomBytes(16).toString("base64"), iter: 600000 }));
}
const vault = JSON.parse(fs.readFileSync(vaultPath, "utf8"));
const salt = Buffer.from(vault.salt, "base64");
const iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(pw, salt, vault.iter, 32, "sha256");
const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
const at = new Date().toISOString();
const plain = Buffer.from(JSON.stringify(pagePath ? { page: html, at } : { html, data, at }), "utf8");
const ct = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]); // WebCrypto expects the tag at the end

const out = path.join(ROOT, "apps", slug);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "locked.json"), JSON.stringify({
  v: 1, kdf: "PBKDF2-SHA256", iter: vault.iter,
  salt: salt.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"),
}));
console.log(`✓ apps/${slug}/locked.json encrypted (${pagePath ? "page" : Object.keys(data).length + " datasets"}, ${(ct.length / 1024).toFixed(0)} KB)`);
