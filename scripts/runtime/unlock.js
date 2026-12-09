// Unlocks a password-encrypted app (window.__LOCKED).
// The derived key stays on this device, so the app opens directly afterwards – offline too.
(function () {
  const L = window.__LOCKED;
  const KEY = "pa-key:" + location.pathname;
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const de = /^de\b/i.test(navigator.language || "");
  const T = de
    ? { intro: "Passwort eingeben. Danach bleibt die App auf diesem Gerät entsperrt.", placeholder: "Passwort", unlock: "Entsperren",
        checking: "Prüfe …", wrong: "Falsches Passwort. Bitte erneut versuchen.", https: "Funktioniert nur über https://." }
    : { intro: "Enter the password. The app then stays unlocked on this device.", placeholder: "Password", unlock: "Unlock",
        checking: "Checking …", wrong: "Wrong password. Please try again.", https: "Only works over https://." };
  let root;

  async function derive(pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64(L.salt), iterations: L.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
  }
  async function open(key) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(L.iv) }, key, b64(L.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  function mount(payload) {
    if (payload.page) { // a full page: replaces this document
      // Carry over the app tags (icon, manifest, home screen title), or iOS finds no icon on "Add to Home Screen".
      const keep = [...document.head.querySelectorAll('link[rel="apple-touch-icon"], link[rel="manifest"], link[rel="icon"], meta[name^="apple-mobile-web-app"], meta[name="mobile-web-app-capable"]')].map((e) => e.outerHTML).join("");
      const page = /<head[^>]*>/i.test(payload.page) ? payload.page.replace(/<head[^>]*>/i, (m) => m + keep) : keep + payload.page;
      document.open(); document.write(page); document.close();
      return;
    }
    // A Claude dashboard: mount it and run its scripts in order (innerHTML does not run them).
    window.__DASH_DATA = payload.data;
    root.innerHTML = payload.html;
    root.querySelectorAll("script").forEach((old) => {
      const s = document.createElement("script");
      s.textContent = old.textContent;
      old.replaceWith(s);
    });
    window.dash.__start();
  }

  function form(msg) {
    root.innerHTML = `
      <form class="pa-lock">
        <div class="pa-lock-icon">🔒</div>
        <h1></h1>
        <p>${msg || T.intro}</p>
        <input type="password" autocomplete="current-password" placeholder="${T.placeholder}" required>
        <button type="submit">${T.unlock}</button>
      </form>`;
    root.querySelector("h1").textContent = document.title;
    const f = root.querySelector("form");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = f.querySelector("button");
      btn.disabled = true; btn.textContent = T.checking;
      try {
        const key = await derive(f.querySelector("input").value);
        const payload = await open(key);
        try { localStorage.setItem(KEY, JSON.stringify(await crypto.subtle.exportKey("jwk", key))); } catch {}
        mount(payload);
      } catch {
        form(T.wrong);
      }
    };
  }

  async function start() {
    try { navigator.serviceWorker && navigator.serviceWorker.register("sw.js"); } catch {}
    root = document.getElementById("dash-root");
    if (!window.isSecureContext) { form(T.https); return; }
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch {}
    if (saved) {
      try {
        const key = await crypto.subtle.importKey("jwk", saved, { name: "AES-GCM" }, true, ["decrypt"]);
        mount(await open(key));
        return;
      } catch { try { localStorage.removeItem(KEY); } catch {} } // e.g. the password was changed
    }
    form();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
