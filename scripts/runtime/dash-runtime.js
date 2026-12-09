// Stand-in for Claude's dashboard runtime ("Data" artifacts), so a dashboard runs outside claude.ai.
// Datasets are embedded in window.__DASH_DATA, which keeps the app working offline.
(function () {
  const calcs = {};
  const draws = [];
  const listeners = [];
  let params = {};

  function rows(id) {
    if (calcs[id]) {
      const c = calcs[id];
      try {
        const inputs = c.inputs.map((i) => { const d = rows(i); return d.status === "ok" ? d.data : []; });
        return { status: "ok", data: c.fn(...inputs), message: "", refreshing: false, truncated: false, meta: {} };
      } catch (e) {
        console.error("[dash] calc " + id, e);
        return { status: "error", data: null, message: String(e) };
      }
    }
    const sources = window.__DASH_DATA || {};
    if (!(id in sources)) return { status: "missing", data: [], message: "Missing dataset: " + id };
    const data = sources[id];
    const r = { status: "ok", data, message: "", refreshing: false, truncated: false, meta: {} };
    if (Array.isArray(data) && data.length && typeof data[0] === "object") r.columns = Object.keys(data[0]);
    return r;
  }

  function cssColors() {
    const s = getComputedStyle(document.documentElement);
    return [1, 2, 3, 4, 5, 6, 7, 8].map((i) => s.getPropertyValue("--dash-c" + i).trim()).filter(Boolean);
  }

  function runDraw(d) {
    document.querySelectorAll('[data-draw="' + d.name + '"]').forEach((el) => {
      try {
        if (typeof d.spec === "function") d.spec(el);
        else {
          if (!el.__made && d.spec.mount) el.__made = d.spec.mount(el) || {};
          d.spec.update && d.spec.update(el, el.__made || {});
        }
      } catch (e) { console.error("[dash] draw " + d.name, e); }
    });
  }

  function renderAll() {
    window.dash.colors = cssColors();
    listeners.forEach((fn) => { try { fn(); } catch (e) { console.error("[dash] onData", e); } });
    draws.forEach(runDraw);
  }

  window.dash = {
    colors: [],
    data: rows,
    onData(fn) { listeners.push(fn); if (started) try { fn(); } catch (e) { console.error(e); } },
    draw(name, spec) { const d = { name, spec }; draws.push(d); if (started) runDraw(d); },
    calc(id, def) { calcs[id] = { inputs: def.inputs || [], fn: def.fn }; },
    loader() {},
    refresh() {},
    params: () => ({ ...params }),
    setParams(p) { params = { ...params, ...p }; renderAll(); },
    resetParams() { params = {}; renderAll(); },
    setLink() {},
    __start: () => start(),
  };

  let started = false;
  function start() {
    if (started) return;
    started = true;
    renderAll();
    let w = innerWidth, t;
    addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => { if (innerWidth !== w) { w = innerWidth; renderAll(); } }, 150);
    });
    matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", renderAll);
  }
  if (window.__LOCKED) return; // encrypted: unlock.js starts the runtime after unlocking
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else queueMicrotask(start);
})();
